package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
)

func exists(path string) bool { _, err := os.Stat(path); return err == nil }
func marker(path string) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if errors.Is(err, os.ErrExist) {
		return
	}
	must(err)
	must(f.Close())
}
func (a *App) controlStatus(path string) Row {
	result := Row{"status": "idle"}
	data, err := os.ReadFile(path)
	if err == nil && len(data) < 128*1024 {
		v := Row{}
		if json.Unmarshal(data, &v) == nil && v != nil {
			result = v
		}
	}
	return result
}
func (a *App) registerSettings(m *http.ServeMux) {
	a.route(m, "POST /api/admin/password", a.changeAdminPassword)
	a.route(m, "GET /api/notifications", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return list(a.db, "SELECT n.*,p.name AS project_name,d.name AS document_name FROM notifications n JOIN projects p ON p.id=n.project_id JOIN documents d ON d.id=n.document_id ORDER BY n.id DESC LIMIT 100")
	})
	a.route(m, "POST /api/notifications/{id}/retry", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, true)
		run(a.db, "UPDATE notifications SET status='pending',next_attempt=0,attempts=0,last_error='' WHERE id=? AND status IN ('failed','pending')", pathID(r))
		return ok()
	})
	a.route(m, "GET /api/settings", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return Row{"version": version, "public_url": a.cfg.PublicURL, "smtp_configured": a.cfg.SMTPHost != "", "updates_enabled": a.cfg.Updates, "update_pending": exists(filepath.Join(a.cfg.DataDir, "update-request")), "check_pending": exists(filepath.Join(a.cfg.DataDir, "update-check-request")), "update_status": a.controlStatus(a.cfg.StatusPath), "backup_enabled": a.cfg.Backups, "backup_pending": exists(filepath.Join(a.cfg.DataDir, "backup-request")), "backup_status": a.controlStatus(filepath.Join(filepath.Dir(a.cfg.StatusPath), "backup-status.json")), "backups": a.backups()}
	})
	a.route(m, "POST /api/update/check", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, true)
		if !a.cfg.Updates {
			bad("Mises à jour non configurées sur ce serveur.")
		}
		marker(filepath.Join(a.cfg.DataDir, "update-check-request"))
		return ok()
	})
	a.route(m, "POST /api/update", func(w http.ResponseWriter, r *http.Request) any {
		s := a.admin(r, true)
		if !a.cfg.Updates {
			bad("Mises à jour non configurées sur ce serveur.")
		}
		marker(filepath.Join(a.cfg.DataDir, "update-request"))
		audit(a.db, nil, s.Name, "Mise à jour demandée", "Le superviseur externe contrôle les publications GitHub.")
		return ok()
	})
	a.route(m, "POST /api/backups", func(w http.ResponseWriter, r *http.Request) any {
		s := a.admin(r, true)
		if !a.cfg.Backups {
			bad("Les sauvegardes supervisées ne sont pas activées.")
		}
		marker(filepath.Join(a.cfg.DataDir, "backup-request"))
		audit(a.db, nil, s.Name, "Sauvegarde demandée", "Sauvegarde complète")
		return ok()
	})
	m.HandleFunc("GET /api/backups/{name}", func(w http.ResponseWriter, r *http.Request) {
		func() { a.mu.Lock(); defer a.mu.Unlock(); a.admin(r, false) }()
		name := r.PathValue("name")
		if !a.cfg.Backups || !backupName.MatchString(name) {
			missing()
		}
		path := filepath.Join(a.cfg.BackupDir, name)
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() {
			missing()
		}
		file, err := os.Open(path)
		must(err)
		defer file.Close()
		w.Header().Set("Content-Type", "application/gzip")
		w.Header().Set("Content-Disposition", "attachment; filename="+name)
		http.ServeContent(w, r, name, info.ModTime(), file)
	})
}
