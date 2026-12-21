package main

import (
	"fmt"
	"net/http"
	"slices"
)

var defaultPhases = []string{"Esquisse", "Avant-projet", "Projet", "Administratif", "Consultation des entreprises", "Chantier", "Réception"}

const projectSummarySQL = `SELECT p.id,p.name,p.client,p.email,p.description,p.created_at,p.archived,p.access_enabled,
(SELECT COUNT(*) FROM phases f WHERE f.project_id=p.id AND f.archived=0) AS phases,
(SELECT COUNT(*) FROM documents d JOIN phases f ON d.phase_id=f.id WHERE f.project_id=p.id AND d.archived=0 AND f.archived=0) AS documents,
(SELECT COUNT(*) FROM comments m JOIN documents d ON m.document_id=d.id JOIN phases f ON f.id=d.phase_id WHERE f.project_id=p.id AND d.archived=0 AND f.archived=0) AS comments
FROM projects p ORDER BY p.archived,p.created_at DESC`
const supersededSQL = `EXISTS(SELECT 1 FROM documents newer WHERE newer.root_id=COALESCE(d.root_id,d.id) AND newer.revision>d.revision)`
const docSummarySQL = `SELECT d.id,d.name,d.pages,d.size,d.created_at,d.locked,d.archived,
COALESCE(d.root_id,d.id) AS root_id, d.revision,
` + supersededSQL + ` AS superseded,
(SELECT COUNT(*) FROM comments m WHERE m.document_id=d.id) AS comments,
` + reviewStatusSQL + ` AS status FROM documents d`
const visibleSQL = `d.archived=0 AND NOT ` + supersededSQL

