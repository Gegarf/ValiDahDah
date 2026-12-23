package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

type Session struct {
	Role, Name, CSRF, TokenHash string
	ProjectID                   any
}

func (s Session) public() Row {
	return Row{"role": s.Role, "name": s.Name, "csrf": s.CSRF, "project_id": s.ProjectID}
}
func (a *App) auth(r *http.Request, write bool) Session {
	if write && r.URL.Query().Has("preview") {
		forbidden()
	}
	cookie, err := r.Cookie("vali_session")
	if err != nil || len(cookie.Value) != 64 {
		fail(401, "Connexion requise.")
	}
	h := digest(cookie.Value)
	row := first(a.db, "SELECT role,project_id,name,csrf FROM sessions WHERE token_hash=? AND expires>?", h, unix())
	if row == nil {
		fail(401, "Connexion requise.")
	}
	s := Session{Role: str(row["role"]), Name: str(row["name"]), CSRF: str(row["csrf"]), ProjectID: row["project_id"], TokenHash: h}
	if s.Role == "admin" {
		s.Name = studioName(a.db)
	}
	if write && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CSRF-Token")), []byte(s.CSRF)) != 1 {
		forbidden()
	}
	return s
}
func (a *App) admin(r *http.Request, write bool) Session {
	s := a.auth(r, write)
	if s.Role != "admin" || r.URL.Query().Has("preview") {
		forbidden()
	}
	return s
}

// Preview uses the same visibility rules as a client, without issuing a client session.
func (a *App) readSession(r *http.Request) Session {
	s := a.auth(r, false)
	if s.Role == "admin" && r.URL.Query().Has("preview") {
		id, err := strconv.ParseInt(r.URL.Query().Get("preview"), 10, 64)
		if err != nil || id <= 0 {
			bad("Projet invalide.")
		}
		s.Role, s.ProjectID = "client", id
	}
	return s
}
func projectAccess(q Store, s Session, id int64) {
	if s.Role != "admin" && num(s.ProjectID) != id {
		missing()
	}
	one(q, "SELECT 1 FROM projects WHERE id=? AND ((access_enabled=1) OR ?='admin')", id, s.Role)
}

const reviewStatusSQL = `COALESCE((
	SELECT status FROM decisions WHERE document_id=d.id ORDER BY id DESC LIMIT 1
), 'review')`

// An immutable decision always locks the document.
const reviewLockedSQL = `(d.locked<>0 OR EXISTS(SELECT 1 FROM decisions WHERE document_id=d.id))`

func docAccess(q Store, s Session, id int64) Row {
	d := one(q, "SELECT f.project_id,d.phase_id,d.storage,d.sha256,"+reviewLockedSQL+" AS locked,d.pages,"+reviewStatusSQL+" AS status FROM documents d JOIN phases f ON f.id=d.phase_id WHERE d.id=?", id)
	projectAccess(q, s, num(d["project_id"]))
	return d
}

func reviewAccess(q Store, s Session, id int64) Row {
	d := docAccess(q, s, id)
	if num(d["locked"]) != 0 && (s.Role == "client" || d["status"] != "submitted") {
		fail(409, "Ce PDF est verrouillé.")
	}
	return d
}

func throttle(q Store, bucket string, max int64) {
	run(q, "DELETE FROM login_attempts WHERE reset_at<=?", unix())
	run(q, "INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1", bucket, unix()+600)
	if num(one(q, "SELECT count FROM login_attempts WHERE bucket=?", bucket)["count"]) > max {
		fail(429, "Trop de tentatives. Réessayez dans dix minutes.")
	}
}

func (a *App) cookie(raw string, expire bool) *http.Cookie {
	c := &http.Cookie{Name: "vali_session", Value: raw, Path: "/", HttpOnly: true, Secure: a.cfg.SecureCookie, SameSite: http.SameSiteLaxMode, MaxAge: 604800, Expires: time.Now().Add(7 * 24 * time.Hour)}
	if expire {
		c.MaxAge = -1
		c.Expires = time.Unix(0, 0)
	}
	return c
}

