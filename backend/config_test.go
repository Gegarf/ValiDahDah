package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAutomaticPublicURL(t *testing.T) {
	t.Setenv("PUBLIC_URL", "")
	t.Setenv("SECURE_COOKIE", "0")
	t.Setenv("PORT", "8088")
	cfg := readConfig()
	for _, address := range []string{"http://192.0.2.10:9080", "http://studio.example:9080", "http://[2001:db8::1]:9080", "https://studio.example"} {
		r := httptest.NewRequest("GET", address+"/api/settings", nil)
		r.Header.Set("X-Forwarded-Host", "other.example")
		r.Header.Set("X-Forwarded-Proto", "https")
		if got := cfg.requestURL(r); got != address {
			t.Fatalf("adresse automatique : %s, attendu %s", got, address)
		}
	}
	t.Setenv("PUBLIC_URL", "https://validation.example/")
	cfg = readConfig()
	r := httptest.NewRequest("GET", "http://studio.example:9080/api/settings", nil)
	if got := cfg.requestURL(r); got != "https://validation.example" || !cfg.SecureCookie {
		t.Fatalf("adresse publique configurée ignorée : %s", got)
	}
}

func TestProjectLinksWithAutomaticPublicURL(t *testing.T) {
	cfg := Config{DataDir: t.TempDir()}
	db := initDB(cfg)
	defer db.Close()
	run(db, "INSERT INTO settings VALUES('portal_name','Portail test'),('studio_name','Organisation test')")
	a := &App{cfg: cfg, db: db}
	h := a.handler()
	login := httptest.NewRecorder()
	session := a.issueSession(login, httptest.NewRequest("POST", "http://studio.example:9080/api/login", nil), Session{Role: "admin"}, unix()+3600)
	request := httptest.NewRequest("POST", "http://studio.example:9080/api/projects", strings.NewReader(`{"name":"Projet Docker","email":"client@example.com"}`))
	request.AddCookie(login.Result().Cookies()[0])
	request.Header.Set("X-CSRF-Token", session.CSRF)
	response := httptest.NewRecorder()
	h.ServeHTTP(response, request)
	if response.Code != 200 {
		t.Fatalf("création du projet : %d", response.Code)
	}
	var project Row
	if err := json.Unmarshal(response.Body.Bytes(), &project); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(str(project["link"]), "http://studio.example:9080/r/") {
		t.Fatal("le lien de partage doit utiliser l’adresse visitée")
	}
}
