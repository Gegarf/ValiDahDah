package main

import (
	"path/filepath"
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
	run(old, "PRAGMA user_version=3")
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
