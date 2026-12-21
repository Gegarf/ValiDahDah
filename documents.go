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
	"strings"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
)

const maxPDF = 100 * 1024 * 1024

var storageName = regexp.MustCompile(`^[a-f0-9-]{32,40}\.pdf$`)

func activePhase(q Store, f int64) Row {
	return one(q, "SELECT f.project_id,p.email FROM phases f JOIN projects p ON p.id=f.project_id WHERE f.id=? AND f.archived=0 AND p.archived=0", f)
}
func (a *App) registerDocuments(m *http.ServeMux) {
	m.HandleFunc("POST /api/phases/{id}/documents", a.upload)
	m.HandleFunc("POST /api/documents/{id}/revisions", a.upload)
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
	revision := r.Pattern == "POST /api/documents/{id}/revisions"
	destination := func(q Store) (int64, Row, Row) {
		if !revision {
			return id, activePhase(q, id), nil
		}
		previous := one(q, `SELECT d.phase_id,d.name,d.archived,COALESCE(d.root_id,d.id) AS root_id,d.revision,`+supersededSQL+` AS superseded FROM documents d WHERE d.id=?`, id)
		if num(previous["archived"]) != 0 || num(previous["superseded"]) != 0 {
			fail(409, "Déposez la nouvelle révision depuis le dernier PDF actif.")
		}
		f := num(previous["phase_id"])
		return f, activePhase(q, f), previous
	}
	func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, true); destination(a.db) }()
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
	var name string
	if !revision {
		name = clean(title, 180)
	}
	pages := countPages(r.Context(), tmp)
	hash := pdfHash(tmp)
	// Recheck the session and destination after the upload and CPU-bound validation.
	a.mu.Lock()
	defer a.mu.Unlock()
	u := a.admin(r, true)
	f, p, previous := destination(a.db)
	if previous != nil {
		name = str(previous["name"])
	}
	must(os.Rename(tmp, dest))
	result := transact(a.db, func(q Store) any {
		var root any
		number := int64(1)
		if previous != nil {
			root, number = num(previous["root_id"]), num(previous["revision"])+1
			run(q, "UPDATE documents SET locked=1,archived=1 WHERE id=?", id)
		}
		d := insert(q, "INSERT INTO documents(phase_id,root_id,revision,name,storage,pages,size,sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?)", f, root, number, name, storage, pages, size, hash, now())
		run(q, "INSERT INTO notifications(project_id,document_id,email,created_at) VALUES(?,?,?,?)", p["project_id"], d, p["email"], now())
		audit(q, p["project_id"], u.Name, "PDF ajouté", fmt.Sprintf("%s — Révision %02d", name, number))
		return Row{"id": d, "name": name, "pages": pages, "revision": number}
	})
	stored = true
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
	result["revision"], result["root_id"], result["superseded"] = access["revision"], access["root_id"], access["superseded"]
	if s.Role == "admin" {
		result["revisions"] = list(a.db, docSummarySQL+" WHERE id=? OR root_id=? ORDER BY d.revision DESC", access["root_id"], access["root_id"])
	}
	result["comments"] = documentComments(a.db, d, s, reviewerKey(r, s))
	result["version"] = reviewVersion(a.db, d)
	result["decisions"] = list(a.db, "SELECT * FROM decisions WHERE document_id=? ORDER BY id DESC", d)
	return result
}
func (a *App) patchDoc(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.admin(r, true), pathID(r), body(w, r)
	access := docAccess(a.db, s, d)
	p := access["project_id"]
	return transact(a.db, func(q Store) any {
		if num(access["superseded"]) != 0 {
			fail(409, "Cette ancienne révision est conservée dans l’historique.")
		}
		if v, ok := b["name"]; ok {
			run(q, "UPDATE documents SET name=? WHERE id=?", clean(v, 180), d)
		}
		if v, ok := b["locked"]; ok {
			lock := boolean(v)
			if lock == 1 {
				checkVersion(q, d, b)
			}
			run(q, "UPDATE documents SET locked=?,review_version=review_version+1 WHERE id=?", lock, d)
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
			run(q, "UPDATE documents SET phase_id=? WHERE id=? OR root_id=?", f, access["root_id"], access["root_id"])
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
		fail(409, "La relecture a changé. Actualisez le document avant de continuer.")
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
	}
	c := insert(q, "INSERT INTO comments(document_id,page,x,y,body,author,role,owner_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)", d, page, x, y, clean(b["body"], 6000), s.Name, s.Role, owner, now())
	touchReview(q, d)
	audit(q, access["project_id"], s.Name, "Remarque ajoutée", fmt.Sprintf("Document %d, %s, remarque %d", d, location, c))
	return c
}

func (a *App) comment(w http.ResponseWriter, r *http.Request) any {
	s, d, b := a.auth(r, true), pathID(r), body(w, r)
	return transact(a.db, func(q Store) any {
		access := commentAccess(q, s, d)
		return Row{"id": addComment(q, s, reviewerKey(r, s), d, access, b)}
	})
}
func editableComment(q Store, s Session, key string, c int64) (int64, Row) {
	comment := one(q, "SELECT document_id,role,author,owner_hash FROM comments WHERE id=?", c)
	d := num(comment["document_id"])
	access := commentAccess(q, s, d)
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
		if num(access["superseded"]) != 0 {
			fail(409, "Cette ancienne révision est conservée dans l’historique.")
		}
		status := str(b["status"])
		if (s.Role == "client" && status != "submitted" && status != "cancelled") || (s.Role == "admin" && status != "acknowledged") {
			bad("Décision invalide.")
		}
		if s.Role == "admin" && (b["version"] == nil || num(access["locked"]) != 0) {
			fail(409, "Actualisez ou déverrouillez la relecture avant de répondre.")
		}
		checkVersion(q, d, b)
		if s.Role == "client" {
			pending := str(access["status"]) == "submitted"
			if status == "submitted" && pending {
				fail(409, "La relecture a déjà été envoyée.")
			}
			if status == "cancelled" && (!pending || b["version"] == nil) {
				fail(409, "Actualisez la relecture. Aucun retour à annuler ou version manquante.")
			}
		}
		note := optionalText(b["note"], 4000)
		if status == "acknowledged" && note == "" {
			note = "Vos remarques ont été prises en compte par le studio."
		}
		run(q, "INSERT INTO decisions(document_id,status,author,role,created_at,note) VALUES(?,?,?,?,?,?)", d, status, s.Name, s.Role, now(), note)
		touchReview(q, d)
		action := "Relecture envoyée"
		if status == "cancelled" {
			action = "Retour client annulé"
		}
		if status == "acknowledged" {
			if num(access["archived"]) != 0 {
				fail(409, "Ce document est archivé.")
			}
			run(q, "UPDATE documents SET locked=1 WHERE id=?", d)
			p := activePhase(q, num(access["phase_id"]))
			run(q, "INSERT INTO notifications(project_id,document_id,email,kind,message,created_at) VALUES(?,?,?,?,?,?)", access["project_id"], d, p["email"], "studio_response", note, now())
			action = "Retour du studio et verrouillage"
		}
		audit(q, access["project_id"], s.Name, action, fmt.Sprintf("Document %d", d))
		return ok()
	})
}
