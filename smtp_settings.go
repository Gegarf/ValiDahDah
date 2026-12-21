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
	s := smtpSettings{c.SMTPHost, c.SMTPPort, c.SMTPMode, c.SMTPUser, c.SMTPPassword, c.SMTPFrom}
	data, err := os.ReadFile(filepath.Join(c.DataDir, "smtp.json"))
	if err == nil {
		must(json.Unmarshal(data, &s))
	} else if !os.IsNotExist(err) {
		must(err)
	}
	return s
}
func (c Config) withSMTP() Config {
	s := c.smtpSettings()
	c.SMTPHost, c.SMTPPort, c.SMTPMode, c.SMTPUser, c.SMTPPassword, c.SMTPFrom = s.Host, s.Port, s.Mode, s.User, s.Password, s.From
	return c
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
