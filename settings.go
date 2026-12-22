package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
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

const defaultStudioName = "DahDah Studio"

func studioName(q Store) string {
	if row := first(q, "SELECT value FROM settings WHERE key='studio_name'"); row != nil {
		return str(row["value"])
	}
	return defaultStudioName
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
	a.route(m, "PATCH /api/settings/identity", func(w http.ResponseWriter, r *http.Request) any {
		s := a.admin(r, true)
		b := body(w, r)
		portal := clean(b["portal_name"], 80)
		name := clean(b["studio_name"], 160)
		if strings.IndexFunc(portal, unicode.IsControl) >= 0 || strings.IndexFunc(name, unicode.IsControl) >= 0 {
			bad("Nom invalide.")
		}
		return transact(a.db, func(q Store) any {
			run(q, "INSERT INTO settings VALUES('portal_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", portal)
			run(q, "INSERT INTO settings VALUES('studio_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", name)
			if logo, exists := b["logo"]; exists {
				if logo == "" {
					run(q, "DELETE FROM settings WHERE key='logo'")
				} else {
					raw, err := base64.StdEncoding.DecodeString(str(logo))
					if err != nil || len(raw) > 700*1024 {
						bad("Logo invalide (700 Ko maximum).")
					}
					cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
					if err != nil || (format != "png" && format != "jpeg") || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 2048 || cfg.Height > 2048 {
						bad("Choisissez un logo PNG ou JPEG de 2048 pixels maximum.")
					}
					if _, _, err = image.Decode(bytes.NewReader(raw)); err != nil {
						bad("Logo illisible.")
					}
					run(q, "INSERT INTO settings VALUES('logo',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", str(logo))
				}
			}
			audit(q, nil, s.Name, "Identité du portail modifiée", portal+" — "+name)
			return ok()
		})
	})
	m.HandleFunc("GET /logo", func(w http.ResponseWriter, r *http.Request) {
		row := func() Row {
			a.mu.Lock()
			defer a.mu.Unlock()
			return first(a.db, "SELECT value FROM settings WHERE key='logo'")
		}()
		w.Header().Set("Cache-Control", "no-store")
		if row == nil {
			http.Redirect(w, r, "/assets/dahdahstudio_logo.png", http.StatusTemporaryRedirect)
			return
		}
		raw, err := base64.StdEncoding.DecodeString(str(row["value"]))
		must(err)
		w.Header().Set("Content-Type", http.DetectContentType(raw))
		_, _ = w.Write(raw)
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
			if num(d["locked"]) != 0 {
				fail(409, "La relecture de ce PDF est terminée.")
			}
			p := one(q, "SELECT email,access_enabled FROM projects WHERE id=?", d["project_id"])
			if num(p["access_enabled"]) == 0 {
				fail(409, "L’accès client est coupé.")
			}
			if a.cfg.PublicURL == "" {
				bad("Configurez l’adresse publique du portail (PUBLIC_URL) avant d’envoyer un e-mail.")
			}
			run(q, "INSERT INTO notifications(project_id,document_id,email,kind,created_at) VALUES(?,?,?,?,?)", d["project_id"], id, p["email"], kind, now())
			return ok()
		})
	})
	a.route(m, "GET /api/documents/{id}/email-preview", func(w http.ResponseWriter, r *http.Request) any {
		s, id := a.admin(r, false), pathID(r)
		if num(docAccess(a.db, s, id)["locked"]) != 0 {
			fail(409, "La relecture de ce PDF est terminée.")
		}
		n := one(a.db, "SELECT d.name AS doc,p.name AS project,p.email FROM documents d JOIN phases f ON f.id=d.phase_id JOIN projects p ON p.id=f.project_id WHERE d.id=?", id)
		kind := r.URL.Query().Get("kind")
		if kind == "" {
			kind = "document"
			if first(a.db, "SELECT 1 FROM notifications WHERE document_id=? AND status='sent'", id) != nil {
				kind = "reminder"
			}
		}
		n["kind"] = kind
		if kind != "document" && kind != "reminder" {
			bad("Modèle invalide.")
		}
		n["subject"], n["body"] = emailTemplates(a.db).message(kind)
		n["link"] = a.cfg.requestURL(r) + "/r/[lien privé généré à l’envoi]"
		n["organisation"] = studioName(a.db)
		subject, message := renderMail(n, portalName(a.db))
		n["subject"], n["body"] = subject, message
		return n
	})
	a.route(m, "GET /api/projects/{id}/notifications", func(w http.ResponseWriter, r *http.Request) any {
		s, id := a.admin(r, false), pathID(r)
		projectAccess(a.db, s, id)
		return list(a.db, "SELECT n.*,p.name AS project_name,d.name AS document_name FROM notifications n JOIN projects p ON p.id=n.project_id JOIN documents d ON d.id=n.document_id WHERE n.project_id=? ORDER BY n.id DESC LIMIT 100", id)
	})
	a.route(m, "GET /api/settings", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return Row{"version": version, "portal_name": portalName(a.db), "studio_name": studioName(a.db), "public_url": a.cfg.requestURL(r), "smtp_configured": a.cfg.smtpSettings().Host != "", "updates_enabled": a.cfg.Updates, "update_pending": exists(filepath.Join(a.cfg.DataDir, "update-request")), "check_pending": exists(filepath.Join(a.cfg.DataDir, "update-check-request")), "update_status": a.controlStatus(a.cfg.StatusPath)}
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
