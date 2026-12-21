package main

import (
	"encoding/json"
	"net/http"
	"net/mail"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type smtpSettings struct{ Host, Port, Mode, User, Password, From string }

func (c Config) smtpSettings() smtpSettings {
	s := smtpSettings{Port: "587", Mode: "starttls"}
	data, err := os.ReadFile(filepath.Join(c.DataDir, "smtp.json"))
	if err == nil {
		must(json.Unmarshal(data, &s))
	} else if !os.IsNotExist(err) {
		must(err)
	}
	return s
}
func (a *App) getSMTP(w http.ResponseWriter, r *http.Request) any {
	a.admin(r, false)
	s := a.cfg.smtpSettings()
	return Row{"host": s.Host, "port": s.Port, "mode": s.Mode, "user": s.User, "from": s.From, "has_password": s.Password != ""}
}
func (a *App) saveSMTP(w http.ResponseWriter, r *http.Request) any {
	u := a.admin(r, true)
	b := body(w, r)
	s := a.cfg.smtpSettings()
	s.Host = optionalText(b["host"], 253)
	s.Port = optionalText(b["port"], 5)
	s.Mode = optionalText(b["mode"], 16)
	s.User = optionalText(b["user"], 256)
	s.From = optionalText(b["from"], 256)
	if password, ok := b["password"].(string); ok && password != "" {
		s.Password = password
	}
	if b["clear_password"] == true {
		s.Password = ""
	}
	port, err := strconv.Atoi(s.Port)
	if s.Mode != "tls" && s.Mode != "starttls" || err != nil || port < 1 || port > 65535 || strings.ContainsAny(s.Host, "\r\n\t /@") {
		bad("Paramètres SMTP invalides.")
	}
	if s.Host != "" {
		if _, err := mail.ParseAddress(s.From); err != nil {
			bad("Adresse d’expédition invalide.")
		}
	}
	data, err := json.Marshal(s)
	must(err)
	f, err := os.CreateTemp(a.cfg.DataDir, ".smtp-*")
	must(err)
	defer os.Remove(f.Name())
	defer f.Close()
	_, err = f.Write(data)
	must(err)
	must(f.Sync())
	must(f.Close())
	must(os.Rename(f.Name(), filepath.Join(a.cfg.DataDir, "smtp.json")))
	audit(a.db, nil, u.Name, "Configuration SMTP modifiée", "Paramètres enregistrés")
	return ok()
}

func (a *App) testSMTP(w http.ResponseWriter, r *http.Request) {
	var cfg smtpSettings
	var name, recipient string
	func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		a.admin(r, true)
		recipient = email(body(w, r)["email"])
		cfg = a.cfg.smtpSettings()
		if cfg.Host == "" {
			bad("Configurez SMTP avant le test.")
		}
		name = portalName(a.db)
		throttle(a.db, "smtp-test", 5)
	}()
	if err := sendSMTP(cfg, recipient, name+" — Test SMTP", "Message de test du portail "+name+"."); err != nil {
		fail(502, "Échec SMTP : vérifiez les paramètres du serveur et les certificats.")
	}
	respond(w, 200, ok())
}
