package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode"
)

const defaultPortalName = "ValiDahDah"

func portalName(q Store) string {
	if row := first(q, "SELECT value FROM settings WHERE key='portal_name'"); row != nil && str(row["value"]) != "" {
		return str(row["value"])
	}
	return defaultPortalName
}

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
	a.route(m, "GET /api/settings/smtp", a.getSMTP)
	a.route(m, "PATCH /api/settings/smtp", a.saveSMTP)
	m.HandleFunc("POST /api/settings/smtp/test", a.testSMTP)
	a.route(m, "PATCH /api/settings/name", func(w http.ResponseWriter, r *http.Request) any {
		s := a.admin(r, true)
		name := clean(body(w, r)["name"], 80)
		if strings.IndexFunc(name, unicode.IsControl) >= 0 {
			bad("Le nom doit tenir sur une seule ligne.")
		}
		return transact(a.db, func(q Store) any {
			run(q, "INSERT INTO settings(key,value) VALUES('portal_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", name)
			audit(q, nil, s.Name, "Nom du portail modifié", name)
			return Row{"name": name}
		})
	})
	a.route(m, "GET /api/settings/email-templates", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return emailTemplates(a.db)
	})
	a.route(m, "PATCH /api/settings/email-templates", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, true)
		b := body(w, r)
		t := EmailTemplates{
			DocumentSubject: clean(b["document_subject"], 300),
			DocumentBody:    clean(b["document_body"], 6000),
			ReminderSubject: clean(b["reminder_subject"], 300),
			ReminderBody:    clean(b["reminder_body"], 6000),
		}
		if !strings.Contains(t.DocumentBody, "{lien}") || !strings.Contains(t.ReminderBody, "{lien}") {
			bad("Chaque modèle doit contenir {lien}.")
		}
		data, err := json.Marshal(t)
		must(err)
		run(a.db, "INSERT INTO settings VALUES('email_templates',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", string(data))
		return t
	})
	a.route(m, "POST /api/documents/{id}/notify", func(w http.ResponseWriter, r *http.Request) any {
		s, id := a.admin(r, true), pathID(r)
		kind := str(body(w, r)["kind"])
		if kind != "document" && kind != "reminder" {
			bad("Modèle invalide.")
		}
		return transact(a.db, func(q Store) any {
			d := docAccess(q, s, id)
			if num(d["superseded"]) != 0 || num(d["archived"]) != 0 {
				fail(409, "Document indisponible.")
			}
			p := activePhase(q, num(d["phase_id"]))
			if first(q, "SELECT 1 FROM projects WHERE id=? AND access_enabled=1 AND archived=0", d["project_id"]) == nil {
				fail(409, "L’accès client est coupé.")
			}
			run(q, "INSERT INTO notifications(project_id,document_id,email,kind,created_at) VALUES(?,?,?,?,?)", d["project_id"], id, p["email"], kind, now())
			return ok()
		})
	})
	a.route(m, "GET /api/documents/{id}/email-preview", func(w http.ResponseWriter, r *http.Request) any {
		s, id := a.admin(r, false), pathID(r)
		d := docAccess(a.db, s, id)
		if num(d["superseded"]) != 0 || num(d["archived"]) != 0 {
			fail(409, "Document indisponible.")
		}
		n := one(a.db, "SELECT d.name AS doc,p.name AS project,p.email FROM documents d JOIN phases f ON f.id=d.phase_id JOIN projects p ON p.id=f.project_id WHERE d.id=?", id)
		t := emailTemplates(a.db)
		switch r.URL.Query().Get("kind") {
		case "document":
			n["subject"], n["body"] = t.DocumentSubject, t.DocumentBody
		case "reminder":
			n["subject"], n["body"] = t.ReminderSubject, t.ReminderBody
		default:
			bad("Modèle invalide.")
		}
		n["link"] = a.cfg.PublicURL + "/r/[lien privé généré à l’envoi]"
		subject, message := renderMail(n, portalName(a.db))
		n["subject"], n["body"] = subject, message
		return n
	})
	a.route(m, "GET /api/projects/{id}/notifications", func(w http.ResponseWriter, r *http.Request) any {
		s, id := a.admin(r, false), pathID(r)
		projectAccess(a.db, s, id)
		return list(a.db, "SELECT n.*,p.name AS project_name,d.name AS document_name FROM notifications n JOIN projects p ON p.id=n.project_id JOIN documents d ON d.id=n.document_id WHERE n.project_id=? ORDER BY n.id DESC LIMIT 100", id)
	})
	a.route(m, "POST /api/notifications/{id}/retry", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, true)
		run(a.db, "UPDATE notifications SET status='pending',next_attempt=0,attempts=0,last_error='' WHERE id=? AND status IN ('failed','pending')", pathID(r))
		return ok()
	})
	a.route(m, "GET /api/settings", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return Row{"version": version, "portal_name": portalName(a.db), "public_url": a.cfg.PublicURL, "smtp_configured": a.cfg.smtpSettings().Host != "", "updates_enabled": a.cfg.Updates, "update_pending": exists(filepath.Join(a.cfg.DataDir, "update-request")), "check_pending": exists(filepath.Join(a.cfg.DataDir, "update-check-request")), "update_status": a.controlStatus(a.cfg.StatusPath)}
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
}
