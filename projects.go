package main

import (
	"fmt"
	"net/http"
)

var defaultPhases = []string{"Esquisse", "Avant-projet", "Projet", "Administratif", "Consultation des entreprises", "Chantier", "Réception"}

const projectSummarySQL = `SELECT p.id,p.slug,p.name,p.client,p.email,p.description,p.created_at,p.archived,
(SELECT COUNT(*) FROM phases f WHERE f.project_id=p.id AND f.archived=0) AS phases,
(SELECT COUNT(*) FROM documents d JOIN phases f ON d.phase_id=f.id WHERE f.project_id=p.id AND d.archived=0 AND f.archived=0) AS documents,
(SELECT COUNT(*) FROM comments m JOIN documents d ON m.document_id=d.id JOIN phases f ON f.id=d.phase_id LEFT JOIN resolutions r ON r.comment_id=m.id WHERE f.project_id=p.id AND d.archived=0 AND f.archived=0 AND COALESCE(r.resolved,0)=0) AS comments
FROM projects p ORDER BY p.archived,p.created_at DESC`
const docSummarySQL = `SELECT d.id,d.name,d.pages,d.size,d.created_at,d.locked,d.archived,
(SELECT COUNT(*) FROM comments m WHERE m.document_id=d.id) AS comments,
COALESCE((SELECT status FROM decisions s WHERE s.document_id=d.id ORDER BY s.id DESC LIMIT 1),'review') AS status FROM documents d`
const pendingSQL = `d.archived=0 AND d.locked=0 AND COALESCE((SELECT status FROM decisions s WHERE s.document_id=d.id ORDER BY s.id DESC LIMIT 1),'review')='review'`

