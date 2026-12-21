package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"fmt"
	"log"
	"math"
	"net/mail"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/scrypt"
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schema string

const databaseName = "validahdah-go.sqlite3"
const schemaVersion = 8

// Default only for a newly initialized database; existing hashes are untouched.
const defaultAdminPassword = "ValiDahDah!!"

type Row map[string]any

// Store allows the same parameterized queries to run inside or outside a transaction.
type Store interface {
	Exec(string, ...any) (sql.Result, error)
	Query(string, ...any) (*sql.Rows, error)
}

type apiError struct {
	Status  int
	Message string
}

func (e apiError) Error() string { return e.Message }
func fail(code int, msg string)  { panic(apiError{code, msg}) }
func bad(msg string)             { fail(400, msg) }
func forbidden()                 { fail(403, "Action non autorisée.") }
func missing()                   { fail(404, "Élément introuvable.") }
func must(err error) {
	if err != nil {
		panic(err)
	}
}

func now() string { return time.Now().UTC().Format(time.RFC3339Nano) }
func unix() int64 { return time.Now().Unix() }
func randomHex(n int) string {
	b := make([]byte, n)
	_, err := rand.Read(b)
	must(err)
	return hex.EncodeToString(b)
}
func digest(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func list(q Store, query string, args ...any) []Row {
	rows, err := q.Query(query, args...)
	must(err)
	defer rows.Close()
	cols, err := rows.Columns()
	must(err)
	out := make([]Row, 0)
	for rows.Next() {
		values := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range values {
			ptrs[i] = &values[i]
		}
		must(rows.Scan(ptrs...))
		r := Row{}
		for i, col := range cols {
			v := values[i]
			if b, ok := v.([]byte); ok {
				v = string(b)
			}
			r[col] = v
		}
		out = append(out, r)
	}
	must(rows.Err())
	return out
}
func first(q Store, query string, args ...any) Row {
	rows := list(q, query, args...)
	if len(rows) == 0 {
		return nil
	}
	return rows[0]
}
func one(q Store, query string, args ...any) Row {
	r := first(q, query, args...)
	if r == nil {
		missing()
	}
	return r
}
func run(q Store, query string, args ...any) sql.Result {
	res, err := q.Exec(query, args...)
	must(err)
	return res
}
func insert(q Store, query string, args ...any) int64 {
	id, err := run(q, query, args...).LastInsertId()
	must(err)
	return id
}
func transact(db *sql.DB, work func(Store) any) any {
	tx, err := db.Begin()
	must(err)
	defer tx.Rollback()
	result := work(tx)
	must(tx.Commit())
	return result
}
func str(v any) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	return s
}
func num(v any) int64 {
	switch n := v.(type) {
	case int64:
		return n
	case int:
		return int64(n)
	case float64:
		return int64(n)
	}
	return 0
}
func clean(v any, max int) string {
	s, ok := v.(string)
	if !ok {
		bad("Champ invalide.")
	}
	s = strings.TrimSpace(s)
	if s == "" || utf8.RuneCountInString(s) > max {
		bad("Champ vide ou trop long.")
	}
	return s
}
func optionalText(v any, max int) string {
	if v == nil {
		return ""
	}
	s, ok := v.(string)
	if !ok || utf8.RuneCountInString(s) > max {
		bad("Texte invalide ou trop long.")
	}
	return strings.TrimSpace(s)
}
func integer(v any, min, max int64) int64 {
	n, ok := v.(float64)
	if !ok || math.IsNaN(n) || math.IsInf(n, 0) || n != math.Trunc(n) || n < float64(min) || n > float64(max) {
		bad("Nombre invalide.")
	}
	return int64(n)
}
func boolean(v any) int64 {
	b, ok := v.(bool)
	if !ok {
		bad("Valeur booléenne invalide.")
	}
	if b {
		return 1
	}
	return 0
}
func email(v any) string {
	s := clean(v, 254)
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s || strings.ContainsAny(s, "\r\n<>") {
		bad("Adresse e-mail invalide.")
	}
	return s
}
func hashPassword(v any) string {
	p, ok := v.(string)
	if !ok || len(p) < 12 || len(p) > 256 {
		bad("Le mot de passe doit comporter entre 12 et 256 caractères.")
	}
	saltHex := randomHex(16)
	salt, err := hex.DecodeString(saltHex)
	must(err)
	key, err := scrypt.Key([]byte(p), salt, 32768, 8, 1, 64)
	must(err)
	return "scrypt$" + saltHex + "$" + hex.EncodeToString(key)
}

