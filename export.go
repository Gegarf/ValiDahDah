package main

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
)

func (a *App) exportProject(w http.ResponseWriter, r *http.Request) {
	p := pathID(r)
	defer lockDataFiles(a.cfg.DataDir, false)()
	// Copy the metadata under the same lock as other writes. The referenced
	// original PDFs are immutable.
	var manifest Row
	var documents []Row
	func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		s := a.admin(r, false)
		projectAccess(a.db, s, p)
		project := one(a.db, "SELECT id,name,client,email,description,created_at,archived FROM projects WHERE id=?", p)
		phases := list(a.db, "SELECT * FROM phases WHERE project_id=? ORDER BY position,id", p)
		documents = list(a.db, `SELECT d.id,d.phase_id,COALESCE(d.root_id,d.id) AS root_id,d.revision,d.name,d.storage,d.pages,d.size,d.sha256,d.created_at,d.locked,d.archived
		 FROM documents d JOIN phases f ON f.id=d.phase_id WHERE f.project_id=? ORDER BY d.id`, p)
		for _, d := range documents {
			id := num(d["id"])
			d["comments"] = documentComments(a.db, id, s, "")
			for _, c := range d["comments"].([]Row) {
				delete(c, "mine")
			}
			d["decisions"] = list(a.db, "SELECT * FROM decisions WHERE document_id=? ORDER BY id", id)
		}
		manifest = Row{"portal_name": portalName(a.db), "project": project, "phases": phases, "documents": documents,
			"audit": list(a.db, "SELECT * FROM audit WHERE project_id=? ORDER BY id", p)}
	}()
	select {
	case a.uploadSlot <- struct{}{}:
		defer func() { <-a.uploadSlot }()
	default:
		fail(429, "Un traitement PDF est déjà en cours. Réessayez dans quelques instants.")
	}
	file := temporaryExport(a.cfg.DataDir, ".project-export-*.zip")
	defer file.Close()
	z := zip.NewWriter(file)
	defer z.Close()
	for _, d := range documents {
		storage := str(d["storage"])
		if !storageName.MatchString(storage) {
			panic("Nom PDF invalide")
		}
		path := filepath.Join(a.cfg.DataDir, "pdf", storage)
		name := fmt.Sprintf("pdf/document-%d-revision-%02d.pdf", num(d["root_id"]), num(d["revision"]))
		if pdfHash(path) != str(d["sha256"]) {
			fail(409, "L’empreinte d’un PDF a changé. Vérifiez le fichier original.")
		}
		d["file"] = name
		delete(d, "storage")
		func() {
			original, err := os.Open(path)
			must(err)
			defer original.Close()
			entry, err := z.Create(name)
			must(err)
			_, err = io.Copy(entry, original)
			must(err)
		}()
		comments := d["comments"].([]Row)
		decisions := d["decisions"].([]Row)
		if len(comments) == 0 && len(decisions) == 0 {
			continue
		}
		name = fmt.Sprintf("relectures/document-%d-revision-%02d-annote.pdf", num(d["root_id"]), num(d["revision"]))
		entry, err := z.Create(name)
		must(err)
		createAnnotatedPDF(r.Context(), a.cfg.DataDir, storage, comments, decisions, entry)
		d["annotated_file"] = name
	}
	entry, err := z.Create("projet.json")
	must(err)
	encoder := json.NewEncoder(entry)
	encoder.SetIndent("", "  ")
	must(encoder.Encode(manifest))
	must(z.Close())
	info, err := file.Stat()
	must(err)
	_, err = file.Seek(0, io.SeekStart)
	must(err)
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=projet-%d.zip", p))
	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}