func (a *App) issueSession(w http.ResponseWriter, r *http.Request, s Session, expires int64) Session {
	raw := randomHex(32)
	s.CSRF, s.TokenHash = randomHex(32), digest(raw)
	transact(a.db, func(q Store) any {
		if old, err := r.Cookie("vali_session"); err == nil {
			run(q, "DELETE FROM sessions WHERE token_hash=?", digest(old.Value))
		}
		run(q, "DELETE FROM sessions WHERE expires<=?", unix())
		run(q, "INSERT INTO sessions VALUES(?,?,?,?,?,?)", s.TokenHash, s.CSRF, s.Role, s.ProjectID, s.Name, expires)
		return nil
	})
	cookie := a.cookie(raw, false)
	cookie.Secure = cookie.Secure || r.TLS != nil
	cookie.Expires = time.Unix(expires, 0)
	cookie.MaxAge = int(expires - unix())
	if s.Role == "client" {
		cookie.Secure = true
		identity, err := r.Cookie("vali_reviewer")
		key := randomHex(32)
		if err == nil && len(identity.Value) == 64 {
			key = identity.Value
		}
		http.SetCookie(w, &http.Cookie{Name: "vali_reviewer", Value: key, Path: "/", HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode, MaxAge: 365 * 86400})
	}
	http.SetCookie(w, cookie)
	return s
}

func (a *App) login(w http.ResponseWriter, r *http.Request) any {
	b := body(w, r)
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	throttle(a.db, "ip:"+ip, 60)
	throttle(a.db, "admin", 15)
	h := one(a.db, "SELECT value FROM settings WHERE key='admin_hash'")
	if str(h["value"]) == "" {
		fail(409, "Initialisez le mot de passe administrateur.")
	}
	if !verifyPassword(b["password"], str(h["value"])) {
		fail(401, "Mot de passe incorrect.")
	}
	run(a.db, "DELETE FROM login_attempts WHERE bucket='admin'")
	return a.issueSession(w, r, Session{Role: "admin", Name: studioName(a.db)}, unix()+604800).public()
}

func (a *App) setupRequired() bool {
	return str(one(a.db, "SELECT value FROM settings WHERE key='admin_hash'")["value"]) == ""
}

func (a *App) setupAdmin(w http.ResponseWriter, r *http.Request) any {
	if !a.setupRequired() {
		fail(409, "Le compte administrateur est déjà configuré.")
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		forbidden()
	}
	// A browser on another origin must preflight a JSON request.
	// No cross-origin requests are authorized by this endpoint.
	if r.Header.Get("Content-Type") != "application/json" {
		fail(415, "Requête JSON requise.")
	}
	b := body(w, r)
	p := confirmedPassword(b)
	replacement := hashPassword(p)
	transact(a.db, func(q Store) any {
		// The conditional update also prevents a second process claiming the account.
		result, err := q.Exec("UPDATE settings SET value=? WHERE key='admin_hash' AND value=''", replacement)
		must(err)
		n, err := result.RowsAffected()
		must(err)
		if n != 1 {
			fail(409, "Le compte administrateur est déjà configuré.")
		}
		audit(q, nil, "Administration", "Mot de passe administrateur initialisé", "")
		return nil
	})
	return a.issueSession(w, r, Session{Role: "admin", Name: studioName(a.db)}, unix()+604800).public()
}

func (a *App) logout(w http.ResponseWriter, r *http.Request) any {
	s := a.auth(r, true)
	run(a.db, "DELETE FROM sessions WHERE token_hash=?", s.TokenHash)
	http.SetCookie(w, a.cookie("", true))
	return ok()
}

// A fresh bearer link is shown or mailed once. Only its digest is persisted.
func (a *App) createClientLink(q Store, project int64) Row {
	var secret [32]byte
	_, err := rand.Read(secret[:])
	must(err)
	token := base64.RawURLEncoding.EncodeToString(secret[:])
	run(q, "INSERT INTO client_links(token_hash,project_id) VALUES(?,?)", digest(token), project)
	return Row{"link": a.cfg.PublicURL + "/r/" + token}
}

