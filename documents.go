package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
)

const maxPDF = 50 * 1024 * 1024

var storageName = regexp.MustCompile(`^[a-f0-9-]{32,40}\.pdf$`)

func phaseProjectID(q Store, f int64) int64 {
	return num(one(q, "SELECT project_id FROM phases WHERE id=?", f)["project_id"])
}
func (a *App) registerDocuments(m *http.ServeMux) {
	m.HandleFunc("POST /api/phases/{id}/documents", a.upload)
	m.HandleFunc("GET /api/documents/{id}/file", a.pdf)
	m.HandleFunc("DELETE /api/documents/{id}", a.purgeDocument)
	m.HandleFunc("GET /api/documents/{id}/annotated", a.annotatedPDF)
	a.route(m, "GET /api/documents/{id}", a.getDocument)
	a.route(m, "PATCH /api/documents/{id}", a.patchDoc)
	a.route(m, "POST /api/documents/{id}/comments", a.comment)
	a.route(m, "PATCH /api/comments/{id}", a.editComment)
	a.route(m, "DELETE /api/comments/{id}", a.deleteComment)
	a.route(m, "POST /api/documents/{id}/decisions", a.decision)
}
func (a *App) upload(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, true); phaseProjectID(a.db, id) }()
	// Limit concurrent parsing, not other API operations. Stream the multipart upload to disk.
	select {
	case a.uploadSlot <- struct{}{}:
		defer func() { <-a.uploadSlot }()
	default:
		fail(429, "Un téléversement est déjà en cours. Réessayez dans quelques instants.")
	}
	defer lockDataFiles(a.cfg.DataDir, false)()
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
	var title string
	var size int64
	checksum := sha256.New()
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
			uploaded = true
			out, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			must(err)
			n, copyErr := io.Copy(io.MultiWriter(out, checksum), io.LimitReader(part, maxPDF+1))
			if copyErr != nil || n > maxPDF {
				_ = out.Close()
				bad("Envoi interrompu ou PDF limité à 50 Mo.")
			}
			syncErr := out.Sync()
			closeErr := out.Close()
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
	name := clean(title, 180)
	pages := countPages(r.Context(), tmp)
	hash := hex.EncodeToString(checksum.Sum(nil))
	// Recheck the session and destination after the upload and CPU-bound validation.
	result := func() any {
		a.mu.Lock()
		defer a.mu.Unlock()
		u := a.admin(r, true)
		project := phaseProjectID(a.db, id)
		must(os.Rename(tmp, dest))
		result := transact(a.db, func(q Store) any {
			d := insert(q, "INSERT INTO documents(phase_id,name,storage,pages,size,sha256,created_at) VALUES(?,?,?,?,?,?,?)", id, name, storage, pages, size, hash, now())
			audit(q, project, u.Name, "PDF ajouté", name)
			return Row{"id": d, "name": name, "pages": pages}
		})
		stored = true
		return result
	}()
	respond(w, 200, result)
}

