package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
)

const maxPDF = 100 * 1024 * 1024

var storageName = regexp.MustCompile(`^[a-f0-9-]{32,40}\.pdf$`)

func activePhase(q Store, f int64) Row {
	return one(q, "SELECT f.project_id,p.email FROM phases f JOIN projects p ON p.id=f.project_id WHERE f.id=? AND f.archived=0 AND p.archived=0", f)
}
func (a *App) registerDocuments(m *http.ServeMux) {
	m.HandleFunc("POST /api/phases/{id}/documents", a.upload)
	m.HandleFunc("GET /api/documents/{id}/file", a.pdf)
	a.route(m, "GET /api/documents/{id}", a.getDocument)
	a.route(m, "PATCH /api/documents/{id}", a.patchDoc)
	a.route(m, "POST /api/documents/{id}/comments", a.comment)
	a.route(m, "POST /api/comments/{id}/resolve", a.resolveComment)
	a.route(m, "POST /api/documents/{id}/decisions", a.decision)
}
func (a *App) upload(w http.ResponseWriter, r *http.Request) {
	f := pathID(r)
	func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, true); activePhase(a.db, f) }()
	// Limit concurrent parsing, not other API operations. Stream the multipart upload to disk.
	select {
	case a.uploadSlot <- struct{}{}:
		defer func() { <-a.uploadSlot }()
	default:
		fail(429, "Un téléversement est déjà en cours. Réessayez dans quelques instants.")
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxPDF+128*1024)
	multi, err := r.MultipartReader()
	if err != nil {
		bad("Envoi invalide.")
	}
	storage := randomHex(16) + ".pdf"
	dest := filepath.Join(a.cfg.DataDir, "pdf", storage)
	tmp := dest + ".part"
	stored := false
	defer func() {
		_ = os.Remove(tmp)
		if !stored {
			_ = os.Remove(dest)
		}
	}()
	var filename, title string
	var size int64
	uploaded := false
	fields := 0
	for {
		part, err := multi.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			bad("Envoi invalide ou trop volumineux.")
		}
		fields++
		if fields > 2 {
			bad("Envoyez un seul PDF et un titre.")
		}
		switch part.FormName() {
		case "file":
			if uploaded || part.FileName() == "" {
				bad("Sélectionnez un seul PDF.")
			}
			filename = filepath.Base(part.FileName())
			uploaded = true
			out, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			must(err)
			n, copyErr := io.Copy(&limitWriter{w: out, left: maxPDF}, part)
			syncErr := out.Sync()
			closeErr := out.Close()
			if copyErr != nil {
				bad("Envoi interrompu ou PDF limité à 100 Mo.")
			}
			must(syncErr)
			must(closeErr)
			size = n
		case "title":
			if part.FileName() != "" {
				bad("Titre invalide.")
			}
			b, err := io.ReadAll(io.LimitReader(part, 4097))
			if err != nil || len(b) > 4096 {
				bad("Titre invalide.")
			}
			title = string(b)
		default:
			bad("Champ inattendu.")
		}
		_ = part.Close()
	}
	if !uploaded || size == 0 {
		bad("Sélectionnez un PDF.")
	}
	if strings.TrimSpace(title) == "" {
		title = strings.TrimSuffix(filename, filepath.Ext(filename))
	}
	name := clean(title, 180)
	pages := countPages(r.Context(), tmp)
	// Recheck the session and destination after the upload and CPU-bound validation.
	a.mu.Lock()
	defer a.mu.Unlock()
	u := a.admin(r, true)
	p := activePhase(a.db, f)
	must(os.Rename(tmp, dest))
	result := transact(a.db, func(q Store) any {
		d := insert(q, "INSERT INTO documents(phase_id,name,storage,pages,size,created_at) VALUES(?,?,?,?,?,?)", f, name, storage, pages, size, now())
		run(q, "INSERT INTO notifications(project_id,document_id,email,created_at) VALUES(?,?,?,?)", p["project_id"], d, p["email"], now())
		audit(q, p["project_id"], u.Name, "PDF ajouté", name)
		return Row{"id": d, "name": name, "pages": pages}
	})
	stored = true
	respond(w, 200, result)
}

type limitWriter struct {
	w    io.Writer
	left int64
}

