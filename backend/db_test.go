package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestInitialSchemaAndRejectOldDatabase(t *testing.T) {
	current := initDB(Config{DataDir: t.TempDir()})
	if got := num(one(current, "PRAGMA user_version")["user_version"]); got != schemaVersion {
		t.Fatalf("version du schéma initial incorrecte : %d", got)
	}
	current.Close()

	dir := t.TempDir()
	path := filepath.Join(dir, databaseName)
	old := openDB(path)
	run(old, "CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)")
	run(old, "INSERT INTO settings VALUES('test','ancienne donnée')")
	run(old, fmt.Sprintf("PRAGMA user_version=%d", 11))
	old.Close()
	refused := func() (refused bool) {
		defer func() { refused = recover() != nil }()
		initDB(Config{DataDir: dir}).Close()
		return false
	}()
	if !refused {
		t.Fatal("une ancienne base a été acceptée")
	}
	old = openDB(path)
	defer old.Close()
	if one(old, "SELECT value FROM settings WHERE key='test'")["value"] != "ancienne donnée" || first(old, "SELECT 1 FROM sqlite_schema WHERE name='documents'") != nil {
		t.Fatal("ancienne base modifiée")
	}
}

func TestInitialPasswordSetup(t *testing.T) {
	cfg := Config{DataDir: t.TempDir(), Host: "0.0.0.0", PublicURL: "https://portal.example.com", SecureCookie: true}
	db := initDB(cfg)
	defer db.Close()
	a := &App{cfg: cfg, db: db}
	h := a.handler()
	var cookie *http.Cookie
	var csrf string
	request := func(method, path, body string, status int) Row {
		t.Helper()
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		if cookie != nil {
			r.AddCookie(cookie)
		}
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: %d != %d: %s", method, path, w.Code, status, w.Body.String())
		}
		for _, c := range w.Result().Cookies() {
			if c.Name == "vali_session" {
				cookie = c
			}
		}
		result := Row{}
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	if request("GET", "/api/setup", "", 200)["required"] != true {
		t.Fatal("initialisation indisponible")
	}
	request("GET", "/api/projects", "", 401)
	request("POST", "/api/login", `{"password":"Nouveau-Secret-2026"}`, 409)
	crossOrigin := httptest.NewRequest("POST", "/api/setup", strings.NewReader(`{"password":"Autre-Secret-2026","confirm_password":"Autre-Secret-2026"}`))
	crossOrigin.Header.Set("Content-Type", "application/json")
	crossOrigin.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, crossOrigin)
	if w.Code != 403 {
		t.Fatal("initialisation depuis une origine tierce acceptée")
	}
	request("POST", "/api/setup", `{"password":"Nouveau-Secret-2026","confirm_password":"different"}`, 400)
	request("POST", "/api/setup", `{"password":"court","confirm_password":"court"}`, 400)
	session := request("POST", "/api/setup", `{"password":"Nouveau-Secret-2026","confirm_password":"Nouveau-Secret-2026"}`, 200)
	csrf = str(session["csrf"])
	if cookie == nil || !cookie.Secure || !cookie.HttpOnly || session["role"] != "admin" {
		t.Fatal("session administrateur incorrecte")
	}
	if request("GET", "/api/setup", "", 200)["required"] != false {
		t.Fatal("initialisation encore disponible")
	}
	request("POST", "/api/setup", `{"password":"Autre-Secret-2026","confirm_password":"Autre-Secret-2026"}`, 409)
	request("GET", "/api/session", "", 200)
	settings := request("GET", "/api/settings", "", 200)
	if settings["portal_name"] != "" || settings["studio_name"] != "" {
		t.Fatal("identité préconfigurée")
	}
	request("POST", "/api/projects", `{"name":"Projet","email":"a@example.com"}`, 409)
	request("PATCH", "/api/settings/identity", `{"portal_name":"", "studio_name":"Organisation"}`, 400)
	request("PATCH", "/api/settings/identity", `{"portal_name":"Relecture", "studio_name":"Organisation"}`, 200)
	settings = request("GET", "/api/settings", "", 200)
	if settings["portal_name"] != "Relecture" || settings["studio_name"] != "Organisation" {
		t.Fatal("identité non enregistrée")
	}
	request("POST", "/api/login", `{"password":"Autre-Secret-2026"}`, 401)
	request("POST", "/api/login", `{"password":"Nouveau-Secret-2026"}`, 200)
}

func TestVersionedMigrations(t *testing.T) {
	db := initDB(Config{DataDir: t.TempDir(), AdminPassword: "Mot-de-passe-Test-2026"})
	defer db.Close()
	if databaseVersion(db) != 1 || databaseApplicationID(db) != applicationID {
		t.Fatal("schéma initial non identifié")
	}
	run(db, "INSERT INTO settings VALUES('portal_name','Portail test')")
	scripts := append(append([]string{}, schemaMigrations...), "ALTER TABLE projects ADD COLUMN reference TEXT NOT NULL DEFAULT ''", "SQL incorrect")
	failed := func() (failed bool) {
		defer func() { failed = recover() != nil }()
		transact(db, func(q Store) any { applyMigrations(q, 1, scripts); return nil })
		return false
	}()
	if !failed || databaseVersion(db) != 1 || first(db, "SELECT 1 FROM pragma_table_info('projects') WHERE name='reference'") != nil {
		t.Fatal("migration partielle après échec")
	}
	transact(db, func(q Store) any { applyMigrations(q, 1, scripts[:2]); return nil })
	if databaseVersion(db) != 2 || first(db, "SELECT 1 FROM pragma_table_info('projects') WHERE name='reference'") == nil || portalName(db) != "Portail test" {
		t.Fatal("migration ou conservation des données incorrecte")
	}
}