func (a *App) registerProjects(m *http.ServeMux) {
	a.route(m, "GET /api/reviews/pending", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return list(a.db, `SELECT s.id AS decision_id,d.id AS document_id,p.id AS project_id,p.name AS project_name,d.name AS document_name,d.revision,
		 s.author AS client_name,s.created_at AS submitted_at FROM documents d JOIN phases f ON f.id=d.phase_id
		 JOIN projects p ON p.id=f.project_id JOIN decisions s ON s.id=(SELECT MAX(id) FROM decisions WHERE document_id=d.id)
		 WHERE s.status='submitted' AND d.locked=0 AND f.archived=0 AND p.archived=0 AND `+visibleSQL+` ORDER BY s.id DESC`)
	})
	a.route(m, "GET /api/projects", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return list(a.db, projectSummarySQL)
	})
	a.route(m, "GET /api/phase-templates", func(w http.ResponseWriter, r *http.Request) any {
		a.admin(r, false)
		return defaultPhases
	})
	a.route(m, "POST /api/projects", a.createProject)
	a.route(m, "GET /api/projects/{id}", a.getProject)
	m.HandleFunc("GET /api/projects/{id}/export", a.exportProject)
	m.HandleFunc("DELETE /api/projects/{id}", a.purgeProject)
	a.route(m, "PATCH /api/projects/{id}", a.patchProject)
	a.route(m, "POST /api/projects/{id}/regenerate-link", func(w http.ResponseWriter, r *http.Request) any {
		s, p := a.admin(r, true), pathID(r)
		projectAccess(a.db, s, p)
		return transact(a.db, func(q Store) any {
			if num(one(q, "SELECT archived FROM projects WHERE id=?", p)["archived"]) != 0 {
				fail(409, "Réactivez le projet avant de générer un lien.")
			}
			revokeClientAccess(q, p)
			run(q, "UPDATE projects SET access_enabled=1 WHERE id=?", p)
			audit(q, p, s.Name, "Lien client régénéré", "Anciens liens et sessions révoqués")
			return a.createClientLink(q, p)
		})
	})
	a.route(m, "POST /api/projects/{id}/revoke-access", func(w http.ResponseWriter, r *http.Request) any {
		s, p := a.admin(r, true), pathID(r)
		projectAccess(a.db, s, p)
		return transact(a.db, func(q Store) any {
			revokeClientAccess(q, p)
			audit(q, p, s.Name, "Accès client coupé", "Liens et sessions révoqués")
			return ok()
		})
	})
	a.route(m, "POST /api/projects/{id}/share-link", func(w http.ResponseWriter, r *http.Request) any {
		s, p := a.admin(r, true), pathID(r)
		projectAccess(a.db, s, p)
		return transact(a.db, func(q Store) any {
			if first(q, "SELECT 1 FROM projects WHERE id=? AND archived=0 AND access_enabled=1", p) == nil {
				fail(409, "Régénérez le lien pour rétablir l’accès client.")
			}
			audit(q, p, s.Name, "Lien client créé", "Valide 30 jours")
			return a.createClientLink(q, p)
		})
	})
	a.route(m, "POST /api/projects/{id}/phases", a.createPhase)
	a.route(m, "PATCH /api/phases/{id}", a.patchPhase)
	m.HandleFunc("DELETE /api/phases/{id}", a.purgePhase)
	a.route(m, "GET /api/projects/{id}/history", func(w http.ResponseWriter, r *http.Request) any {
		s, p := a.admin(r, false), pathID(r)
		projectAccess(a.db, s, p)
		return list(a.db, "SELECT id,author,action,detail,created_at FROM audit WHERE project_id=? ORDER BY id DESC LIMIT 200", p)
	})
}
func (a *App) createProject(w http.ResponseWriter, r *http.Request) any {
	s, b := a.admin(r, true), body(w, r)
	name, client, mail, description := clean(b["name"], 160), clean(b["client"], 160), email(b["email"]), optionalText(b["description"], 4000)
	selected := defaultPhases
	if v, exists := b["phases"]; exists {
		values, valid := v.([]any)
		if !valid {
			bad("Sélection de phases invalide.")
		}
		selected = make([]string, 0, len(values))
		for _, value := range values {
			name := clean(value, 160)
			if !slices.Contains(defaultPhases, name) || slices.Contains(selected, name) {
				bad("Sélection de phases invalide.")
			}
			selected = append(selected, name)
		}
	} else if v, exists := b["default_phases"]; exists && boolean(v) == 0 {
		selected = nil
	}
	return transact(a.db, func(q Store) any {
		p := insert(q, "INSERT INTO projects(name,client,email,description,created_at) VALUES(?,?,?,?,?)", name, client, mail, description, now())
		for i, n := range defaultPhases {
			if slices.Contains(selected, n) {
				run(q, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, n, i+1)
			}
		}
		audit(q, p, s.Name, "Création du projet", name)
		result := a.createClientLink(q, p)
		result["id"] = p
		return result
	})
}
func (a *App) getProject(w http.ResponseWriter, r *http.Request) any {
	s, p := a.auth(r, false), pathID(r)
	projectAccess(a.db, s, p)
	project := one(a.db, "SELECT id,name,client,description,created_at,archived FROM projects WHERE id=?", p)
	if s.Role == "admin" {
		access := one(a.db, "SELECT email,access_enabled FROM projects WHERE id=?", p)
		project["email"], project["access_enabled"] = access["email"], access["access_enabled"]
		project["access_expires_at"] = one(a.db, "SELECT COALESCE(MAX(expires_at),0) AS expires_at FROM client_links WHERE project_id=? AND revoked_at IS NULL", p)["expires_at"]
	}
	phases := list(a.db, "SELECT id,name,position,archived FROM phases WHERE project_id=? AND (archived=0 OR ?='admin') ORDER BY archived,position,id", p, s.Role)
	visible := make([]Row, 0, len(phases))
	for _, f := range phases {
		docs := list(a.db, docSummarySQL+" WHERE d.phase_id=? AND (?='admin' OR ("+visibleSQL+")) ORDER BY d.archived,d.created_at DESC,d.id DESC", f["id"], s.Role)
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
			address := email(v)
			changed, err := run(q, "UPDATE projects SET email=? WHERE id=? AND email<>?", address, p, address).RowsAffected()
			must(err)
			if changed != 0 {
				revokeClientAccess(q, p)
				run(q, "UPDATE notifications SET email=? WHERE project_id=? AND status='pending'", address, p)
			}
		}
		if v, ok := b["description"]; ok {
			run(q, "UPDATE projects SET description=? WHERE id=?", optionalText(v, 4000), p)
		}
		if v, ok := b["archived"]; ok {
			ar := boolean(v)
			changed, err := run(q, "UPDATE projects SET archived=? WHERE id=? AND archived<>?", ar, p, ar).RowsAffected()
			must(err)
			if changed != 0 && ar == 1 {
				revokeClientAccess(q, p)
			}
		}
		audit(q, p, s.Name, "Paramètres du projet", "Modifiés par l’administration")
		return ok()
	})
}
func (a *App) createPhase(w http.ResponseWriter, r *http.Request) any {
	s, p, b := a.admin(r, true), pathID(r), body(w, r)
	projectAccess(a.db, s, p)
	name := clean(b["name"], 160)
	return transact(a.db, func(q Store) any {
		standard := slices.Index(defaultPhases, name)
		if existing := first(q, "SELECT id,archived FROM phases WHERE project_id=? AND name=? ORDER BY archived,id LIMIT 1", p, name); existing != nil {
			if num(existing["archived"]) != 0 {
				run(q, "UPDATE phases SET archived=0 WHERE id=?", existing["id"])
				audit(q, p, s.Name, "Phase rétablie", name)
				return Row{"id": existing["id"]}
			}
			if standard >= 0 {
				fail(409, "Cette phase est déjà présente dans le projet.")
			}
		}
		position := int64(standard + 1)
		if standard < 0 {
			if v, ok := b["position"]; ok {
				position = integer(v, 1, 9999)
			} else {
				position = max(int64(len(defaultPhases)), num(one(q, "SELECT COALESCE(MAX(position),0) AS position FROM phases WHERE project_id=?", p)["position"])) + 1
				if position > 9999 {
					fail(409, "Aucun numéro de tri disponible.")
				}
			}
		}
		f := insert(q, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, name, position)
		audit(q, p, s.Name, "Ajout d’une phase", name)
		return Row{"id": f}
	})
}
func (a *App) patchPhase(w http.ResponseWriter, r *http.Request) any {
	s, f, b := a.admin(r, true), pathID(r), body(w, r)
	phase := one(a.db, "SELECT project_id,name FROM phases WHERE id=?", f)
	p := phase["project_id"]
	return transact(a.db, func(q Store) any {
		if v, ok := b["name"]; ok {
			name := clean(v, 160)
			if name != str(phase["name"]) && (slices.Contains(defaultPhases, str(phase["name"])) || slices.Contains(defaultPhases, name)) {
				bad("Les noms des phases standard sont fixes.")
			}
			run(q, "UPDATE phases SET name=? WHERE id=?", name, f)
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
