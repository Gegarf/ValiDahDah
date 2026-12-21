package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Coordinate physical file removal with snapshots and exports, including the
// separate backup process. Keep this lock outside the application mutex.
func lockDataFiles(dataDir string, exclusive bool) func() {
	f, err := os.OpenFile(filepath.Join(dataDir, ".files.lock"), os.O_CREATE|os.O_RDWR, 0600)
	must(err)
	mode := syscall.LOCK_SH
	if exclusive {
		mode = syscall.LOCK_EX
	}
	if err = syscall.Flock(int(f.Fd()), mode); err != nil {
		_ = f.Close()
		must(err)
	}
	return func() { _ = f.Close() }
}

func purgeDocuments(q Store, docs []Row) {
	// The root foreign key is deferred until the entire group has been purged.
	for _, d := range docs {
		id, storage := d["id"], str(d["storage"])
		if !storageName.MatchString(storage) {
			panic("Nom PDF invalide")
		}
		run(q, "INSERT OR IGNORE INTO pending_file_deletions(storage) VALUES(?)", storage)
		run(q, "DELETE FROM decisions WHERE document_id=?", id)
		run(q, "DELETE FROM comments WHERE document_id=?", id)
		run(q, "DELETE FROM notifications WHERE document_id=?", id)
		run(q, "DELETE FROM documents WHERE id=?", id)
	}
}

// Call under both the exclusive files lock and a.mu. A crash after the database
// commit leaves a durable queue, so the next run removes the remaining originals.
func (a *App) removeDeletedFiles() int {
	for _, row := range list(a.db, "SELECT storage FROM pending_file_deletions") {
		storage := str(row["storage"])
		if !storageName.MatchString(storage) || first(a.db, "SELECT 1 FROM documents WHERE storage=?", storage) != nil {
			continue
		}
		err := os.Remove(filepath.Join(a.cfg.DataDir, "pdf", storage))
		if err == nil || errors.Is(err, os.ErrNotExist) {
			run(a.db, "DELETE FROM pending_file_deletions WHERE storage=?", storage)
		} else {
			log.Print("Suppression d’un PDF en attente : accès au dossier à vérifier")
		}
	}
	return int(num(one(a.db, "SELECT COUNT(*) AS count FROM pending_file_deletions")["count"]))
}

// Called with the exclusive files lock, which also protects active uploads.
func (a *App) removeOrphanedPDFs() {
	dir := filepath.Join(a.cfg.DataDir, "pdf")
	entries, err := os.ReadDir(dir)
	must(err)
	referenced := make(map[string]bool)
	for _, row := range list(a.db, "SELECT storage FROM documents") {
		referenced[str(row["storage"])] = true
	}
	for _, entry := range entries {
		name := entry.Name()
		if !entry.Type().IsRegular() || !storageName.MatchString(strings.TrimSuffix(name, ".part")) || referenced[name] {
			continue
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
			log.Print("Nettoyage d’un PDF orphelin impossible")
		}
	}
}

func (a *App) purge(w http.ResponseWriter, r *http.Request, scope string) {
	id := pathID(r)
	func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, true) }()
	b := body(w, r)
	if b["confirmation"] != "SUPPRIMER" {
		bad("Saisissez SUPPRIMER pour confirmer la suppression définitive.")
	}
	defer lockDataFiles(a.cfg.DataDir, true)()
	a.mu.Lock()
	defer a.mu.Unlock()
	s := a.admin(r, true)
	transact(a.db, func(q Store) any {
		run(q, "INSERT INTO purge_guard VALUES(1)")
		switch scope {
		case "project":
			projectAccess(q, s, id)
			docs := list(q, "SELECT d.id,d.storage FROM documents d JOIN phases f ON f.id=d.phase_id WHERE f.project_id=?", id)
			purgeDocuments(q, docs)
			run(q, "DELETE FROM sessions WHERE project_id=?", id)
			run(q, "DELETE FROM audit WHERE project_id=?", id)
			run(q, "DELETE FROM phases WHERE project_id=?", id)
			run(q, "DELETE FROM projects WHERE id=?", id)
		case "phase":
			phase := one(q, "SELECT project_id,name FROM phases WHERE id=?", id)
			p := num(phase["project_id"])
			projectAccess(q, s, p)
			docs := list(q, "SELECT id,storage FROM documents WHERE phase_id=?", id)
			if b["empty_only"] == true && len(docs) != 0 {
				fail(409, "La phase contient des PDF. Actualisez le projet avant de confirmer leur suppression.")
			}
			purgeDocuments(q, docs)
			run(q, "DELETE FROM phases WHERE id=?", id)
			audit(q, p, s.Name, "Phase supprimée", str(phase["name"]))
		case "document":
			access := docAccess(q, s, id)
			p := access["project_id"]
			docs := list(q, "SELECT id,storage FROM documents WHERE id=? OR root_id=?", access["root_id"], access["root_id"])
			purgeDocuments(q, docs)
			audit(q, p, s.Name, "Document et révisions supprimés", "Suppression définitive des PDF et relectures")
		}
		run(q, "DELETE FROM purge_guard")
		return nil
	})
	pending := a.removeDeletedFiles()
	run(a.db, "PRAGMA wal_checkpoint(TRUNCATE)")
	respond(w, 200, Row{"ok": true, "pending_files": pending})
}

func (a *App) purgeProject(w http.ResponseWriter, r *http.Request)  { a.purge(w, r, "project") }
func (a *App) purgePhase(w http.ResponseWriter, r *http.Request)    { a.purge(w, r, "phase") }
func (a *App) purgeDocument(w http.ResponseWriter, r *http.Request) { a.purge(w, r, "document") }

func (a *App) fileDeletionWorker(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		func() {
			defer func() {
				if recover() != nil {
					log.Print("Contrôle des suppressions de PDF en attente indisponible")
				}
			}()
			defer lockDataFiles(a.cfg.DataDir, true)()
			a.mu.Lock()
			defer a.mu.Unlock()
			a.removeDeletedFiles()
			a.removeOrphanedPDFs()
		}()
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
