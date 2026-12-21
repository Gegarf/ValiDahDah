package main

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode"
)

func exportName(name string, id int64) string {
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, name)
	runes := []rune(strings.Trim(name, " ."))
	if len(runes) > 60 {
		runes = runes[:60]
	}
	if len(runes) == 0 {
		return fmt.Sprintf("%d", id)
	}
	return fmt.Sprintf("%s [%d]", string(runes), id)
}

func (a *App) exportProject(w http.ResponseWriter, r *http.Request) {
	p := pathID(r)
	defer lockDataFiles(a.cfg.DataDir, false)()
	// Copy the metadata under the same lock as other writes. The referenced
	// original PDFs are immutable.
	var manifest Row
	var documents []Row
	var projectName string
	phaseNames := map[int64]string{}
	documentNames := map[int64]string{}
	func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		s := a.admin(r, false)
		projectAccess(a.db, s, p)
		project := one(a.db, "SELECT id,name,client,email,description,created_at,archived FROM projects WHERE id=?", p)
		projectName = exportName(str(project["name"]), p)
		phases := list(a.db, "SELECT * FROM phases WHERE project_id=? ORDER BY position,id", p)
		for _, phase := range phases {
			phaseNames[num(phase["id"])] = exportName(str(phase["name"]), num(phase["id"]))
		}
		documents = list(a.db, `SELECT d.id,d.phase_id,COALESCE(d.root_id,d.id) AS root_id,d.revision,d.name,d.storage,d.pages,d.size,d.sha256,d.created_at,d.locked,d.archived
		 FROM documents d JOIN phases f ON f.id=d.phase_id WHERE f.project_id=? ORDER BY d.id`, p)
		for _, d := range documents {
			id := num(d["id"])
			root := num(d["root_id"])
			documentNames[root] = exportName(str(d["name"]), root)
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
		folder := phaseNames[num(d["phase_id"])] + "/" + documentNames[num(d["root_id"])]
		name := fmt.Sprintf("%s/R%02d.pdf", folder, num(d["revision"]))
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
		name = fmt.Sprintf("%s/R%02d-annote.pdf", folder, num(d["revision"]))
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
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": projectName + ".zip"}))
	http.ServeContent(w, r, info.Name(), info.ModTime(), file)
}