func (a *App) share(slug string) string { return a.cfg.PublicURL + "/p/" + slug }
func (a *App) registerProjects(m *http.ServeMux) {
	a.route(m, "GET /api/projects", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return list(a.db, projectSummarySQL)
	})
	a.route(m, "POST /api/projects", a.createProject)
	a.route(m, "GET /api/projects/{id}", a.getProject)
	a.route(m, "PATCH /api/projects/{id}", a.patchProject)
	a.route(m, "POST /api/projects/{id}/reset-password", func(w http.ResponseWriter, r *http.Request) any {
		s, p, b := a.admin(r, true), pathID(r), body(w, r)
		projectAccess(a.db, s, p)
		return transact(a.db, func(q Store) any { resetPassword(q, p, s, b["password"]); return ok() })
	})
	a.route(m, "POST /api/projects/{id}/phases", a.createPhase)
	a.route(m, "PATCH /api/phases/{id}", a.patchPhase)
	a.route(m, "GET /api/projects/{id}/history", func(w http.ResponseWriter, r *http.Request) any {
		s, p := a.admin(r, false), pathID(r)
		projectAccess(a.db, s, p)
		return list(a.db, "SELECT id,author,action,detail,created_at FROM audit WHERE project_id=? ORDER BY id DESC LIMIT 200", p)
	})
}
func (a *App) createProject(w http.ResponseWriter, r *http.Request) any {
	s, b := a.admin(r, true), body(w, r)
	name, client, mail, pass, description, slug := clean(b["name"], 160), clean(b["client"], 160), email(b["email"]), hashPassword(b["password"]), optionalText(b["description"], 4000), randomHex(16)
	defaults := true
	if v, exists := b["default_phases"]; exists {
		defaults = boolean(v) == 1
	}
	return transact(a.db, func(q Store) any {
		p := insert(q, "INSERT INTO projects(slug,name,client,email,password_hash,description,created_at) VALUES(?,?,?,?,?,?,?)", slug, name, client, mail, pass, description, now())
		if defaults {
			for i, n := range defaultPhases {
				run(q, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, n, i+1)
			}
		}
		audit(q, p, s.Name, "Création du projet", name)
		return Row{"id": p, "slug": slug, "link": a.share(slug)}
	})
}
func (a *App) getProject(w http.ResponseWriter, r *http.Request) any {
	s, p := a.auth(r, false), pathID(r)
	projectAccess(a.db, s, p)
	project := one(a.db, "SELECT id,slug,name,client,description,created_at,archived FROM projects WHERE id=?", p)
	if s.Role == "admin" {
		project["share_url"] = a.share(str(project["slug"]))
		project["email"] = one(a.db, "SELECT email FROM projects WHERE id=?", p)["email"]
	}
	phases := list(a.db, "SELECT id,name,position,archived FROM phases WHERE project_id=? AND (archived=0 OR ?='admin') ORDER BY archived,position,id", p, s.Role)
	visible := make([]Row, 0, len(phases))
	for _, f := range phases {
		docs := list(a.db, docSummarySQL+" WHERE d.phase_id=? AND (?='admin' OR ("+pendingSQL+")) ORDER BY d.archived,d.created_at DESC,d.id DESC", f["id"], s.Role)
		f["documents"] = docs
		if s.Role == "admin" || len(docs) > 0 {
			visible = append(visible, f)
		}
	}
	project["phases"] = visible
	return project
}
func (a *App) patchProject(w http.ResponseWriter, r *http.Request) any {
	s, p, b := a.admin(r, true), pathID(r), body(w, r)
	projectAccess(a.db, s, p)
	return transact(a.db, func(q Store) any {
		if v, ok := b["name"]; ok {
			run(q, "UPDATE projects SET name=? WHERE id=?", clean(v, 160), p)
		}
		if v, ok := b["client"]; ok {
			run(q, "UPDATE projects SET client=? WHERE id=?", clean(v, 160), p)
		}
		if v, ok := b["email"]; ok {
			run(q, "UPDATE projects SET email=? WHERE id=?", email(v), p)
		}
		if v, ok := b["description"]; ok {
			run(q, "UPDATE projects SET description=? WHERE id=?", optionalText(v, 4000), p)
		}
		if v, ok := b["password"]; ok {
			resetPassword(q, p, s, v)
		}
		if v, ok := b["archived"]; ok {
			ar := boolean(v)
			changed, err := run(q, "UPDATE projects SET archived=? WHERE id=? AND archived<>?", ar, p, ar).RowsAffected()
			must(err)
			if changed != 0 {
				run(q, "DELETE FROM sessions WHERE project_id=?", p)
			}
		}
		audit(q, p, s.Name, "Paramètres du projet", "Modifiés par l’administration")
		return ok()
	})
}
func (a *App) createPhase(w http.ResponseWriter, r *http.Request) any {
	s, p, b := a.admin(r, true), pathID(r), body(w, r)
	projectAccess(a.db, s, p)
	name, position := clean(b["name"], 160), integer(b["position"], 1, 9999)
	return transact(a.db, func(q Store) any {
		f := insert(q, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, name, position)
		audit(q, p, s.Name, "Ajout d’une phase", name)
		return Row{"id": f}
	})
}
func (a *App) patchPhase(w http.ResponseWriter, r *http.Request) any {
	s, f, b := a.admin(r, true), pathID(r), body(w, r)
	p := one(a.db, "SELECT project_id FROM phases WHERE id=?", f)["project_id"]
	return transact(a.db, func(q Store) any {
		if v, ok := b["name"]; ok {
			run(q, "UPDATE phases SET name=? WHERE id=?", clean(v, 160), f)
		}
		if v, ok := b["position"]; ok {
			run(q, "UPDATE phases SET position=? WHERE id=?", integer(v, 1, 9999), f)
		}
		if v, ok := b["archived"]; ok {
			run(q, "UPDATE phases SET archived=? WHERE id=?", boolean(v), f)
		}
		audit(q, p, s.Name, "Phase modifiée", fmt.Sprintf("Phase %d", f))
		return ok()
	})
}
