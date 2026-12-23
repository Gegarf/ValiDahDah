package main

import (
	"database/sql"
	"embed"
	"fmt"
	"strings"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// The application ID distinguishes Vali 1.0+ from all prototype databases.
const applicationID = 0x56414c49

var schemaMigrations = loadMigrations()
var schemaVersion = int64(len(schemaMigrations))

func loadMigrations() []string {
	entries, err := migrationFiles.ReadDir("migrations")
	must(err)
	scripts := make([]string, 0, len(entries))
	for i, entry := range entries {
		if entry.IsDir() || !strings.HasPrefix(entry.Name(), fmt.Sprintf("%03d_", i+1)) {
			panic("Numérotation des migrations SQLite invalide.")
		}
		data, err := migrationFiles.ReadFile("migrations/" + entry.Name())
		must(err)
		scripts = append(scripts, string(data))
	}
	if len(scripts) == 0 {
		panic("Schéma SQLite initial absent.")
	}
	return scripts
}

func databaseVersion(q Store) int64 {
	return num(one(q, "PRAGMA user_version")["user_version"])
}

func databaseApplicationID(q Store) int64 {
	return num(one(q, "PRAGMA application_id")["application_id"])
}

// Apply every pending migration in one transaction. A failure rolls back both
// the DDL and the schema version, so a restart can safely retry the upgrade.
func applyMigrations(q Store, from int64, scripts []string) {
	for i := from; i < int64(len(scripts)); i++ {
		run(q, scripts[i])
		run(q, fmt.Sprintf("PRAGMA user_version=%d", i+1))
	}
	if len(list(q, "PRAGMA foreign_key_check")) != 0 {
		panic("Intégrité référentielle SQLite invalide après migration.")
	}
}

func initializeSchema(db *sql.DB, hash string) {
	transact(db, func(q Store) any {
		run(q, schemaMigrations[0])
		run(q, "PRAGMA user_version=1")
		run(q, fmt.Sprintf("PRAGMA application_id=%d", applicationID))
		run(q, "INSERT INTO settings(key,value) VALUES('admin_hash',?)", hash)
		applyMigrations(q, 1, schemaMigrations)
		return nil
	})
}

func migrateSchema(db *sql.DB) {
	v := databaseVersion(db)
	if databaseApplicationID(db) != applicationID || v < 1 || v > schemaVersion {
		panic("Base incompatible : utilisez un nouveau dossier DATA_DIR. Les anciennes données sont conservées.")
	}
	if v == schemaVersion {
		return
	}
	transact(db, func(q Store) any {
		applyMigrations(q, v, schemaMigrations)
		return nil
	})
}