func (l *limitWriter) Write(b []byte) (int, error) {
	if int64(len(b)) > l.left {
		return 0, fmt.Errorf("limite PDF")
	}
	n, e := l.w.Write(b)
	l.left -= int64(n)
	return n, e
}
func countPages(ctx context.Context, path string) int {
	f, err := os.Open(path)
	must(err)
	defer f.Close()
	head := make([]byte, 1024)
	n, _ := f.Read(head)
	if !bytes.Contains(head[:n], []byte("%PDF-")) {
		bad("Le fichier doit être un PDF lisible.")
	}
	_, err = f.Seek(0, 0)
	must(err)
	model.ConfigPath = "disable"
	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	pdf, err := api.ReadAndValidate(ctx, f, conf)
	if err != nil || pdf == nil || pdf.Encrypt != nil {
		bad("Le fichier doit être un PDF lisible, non protégé par mot de passe.")
	}
	if pdf.PageCount < 1 || pdf.PageCount > 5000 {
		bad("Nombre de pages invalide.")
	}
	return pdf.PageCount
}
func (a *App) pdf(w http.ResponseWriter, r *http.Request) {
	d := pathID(r)
	storage := func() string {
		a.mu.Lock()
		defer a.mu.Unlock()
		s := a.auth(r, false)
		docAccess(a.db, s, d)
		return str(one(a.db, "SELECT storage FROM documents WHERE id=?", d)["storage"])
	}()
	if !storageName.MatchString(storage) {
		panic("Nom de stockage invalide")
	}
	file, err := os.Open(filepath.Join(a.cfg.DataDir, "pdf", storage))
	if os.IsNotExist(err) {
		missing()
	}
	must(err)
	defer file.Close()
	info, err := file.Stat()
	must(err)
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", "inline")
	http.ServeContent(w, r, storage, info.ModTime(), file)
}
func (a *App) getDocument(w http.ResponseWriter, r *http.Request) any {
	s, d := a.auth(r, false), pathID(r)
	access := docAccess(a.db, s, d)
	result := one(a.db, "SELECT d.id,d.name,d.pages,d.size,d.created_at,d.locked,d.archived,d.phase_id,f.name AS phase_name,p.name AS project_name FROM documents d JOIN phases f ON f.id=d.phase_id JOIN projects p ON p.id=f.project_id WHERE d.id=?", d)
	result["project_id"] = access["project_id"]
	result["comments"] = documentComments(a.db, d, s, reviewerKey(r, s))
	result["version"] = reviewVersion(a.db, d)
	result["decisions"] = list(a.db, "SELECT * FROM decisions WHERE document_id=? ORDER BY id DESC", d)
	return result
}
func (a *App) patchDoc(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.admin(r, true), pathID(r), body(w, r)
	p := docAccess(a.db, s, d)["project_id"]
	return transact(a.db, func(q Store) any {
		if v, ok := b["name"]; ok {
			run(q, "UPDATE documents SET name=? WHERE id=?", clean(v, 180), d)
		}
		if v, ok := b["locked"]; ok {
			lock := boolean(v)
			if lock == 1 {
				checkVersion(q, d, b)
			}
			run(q, "UPDATE documents SET locked=? WHERE id=?", lock, d)
			action := "PDF déverrouillé"
			if lock == 1 {
				action = "PDF verrouillé"
			}
			audit(q, p, s.Name, action, fmt.Sprintf("Document %d", d))
		}
		if v, ok := b["archived"]; ok {
			run(q, "UPDATE documents SET archived=? WHERE id=?", boolean(v), d)
		}
		if v, ok := b["phase_id"]; ok {
			f := integer(v, 1, 9007199254740991)
			if first(q, "SELECT 1 FROM phases WHERE id=? AND project_id=? AND archived=0", f, p) == nil {
				bad("Phase invalide.")
			}
			run(q, "UPDATE documents SET phase_id=? WHERE id=?", f, d)
		}
		audit(q, p, s.Name, "Document modifié", fmt.Sprintf("Document %d", d))
		return ok()
	})
}
func coordinate(v any) float64 {
	x, ok := v.(float64)
	if !ok || math.IsNaN(x) || math.IsInf(x, 0) || x < 0 || x > 1 {
		bad("Position de remarque invalide.")
	}
	return x
}

// Le nom seul ne suffit pas avec un mot de passe partagé par projet.
func reviewerKey(r *http.Request, s Session) string {
	if c, err := r.Cookie("vali_reviewer"); err == nil && len(c.Value) == 64 {
		return digest("reviewer:" + c.Value)
	}
	return digest("session:" + s.TokenHash)
}

func documentComments(q Store, d int64, s Session, key string) []Row {
	rows := list(q, `SELECT m.id,m.document_id,m.page,m.x,m.y,m.author,m.role,m.created_at,
 COALESCE(v.body,m.body) AS body, v.created_at AS edited_at,
 COALESCE(r.resolved,0) AS resolved, ROW_NUMBER() OVER(ORDER BY m.id) AS number,
 EXISTS(SELECT 1 FROM comment_owners o WHERE o.comment_id=m.id AND o.owner_hash=?
 AND m.role='client' AND m.author=? AND ?='client') AS mine
 FROM comments m LEFT JOIN resolutions r ON r.comment_id=m.id
 LEFT JOIN comment_revisions v ON v.id=(SELECT MAX(id) FROM comment_revisions WHERE comment_id=m.id)
 WHERE m.document_id=? ORDER BY m.id`, key, s.Name, s.Role, d)
	for _, row := range rows {
		if num(row["page"]) == 0 {
			delete(row, "x")
			delete(row, "y")
		}
	}
	return rows
}

