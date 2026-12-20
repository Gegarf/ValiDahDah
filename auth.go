package main

import (
	"crypto/subtle"
	"net"
	"net/http"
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
	if write && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CSRF-Token")), []byte(s.CSRF)) != 1 {
		forbidden()
	}
	return s
}
func (a *App) admin(r *http.Request, write bool) Session {
	s := a.auth(r, write)
	if s.Role != "admin" {
		forbidden()
	}
	return s
}
func projectAccess(q Store, s Session, id int64) {
	if s.Role != "admin" && num(s.ProjectID) != id {
		missing()
	}
	one(q, "SELECT 1 FROM projects WHERE id=? AND (archived=0 OR ?='admin')", id, s.Role)
}

const reviewStatusSQL = `COALESCE((
	SELECT status FROM decisions WHERE document_id=d.id ORDER BY id DESC LIMIT 1
), 'review')`

func docAccess(q Store, s Session, id int64) Row {
	d := one(q, `SELECT f.project_id, d.locked, d.pages
		FROM documents d
		JOIN phases f ON f.id=d.phase_id
		JOIN projects p ON p.id=f.project_id
		WHERE d.id=? AND ((d.archived=0 AND f.archived=0 AND p.archived=0) OR ?='admin')`, id, s.Role)
	projectAccess(q, s, num(d["project_id"]))
	return d
}

func reviewAccess(q Store, s Session, id int64) Row {
	d := docAccess(q, s, id)
	if s.Role == "client" {
		if num(d["locked"]) != 0 {
			fail(409, "Ce PDF est verrouillé.")
		}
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
	c := &http.Cookie{Name: "vali_session", Value: raw, Path: "/", HttpOnly: true, Secure: a.cfg.SecureCookie, SameSite: http.SameSiteStrictMode, MaxAge: 604800, Expires: time.Now().Add(7 * 24 * time.Hour)}
	if expire {
		c.MaxAge = -1
		c.Expires = time.Unix(0, 0)
	}
	return c
}
func (a *App) login(w http.ResponseWriter, r *http.Request) any {
	b := body(w, r)
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	throttle(a.db, "ip:"+ip, 60)
	role, name := "admin", "DahDah Studio"
	var project any
	if b["slug"] != nil {
		slug := clean(b["slug"], 100)
		p := first(a.db, "SELECT id,password_hash FROM projects WHERE slug=? AND archived=0", slug)
		if p == nil {
			fail(401, "Lien ou mot de passe incorrect.")
		}
		bucket := "project:" + strconv.FormatInt(num(p["id"]), 10)
		throttle(a.db, bucket, 15)
		if !verifyPassword(b["password"], str(p["password_hash"])) {
			fail(401, "Lien ou mot de passe incorrect.")
		}
		role = "client"
		project = p["id"]
		name = clean(b["name"], 100)
		run(a.db, "DELETE FROM login_attempts WHERE bucket=?", bucket)
	} else {
		throttle(a.db, "admin", 15)
		h := one(a.db, "SELECT value FROM settings WHERE key='admin_hash'")
		if !verifyPassword(b["password"], str(h["value"])) {
			fail(401, "Mot de passe incorrect.")
		}
		run(a.db, "DELETE FROM login_attempts WHERE bucket='admin'")
	}
	raw, csrf := randomHex(32), randomHex(32)
	transact(a.db, func(q Store) any {
		if old, err := r.Cookie("vali_session"); err == nil {
			run(q, "DELETE FROM sessions WHERE token_hash=?", digest(old.Value))
		}
		run(q, "DELETE FROM sessions WHERE expires<=?", unix())
		run(q, "INSERT INTO sessions VALUES(?,?,?,?,?,?)", digest(raw), csrf, role, project, name, unix()+604800)
		return nil
	})
	http.SetCookie(w, a.cookie(raw, false))
	if role == "client" {
		identity, err := r.Cookie("vali_reviewer")
		key := randomHex(32)
		if err == nil && len(identity.Value) == 64 {
			key = identity.Value
		}
		http.SetCookie(w, &http.Cookie{Name: "vali_reviewer", Value: key, Path: "/", HttpOnly: true, Secure: a.cfg.SecureCookie, SameSite: http.SameSiteStrictMode, MaxAge: 365 * 86400})
	}
	return Session{Role: role, Name: name, CSRF: csrf, ProjectID: project}.public()
}
func (a *App) logout(w http.ResponseWriter, r *http.Request) any {
	s := a.auth(r, true)
	run(a.db, "DELETE FROM sessions WHERE token_hash=?", s.TokenHash)
	http.SetCookie(w, a.cookie("", true))
	return ok()
}
func resetPassword(q Store, p int64, s Session, value any) {
	run(q, "UPDATE projects SET password_hash=? WHERE id=?", hashPassword(value), p)
	run(q, "DELETE FROM sessions WHERE project_id=?", p)
	run(q, "DELETE FROM login_attempts WHERE bucket=?", "project:"+strconv.FormatInt(p, 10))
	audit(q, p, s.Name, "Mot de passe client réinitialisé", "Sessions client révoquées")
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
	p, ok := b["password"].(string)
	confirmation, confirmed := b["confirm_password"].(string)
	if !ok || !confirmed || p != confirmation {
		bad("Les nouveaux mots de passe ne correspondent pas.")
	}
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
