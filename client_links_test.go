package main

import (
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestClientLinksAndNotifications(t *testing.T) {
	cfg := Config{DataDir: t.TempDir(), PublicURL: "https://studio.example", SecureCookie: true, AdminPassword: "Mot-de-passe-Test-2026"}
	db := initDB(cfg)
	defer db.Close()
	a := &App{cfg: cfg, db: db}
	p := insert(db, "INSERT INTO projects(name,client,email,created_at) VALUES(?,?,?,?)", "Projet", "Client", "client@example.com", now())
	f := insert(db, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, "Esquisse", 1)
	d := insert(db, "INSERT INTO documents(phase_id,name,storage,pages,size,sha256,created_at) VALUES(?,?,?,?,?,?,?)", f, "Plan", "test.pdf", 1, 1, digest("pdf"), now())
	run(db, "INSERT INTO notifications(project_id,document_id,email,created_at) VALUES(?,?,?,?)", p, d, "client@example.com", now())
	n := a.nextNotification()
	if n == nil || !strings.Contains(str(n["link"]), "?document=") {
		t.Fatal("lien de notification absent")
	}
	link := strings.Split(str(n["link"]), "?")[0]
	token := strings.TrimPrefix(link, cfg.PublicURL+"/r/")
	decoded, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || len(decoded) != 32 {
		t.Fatal("secret aléatoire invalide")
	}
	row := one(db, "SELECT token_hash,expires_at,revoked_at FROM client_links WHERE project_id=?", p)
	if row["token_hash"] != digest(token) || row["revoked_at"] != nil || num(row["expires_at"]) < unix()+29*86400 {
		t.Fatal("empreinte ou expiration incorrecte")
	}
	request := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodGet, str(n["link"]), nil)
		r.SetPathValue("token", token)
		w := httptest.NewRecorder()
		a.redeemClientLink(w, r)
		return w
	}
	for i := 0; i < 2; i++ {
		w := request()
		if w.Code != http.StatusSeeOther || !strings.HasPrefix(w.Header().Get("Location"), "/projet?document=") {
			t.Fatal("le lien doit fonctionner plusieurs fois")
		}
	}
	if got := num(one(db, "SELECT MAX(expires) AS expiry FROM sessions WHERE project_id=?", p)["expiry"]); got != num(row["expires_at"]) {
		t.Fatal("la session dépasse la date d’expiration du lien")
	}
	run(db, "UPDATE client_links SET expires_at=? WHERE token_hash=?", unix()-1, digest(token))
	if request().Header().Get("Location") != "/projet?access=invalid" {
		t.Fatal("lien expiré accepté")
	}
	revokeClientAccess(db, p)
	if a.nextNotification() != nil || first(db, "SELECT 1 FROM sessions WHERE project_id=?", p) != nil {
		t.Fatal("accès révoqué recréé par la file SMTP")
	}
}