func pdfHash(path string) string {
	f, err := os.Open(path)
	must(err)
	defer f.Close()
	h := sha256.New()
	_, err = io.Copy(h, f)
	must(err)
	return hex.EncodeToString(h.Sum(nil))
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
	conf := pdfConfiguration()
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
	file, storage := func() (*os.File, string) {
		a.mu.Lock()
		defer a.mu.Unlock()
		s := a.readSession(r)
		storage := str(docAccess(a.db, s, d)["storage"])
		if !storageName.MatchString(storage) {
			panic("Nom de stockage invalide")
		}
		file, err := os.Open(filepath.Join(a.cfg.DataDir, "pdf", storage))
		if os.IsNotExist(err) {
			missing()
		}
		must(err)
		return file, storage
	}()
	defer file.Close()
	info, err := file.Stat()
	must(err)
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", "inline")
	http.ServeContent(w, r, storage, info.ModTime(), file)
}
func (a *App) getDocument(w http.ResponseWriter, r *http.Request) any {
	s, d := a.readSession(r), pathID(r)
	result := one(a.db, "SELECT d.id,d.name,d.pages,d.size,d.created_at,"+reviewLockedSQL+" AS locked,d.phase_id,f.name AS phase_name,p.name AS project_name,p.id AS project_id,CAST(d.review_version AS TEXT) AS version FROM documents d JOIN phases f ON f.id=d.phase_id JOIN projects p ON p.id=f.project_id WHERE d.id=?", d)
	projectAccess(a.db, s, num(result["project_id"]))
	result["comments"] = documentComments(a.db, d, s, reviewerKey(r, s))
	result["decisions"] = list(a.db, "SELECT * FROM decisions WHERE document_id=? ORDER BY id DESC", d)
	return result
}
func (a *App) patchDoc(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.admin(r, true), pathID(r), body(w, r)
	for key := range b {
		if key != "name" && key != "phase_id" {
			bad("Paramètre de document invalide.")
		}
	}
	access := docAccess(a.db, s, d)
	p := access["project_id"]
	return transact(a.db, func(q Store) any {
		if v, ok := b["name"]; ok {
			run(q, "UPDATE documents SET name=? WHERE id=?", clean(v, 180), d)
		}
		if v, ok := b["phase_id"]; ok {
			f := integer(v, 1, 9007199254740991)
			if first(q, "SELECT 1 FROM phases WHERE id=? AND project_id=?", f, p) == nil {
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

// Identité du navigateur utilisée pour les droits sur les commentaires.
func reviewerKey(r *http.Request, s Session) string {
	if c, err := r.Cookie("vali_reviewer"); err == nil && len(c.Value) == 64 {
		return digest("reviewer:" + c.Value)
	}
	return digest("session:" + s.TokenHash)
}

func documentComments(q Store, d int64, s Session, key string) []Row {
	rows := list(q, `SELECT m.id,m.document_id,m.page,m.x,m.y,m.author,m.role,m.created_at,m.body,m.edited_at,
 ROW_NUMBER() OVER(ORDER BY m.id) AS number,
 CASE WHEN m.role=? AND (m.role='admin' OR (m.owner_hash=? AND m.author=?)) THEN 1 ELSE 0 END AS mine
 FROM comments m WHERE m.document_id=? ORDER BY m.id`, s.Role, key, s.Name, d)
	for _, row := range rows {
		if num(row["page"]) == 0 {
			delete(row, "x")
			delete(row, "y")
		}
	}
	return rows
}

// Every change advances the version, even when a remark is removed.
func reviewVersion(q Store, d int64) string {
	return fmt.Sprint(one(q, "SELECT review_version FROM documents WHERE id=?", d)["review_version"])
}
func checkVersion(q Store, d int64, b Row) {
	if version, ok := b["version"]; ok && version != reviewVersion(q, d) {
		fail(409, "La relecture a changé. Fermez puis rouvrez cette fenêtre avant de continuer.")
	}
}
func touchReview(q Store, d int64) {
	run(q, "UPDATE documents SET review_version=review_version+1 WHERE id=?", d)
}

func addComment(q Store, s Session, key string, d int64, access, b Row) int64 {
	var page int64
	var x, y any
	location := "ensemble du document"
	if b["page"] != nil || b["x"] != nil || b["y"] != nil {
		page = integer(b["page"], 1, num(access["pages"]))
		x, y = coordinate(b["x"]), coordinate(b["y"])
		location = fmt.Sprintf("page %d", page)
	}
	var owner any
	if s.Role == "client" {
		owner = key
		if page == 0 && first(q, "SELECT 1 FROM comments WHERE document_id=? AND role='client' AND page=0", d) != nil {
			fail(409, "Un commentaire général existe déjà pour ce document. Modifiez-le.")
		}
	}
	c := insert(q, "INSERT INTO comments(document_id,page,x,y,body,author,role,owner_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)", d, page, x, y, clean(b["body"], 6000), s.Name, s.Role, owner, now())
	touchReview(q, d)
	audit(q, access["project_id"], s.Name, "Remarque ajoutée", fmt.Sprintf("Document %d, %s, remarque %d", d, location, c))
	return c
}

func (a *App) comment(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		access := reviewAccess(q, s, d)
		return Row{"id": addComment(q, s, reviewerKey(r, s), d, access, b)}
	})
}
func editableComment(q Store, s Session, key string, c int64) (int64, Row) {
	comment := one(q, "SELECT document_id,role,author,owner_hash FROM comments WHERE id=?", c)
	d := num(comment["document_id"])
	access := reviewAccess(q, s, d)
	if str(comment["role"]) != s.Role || (s.Role == "client" && (str(comment["author"]) != s.Name || str(comment["owner_hash"]) != key)) {
		forbidden()
	}
	return d, access
}
func (a *App) editComment(w http.ResponseWriter, r *http.Request) any {
	s, c, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		d, access := editableComment(q, s, reviewerKey(r, s), c)
		run(q, "UPDATE comments SET body=?,edited_at=? WHERE id=?", clean(b["body"], 6000), now(), c)
		touchReview(q, d)
		audit(q, access["project_id"], s.Name, "Remarque modifiée", fmt.Sprintf("Document %d, remarque %d", d, c))
		return ok()
	})
}
func (a *App) deleteComment(w http.ResponseWriter, r *http.Request) any {
	s, c := a.auth(r, true), pathID(r)
	return transact(a.db, func(q Store) any {
		d, access := editableComment(q, s, reviewerKey(r, s), c)
		run(q, "DELETE FROM comments WHERE id=?", c)
		touchReview(q, d)
		audit(q, access["project_id"], s.Name, "Remarque supprimée", fmt.Sprintf("Document %d, remarque %d", d, c))
		return ok()
	})
}
func (a *App) decision(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		access := reviewAccess(q, s, d)
		status := str(b["status"])
		if (s.Role == "client" && status != "submitted") || (s.Role == "admin" && status != "acknowledged") {
			bad("Décision invalide.")
		}
		if s.Role == "admin" && b["version"] == nil {
			fail(409, "La version de la relecture est requise.")
		}
		checkVersion(q, d, b)
		note := optionalText(b["note"], 4000)
		if status == "submitted" {
			note = "Document et commentaires validés"
		}
		if status == "acknowledged" && note == "" {
			note = "Vos remarques ont été prises en compte par " + studioName(q) + "."
		}
		run(q, "INSERT INTO decisions(document_id,status,author,role,created_at,note) VALUES(?,?,?,?,?,?)", d, status, s.Name, s.Role, now(), note)
		run(q, "UPDATE documents SET locked=1,review_version=review_version+1 WHERE id=?", d)
		run(q, "UPDATE notifications SET status='cancelled',last_error='' WHERE document_id=? AND status='pending'", d)
		action := "Relecture envoyée"
		if status == "acknowledged" {
			action = "Retour administrateur et verrouillage"
		}
		audit(q, access["project_id"], s.Name, action, fmt.Sprintf("Document %d", d))
		return ok()
	})
}