var hashFormat = regexp.MustCompile(`^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$`)

func verifyPassword(v any, hash string) bool {
	p, ok := v.(string)
	if !ok || len(p) > 256 || !hashFormat.MatchString(hash) {
		return false
	}
	parts := strings.Split(hash, "$")
	salt, _ := hex.DecodeString(parts[1])
	key, _ := hex.DecodeString(parts[2])
	actual, err := scrypt.Key([]byte(p), salt, 32768, 8, 1, 64)
	return err == nil && subtle.ConstantTimeCompare(key, actual) == 1
}
func audit(q Store, p any, author, action, detail string) {
	run(q, "INSERT INTO audit(project_id,author,action,detail,created_at) VALUES(?,?,?,?,?)", p, author, action, detail, now())
}
func openExistingDB(dataDir string) *sql.DB {
	path := filepath.Join(dataDir, databaseName)
	_, err := os.Stat(path)
	must(err)
	db := openDB(path)
	if num(one(db, "PRAGMA user_version")["user_version"]) != schemaVersion {
		db.Close()
		panic("Base incompatible : utilisez un nouveau dossier DATA_DIR ou une sauvegarde de la version actuelle.")
	}
	return db
}

func openDB(path string) *sql.DB {
	db, err := sql.Open("sqlite", path)
	must(err)
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	run(db, "PRAGMA busy_timeout=10000")
	run(db, "PRAGMA foreign_keys=ON")
	run(db, "PRAGMA secure_delete=ON")
	return db
}
func initDB(c Config) *sql.DB {
	must(os.MkdirAll(filepath.Join(c.DataDir, "pdf"), 0700))
	db := openDB(filepath.Join(c.DataDir, databaseName))
	defer func() {
		if e := recover(); e != nil {
			db.Close()
			panic(e)
		}
	}()
	v := num(one(db, "PRAGMA user_version")["user_version"])
	if v == 0 && first(db, "SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1") == nil {
		password := c.AdminPassword
		if password == "" {
			password = defaultAdminPassword
		}
		if len(password) < 12 || len(password) > 256 {
			panic(fmt.Errorf("ADMIN_PASSWORD doit comporter 12 à 256 caractères"))
		}
		if password == defaultAdminPassword {
			if c.publicExposure() {
				panic("Mot de passe initial interdit sur le réseau. Configurez ADMIN_PASSWORD ou démarrez en local.")
			}
			log.Print("Mot de passe administrateur par défaut utilisé : changez-le à la première connexion avant d'exposer le portail sur Internet.")
		}
		run(db, "PRAGMA journal_mode=WAL")
		transact(db, func(q Store) any {
			run(q, schema)
			run(q, "INSERT INTO settings(key,value) VALUES('admin_hash',?)", hashPassword(password))
			if password == defaultAdminPassword {
				run(q, "INSERT INTO settings VALUES('admin_setup_required','1')")
			}
			run(q, fmt.Sprintf("PRAGMA user_version=%d", schemaVersion))
			return nil
		})
	} else {
		if v != schemaVersion {
			panic("Base incompatible : utilisez un nouveau dossier DATA_DIR. Les anciennes données sont conservées.")
		}
		existing := first(db, "SELECT value FROM settings WHERE key='admin_hash'")
		if existing == nil || !hashFormat.MatchString(str(existing["value"])) {
			panic("Mot de passe administrateur absent ou invalide dans la base.")
		}
		usesInitialPassword := verifyPassword(defaultAdminPassword, str(existing["value"]))
		if c.publicExposure() && usesInitialPassword {
			panic("Mot de passe initial interdit sur le réseau. Démarrez en local ou utilisez reset-admin.")
		}
		run(db, "PRAGMA journal_mode=WAL")
		if usesInitialPassword {
			run(db, "INSERT OR IGNORE INTO settings VALUES('admin_setup_required','1')")
		} else {
			run(db, "DELETE FROM settings WHERE key='admin_setup_required'")
		}
	}
	return db
}