// Le couple identifie la dernière transmission et les ajouts directs du studio.
func reviewVersion(q Store, d int64) string {
	row := one(q, `SELECT (SELECT COALESCE(MAX(id),0) FROM decisions WHERE document_id=?) AS decision,
 (SELECT COALESCE(MAX(id),0) FROM comments WHERE document_id=?) AS comment`, d, d)
	return fmt.Sprintf("%d-%d", row["decision"], row["comment"])
}
func checkVersion(q Store, d int64, b Row) {
	if version, ok := b["version"]; ok && version != reviewVersion(q, d) {
		fail(409, "La relecture a changé. Actualisez le document avant de continuer.")
	}
}

func addComment(q Store, s Session, key string, d int64, access, b Row) int64 {
	// La page 0 désigne une remarque générale dans le schéma historique NOT NULL.
	var page int64
	var x, y float64
	location := "ensemble du document"
	if b["page"] != nil || b["x"] != nil || b["y"] != nil {
		page = integer(b["page"], 1, num(access["pages"]))
		x, y = coordinate(b["x"]), coordinate(b["y"])
		location = fmt.Sprintf("page %d", page)
	}
	c := insert(q, "INSERT INTO comments(document_id,page,x,y,body,author,role,created_at) VALUES(?,?,?,?,?,?,?,?)", d, page, x, y, clean(b["body"], 6000), s.Name, s.Role, now())
	if s.Role == "client" {
		run(q, "INSERT INTO comment_owners VALUES(?,?)", c, key)
	}
	audit(q, access["project_id"], s.Name, "Remarque ajoutée", fmt.Sprintf("Document %d, %s, remarque %d", d, location, c))
	return c
}

func saveReviewComments(q Store, s Session, key string, d int64, access Row, value any) {
	if value == nil {
		return
	}
	changes, ok := value.([]any)
	if !ok || len(changes) > 200 {
		bad("Liste de remarques invalide (200 maximum).")
	}
	for _, change := range changes {
		b, ok := change.(map[string]any)
		if !ok {
			bad("Remarque invalide.")
		}
		if b["id"] == nil {
			addComment(q, s, key, d, access, b)
			continue
		}
		id := integer(b["id"], 1, 9007199254740991)
		if s.Role != "client" || first(q, `SELECT 1 FROM comments m JOIN comment_owners o ON o.comment_id=m.id
   WHERE m.id=? AND m.document_id=? AND m.role='client' AND m.author=? AND o.owner_hash=?`, id, d, s.Name, key) == nil {
			forbidden()
		}
		run(q, "INSERT INTO comment_revisions(comment_id,body,created_at) VALUES(?,?,?)", id, clean(b["body"], 6000), now())
		run(q, "UPDATE resolutions SET resolved=0,updated_at=? WHERE comment_id=? AND resolved=1", now(), id)
		audit(q, access["project_id"], s.Name, "Remarque modifiée", fmt.Sprintf("Document %d, remarque %d", d, id))
	}
}

func (a *App) comment(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		access := reviewAccess(q, s, d)
		return Row{"id": addComment(q, s, reviewerKey(r, s), d, access, b)}
	})
}
func (a *App) resolveComment(w http.ResponseWriter, r *http.Request) any {
	s, c, b := a.admin(r, true), pathID(r), body(w, r)
	resolved := boolean(b["resolved"])
	return transact(a.db, func(q Store) any {
		d := num(one(q, "SELECT document_id FROM comments WHERE id=?", c)["document_id"])
		p := docAccess(q, s, d)["project_id"]
		run(q, "INSERT INTO resolutions VALUES(?,?,?) ON CONFLICT(comment_id) DO UPDATE SET resolved=excluded.resolved,updated_at=excluded.updated_at", c, resolved, now())
		action := "Remarque réouverte"
		if resolved == 1 {
			action = "Remarque traitée"
		}
		audit(q, p, s.Name, action, fmt.Sprintf("Remarque %d", c))
		return ok()
	})
}
func (a *App) decision(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		access := reviewAccess(q, s, d)
		status := str(b["status"])
		if status != "approved" && status != "changes" && !(s.Role == "admin" && status == "review") {
			bad("Décision invalide.")
		}
		checkVersion(q, d, b)
		saveReviewComments(q, s, reviewerKey(r, s), d, access, b["comments"])
		run(q, "INSERT INTO decisions(document_id,status,author,role,created_at,note) VALUES(?,?,?,?,?,?)", d, status, s.Name, s.Role, now(), optionalText(b["note"], 4000))
		action := "Modifications demandées"
		if status == "approved" {
			action = "Validation"
		} else if status == "review" {
			action = "Remise en relecture"
		}
		audit(q, access["project_id"], s.Name, action, fmt.Sprintf("Document %d", d))
		return ok()
	})
}
