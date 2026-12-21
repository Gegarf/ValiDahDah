package main

import (
	"context"
	"database/sql"
	"embed"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Version is set by the release build (go build -ldflags '-X main.version=0.8.5').
var version = "0.8.5"

//go:embed all:dist/web
var webFiles embed.FS

type App struct {
	cfg        Config
	db         *sql.DB
	mu         sync.Mutex
	uploadSlot chan struct{}
}
type jsonHandler func(http.ResponseWriter, *http.Request) any

func ok() Row { return Row{"ok": true} }
func body(w http.ResponseWriter, r *http.Request) Row {
	r.Body = http.MaxBytesReader(w, r.Body, 1024*1024)
	dec := json.NewDecoder(r.Body)
	v := Row{}
	if err := dec.Decode(&v); err != nil || v == nil {
		bad("Données invalides.")
	}
	var extra any
	if dec.Decode(&extra) != io.EOF {
		bad("Données invalides.")
	}
	return v
}
func pathID(r *http.Request) int64 {
	n, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || n < 1 || n > 9007199254740991 {
		bad("Identifiant invalide.")
	}
	return n
}
func respond(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Print("Erreur réponse JSON")
	}
}
func recoverHTTP(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if e := recover(); e != nil {
				if a, ok := e.(apiError); ok {
					respond(w, a.Status, Row{"error": a.Message})
				} else {
					log.Printf("Erreur interne: %v", e)
					respond(w, 500, Row{"error": "Erreur interne du serveur."})
				}
			}
		}()
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Robots-Tag", "noindex, nofollow")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://use.typekit.net https://p.typekit.net; font-src 'self' data: https://use.typekit.net; img-src 'self' data: blob: https://p.typekit.net; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "private, no-store")
		}
		next.ServeHTTP(w, r)
	})
}
func (a *App) route(m *http.ServeMux, pattern string, h jsonHandler) {
	m.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		// Serializes short DB operations; upload parsing and file streaming use separate handlers.
		result := func() any {
			a.mu.Lock()
			defer a.mu.Unlock()
			return h(w, r)
		}()
		respond(w, 200, result)
	})
}
func (a *App) handler() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		if e := a.db.PingContext(r.Context()); e != nil {
			http.Error(w, "indisponible", 503)
			return
		}
		w.Header().Set("X-ValiDahDah-Version", version)
		w.Header().Set("Content-Type", "text/plain")
		fmt.Fprint(w, "ok")
	})
	a.route(m, "POST /api/login", a.login)
	a.route(m, "GET /api/setup", func(w http.ResponseWriter, r *http.Request) any {
		return Row{"required": a.setupRequired()}
	})
	a.route(m, "POST /api/setup", a.setupAdmin)
	a.route(m, "POST /api/logout", a.logout)
	a.route(m, "GET /api/session", func(w http.ResponseWriter, r *http.Request) any { return a.auth(r, false).public() })
	a.registerProjects(m)
	a.registerDocuments(m)
	a.registerSettings(m)
	web, err := fs.Sub(webFiles, "dist/web")
	must(err)
	index, err := fs.ReadFile(web, "index.html")
	must(err)
	indexTemplate, err := template.New("index").Parse(string(index))
	must(err)
	serveIndex := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_ = indexTemplate.Execute(w, struct{ Name, Studio string }{portalName(a.db), studioName(a.db)})
	}
	m.HandleFunc("GET /{$}", serveIndex)
	m.HandleFunc("GET /projet", serveIndex)
	m.HandleFunc("GET /r/{token}", a.redeemClientLink)
	assets := http.FileServer(http.FS(web))
	m.HandleFunc("GET /assets/", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		f, err := web.Open(strings.TrimPrefix(r.URL.Path, "/"))
		if err != nil {
			http.NotFound(w, r)
			return
		}
		stat, err := f.Stat()
		f.Close()
		if err != nil || stat.IsDir() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=3600")
		assets.ServeHTTP(w, r)
	})
	return recoverHTTP(m)
}
func main() {
	defer func() {
		if e := recover(); e != nil {
			log.Printf("Erreur: %v", e)
			os.Exit(1)
		}
	}()
	syscall.Umask(0077)
	if len(os.Args) > 1 && os.Args[1] == "--version" {
		fmt.Println(version)
		return
	}
	c := readConfig()
	if len(os.Args) > 1 && os.Args[1] == "backup" {
		if len(os.Args) != 3 {
			panic("Usage: validahdah backup /chemin/backup.tar.gz")
		}
		must(createBackup(c.DataDir, os.Args[2]))
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "verify-backup" {
		must(verifyBackup(os.Args[2]))
		fmt.Println("Restauration de contrôle réussie : SQLite et PDF vérifiés.")
		return
	}
	if len(os.Args) == 4 && os.Args[1] == "restore-backup" {
		must(restoreBackup(os.Args[2], os.Args[3]))
		fmt.Println("Restauration vérifiée dans le dossier de préparation.")
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "test-smtp" {
		smtp := c.smtpSettings()
		if smtp.Host == "" {
			panic("SMTP non configuré")
		}
		name := defaultPortalName
		if exists(filepath.Join(c.DataDir, databaseName)) {
			db := openExistingDB(c.DataDir)
			name = portalName(db)
			db.Close()
		}
		if err := sendSMTP(smtp, os.Args[2], name+" — Test SMTP", "Message de test du portail "+name+".\r\n"); err != nil {
			panic("Échec SMTP : vérifiez les paramètres du serveur et les certificats.")
		}
		fmt.Println("Message de test accepté par le serveur SMTP.")
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "reset-admin" {
		// Read a new password from stdin, not an argv or a configuration file.
		input, err := io.ReadAll(io.LimitReader(os.Stdin, 1024))
		must(err)
		password := strings.TrimSuffix(strings.TrimSuffix(string(input), "\n"), "\r")
		value := hashPassword(password)
		db := openExistingDB(c.DataDir)
		defer db.Close()
		transact(db, func(q Store) any {
			one(q, "SELECT value FROM settings WHERE key='admin_hash'")
			setAdminPasswordHash(q, value)
			audit(q, nil, "Administration serveur", "Mot de passe administrateur réinitialisé", "Opération hors ligne")
			return nil
		})
		fmt.Println("Mot de passe administrateur réinitialisé.")
		return
	}
	if len(os.Args) > 1 {
		panic("Commande inconnue.")
	}
	db := initDB(c)
	defer db.Close()
	a := &App{cfg: c, db: db, uploadSlot: make(chan struct{}, 1)}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer stop()
	go a.mailWorker(ctx)
	go a.fileDeletionWorker(ctx)
	srv := &http.Server{Addr: net.JoinHostPort(c.Host, c.Port), Handler: a.handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 8 * time.Minute, WriteTimeout: 8 * time.Minute, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	log.Printf("ValiDahDah %s, écoute %s", version, srv.Addr)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		panic(err)
	}
}
