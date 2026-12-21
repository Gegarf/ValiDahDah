package main

import (
	"encoding/json"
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
	run(old, "PRAGMA user_version=7")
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

func TestInitialPasswordRequiresChange(t *testing.T) {
	cfg := Config{DataDir: t.TempDir()}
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
	session := request("POST", "/api/login", `{"password":"ValiDahDah!!"}`, 200)
	csrf = str(session["csrf"])
	if session["must_change_password"] != true {
		t.Fatal("première connexion sans changement obligatoire")
	}
	request("GET", "/api/projects", "", 403)
	request("POST", "/api/admin/password", `{"current_password":"ValiDahDah!!","password":"Nouveau-Secret-2026","confirm_password":"Nouveau-Secret-2026"}`, 200)
	request("POST", "/api/login", `{"password":"ValiDahDah!!"}`, 401)
	session = request("POST", "/api/login", `{"password":"Nouveau-Secret-2026"}`, 200)
	if session["must_change_password"] != false {
		t.Fatal("changement exigé après configuration")
	}
	request("GET", "/api/session", "", 200)
}