// Keep the signing key outside SQLite and SQLite exports of individual projects, like SMTP secrets.
func (a *App) shareSigningKey() []byte {
	path := filepath.Join(a.cfg.DataDir, "share.key")
	key, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		key = make([]byte, 32)
		_, err = rand.Read(key)
		must(err)
		file, createErr := os.CreateTemp(a.cfg.DataDir, ".share-key-*")
		must(createErr)
		defer os.Remove(file.Name())
		defer file.Close()
		_, err = file.Write(key)
		must(err)
		must(file.Sync())
		must(file.Close())
		err = os.Link(file.Name(), path)
		if os.IsExist(err) {
			key, err = os.ReadFile(path)
		}
	}
	must(err)
	if len(key) != 32 {
		panic("Clé de partage invalide")
	}
	return key
}

// Derive the share link from an independent server key and a random project nonce.
func (a *App) shareClientLink(q Store, project int64, publicURL string) Row {
	key := a.shareSigningKey()
	nonce := str(one(q, "SELECT share_nonce FROM projects WHERE id=?", project)["share_nonce"])
	if nonce == "" {
		nonce = randomHex(32)
		run(q, "UPDATE projects SET share_nonce=? WHERE id=?", nonce, project)
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(nonce))
	token := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	run(q, "INSERT OR IGNORE INTO client_links(token_hash,project_id) VALUES(?,?)", digest(token), project)
	return Row{"link": publicURL + "/r/" + token}
}
func revokeClientAccess(q Store, project int64) {
	run(q, "UPDATE projects SET access_enabled=0,share_nonce='' WHERE id=?", project)
	run(q, "UPDATE client_links SET revoked_at=? WHERE project_id=? AND revoked_at IS NULL", unix(), project)
	run(q, "DELETE FROM sessions WHERE project_id=?", project)
	run(q, "DELETE FROM notifications WHERE project_id=? AND status!='sent'", project)
}

func (a *App) redeemClientLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	a.mu.Lock()
	defer a.mu.Unlock()
	token := r.PathValue("token")
	p := first(a.db, `SELECT p.id,p.email FROM client_links l JOIN projects p ON p.id=l.project_id
 WHERE l.token_hash=? AND l.revoked_at IS NULL AND p.access_enabled=1`, digest(token))
	if len(token) != 43 || p == nil {
		http.Redirect(w, r, "/projet?access=invalid", http.StatusSeeOther)
		return
	}
	target := "/projet"
	if document, err := strconv.ParseInt(r.URL.Query().Get("document"), 10, 64); err == nil && document > 0 {
		target += "?document=" + strconv.FormatInt(document, 10)
	}
	if r.Method == http.MethodGet {
		a.issueSession(w, r, Session{Role: "client", Name: str(p["email"]), ProjectID: p["id"]}, unix()+604800)
	}
	http.Redirect(w, r, target, http.StatusSeeOther)
}

func setAdminPasswordHash(q Store, replacement string) {
	run(q, "UPDATE settings SET value=? WHERE key='admin_hash'", replacement)
	run(q, "DELETE FROM sessions WHERE role='admin'")
	run(q, "DELETE FROM login_attempts WHERE bucket IN ('admin','admin-password-change')")
}

// changeAdminPassword requires a live administrator session, CSRF, the old
// password, and a matching new password confirmation. All admin sessions are
// revoked in the same transaction, but client sessions remain untouched.
func (a *App) changeAdminPassword(w http.ResponseWriter, r *http.Request) any {
	s := a.admin(r, true)
	b := body(w, r)
	throttle(a.db, "admin-password-change", 10)
	h := one(a.db, "SELECT value FROM settings WHERE key='admin_hash'")
	if !verifyPassword(b["current_password"], str(h["value"])) {
		bad("Le mot de passe actuel est incorrect.")
	}
	p := confirmedPassword(b)
	if verifyPassword(p, str(h["value"])) {
		bad("Choisissez un nouveau mot de passe différent.")
	}
	replacement := hashPassword(p)
	transact(a.db, func(q Store) any {
		setAdminPasswordHash(q, replacement)
		audit(q, nil, s.Name, "Mot de passe administrateur modifié", "Sessions administrateur révoquées")
		return nil
	})
	http.SetCookie(w, a.cookie("", true))
	return Row{"ok": true}
}

func confirmedPassword(b Row) string {
	p, ok := b["password"].(string)
	confirmation, confirmed := b["confirm_password"].(string)
	if !ok || !confirmed || p != confirmation {
		bad("Les nouveaux mots de passe ne correspondent pas.")
	}
	return p
}
