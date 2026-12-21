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
	run(db, "INSERT INTO notifications(project_id,document_id,email,kind,created_at) VALUES(?,?,?,'document',?)", p, d, "client@example.com", now())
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
	row := one(db, "SELECT token_hash,revoked_at FROM client_links WHERE project_id=?", p)
	if row["token_hash"] != digest(token) || row["revoked_at"] != nil {
		t.Fatal("empreinte ou révocation incorrecte")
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
	if got := num(one(db, "SELECT MAX(expires) AS expiry FROM sessions WHERE project_id=?", p)["expiry"]); got < unix()+604790 {
		t.Fatal("la session client doit être renouvelable")
	}
	revokeClientAccess(db, p)
	if request().Header().Get("Location") != "/projet?access=invalid" {
		t.Fatal("lien révoqué accepté")
	}
	if a.nextNotification() != nil || first(db, "SELECT 1 FROM sessions WHERE project_id=?", p) != nil {
		t.Fatal("accès révoqué recréé par la file SMTP")
	}
}
