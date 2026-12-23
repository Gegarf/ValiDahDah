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
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Version is set by the release build (go build -ldflags '-X main.version=0.9.3').
var version = "0.9.3"

//go:embed all:dist/web
var webFiles embed.FS

type App struct {
	cfg        Config
	db         *sql.DB
	mu         sync.Mutex
	dataGate   sync.RWMutex
	dataRoot   string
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
		w.Header().Set("X-Vali-Version", version)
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
	return recoverHTTP(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/settings/import" || r.URL.Path == "/api/settings/export" {
			a.dataGate.Lock()
			defer a.dataGate.Unlock()
		} else {
			a.dataGate.RLock()
			defer a.dataGate.RUnlock()
		}
		m.ServeHTTP(w, r)
	}))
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
	if len(os.Args) > 1 {
		panic("Commande inconnue.")
	}
	root := c.DataDir
	c.DataDir = activeDataDir(root)
	db := initDB(c)
	a := &App{cfg: c, db: db, dataRoot: root, uploadSlot: make(chan struct{}, 1)}
	defer func() { a.db.Close() }()
	cleanupData(root, c.DataDir)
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
	log.Printf("Vali %s, écoute %s", version, srv.Addr)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		panic(err)
	}
}
