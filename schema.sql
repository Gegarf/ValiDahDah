CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE projects(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, client TEXT NOT NULL,
 email TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
 access_enabled INTEGER NOT NULL DEFAULT 1 CHECK(access_enabled IN (0,1)));
CREATE TABLE client_links(
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64), project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL, revoked_at INTEGER);
CREATE INDEX idx_client_links_project ON client_links(project_id);
CREATE TABLE phases(
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id),
 name TEXT NOT NULL, position INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
-- Each row is an immutable PDF revision. The first revision is the root.
CREATE TABLE documents(
 id INTEGER PRIMARY KEY AUTOINCREMENT, phase_id INTEGER NOT NULL REFERENCES phases(id),
 root_id INTEGER REFERENCES documents(id) DEFERRABLE INITIALLY DEFERRED,
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 name TEXT NOT NULL, storage TEXT NOT NULL UNIQUE, pages INTEGER NOT NULL, size INTEGER NOT NULL,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 created_at TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
 review_version INTEGER NOT NULL DEFAULT 0,
 CHECK((revision=1 AND root_id IS NULL) OR (revision>1 AND root_id IS NOT NULL)),
 UNIQUE(root_id,revision));
CREATE TABLE comments(
 id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES documents(id),
 page INTEGER NOT NULL CHECK(page>=0), x REAL, y REAL, body TEXT NOT NULL,
 author TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','client')), owner_hash TEXT,
 created_at TEXT NOT NULL, edited_at TEXT,
 CHECK((page=0 AND x IS NULL AND y IS NULL) OR (page>0 AND x IS NOT NULL AND y IS NOT NULL AND x BETWEEN 0 AND 1 AND y BETWEEN 0 AND 1)),
 CHECK((role='client' AND owner_hash IS NOT NULL) OR (role='admin' AND owner_hash IS NULL)));
CREATE TABLE decisions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, document_id INTEGER NOT NULL REFERENCES documents(id),
 status TEXT NOT NULL CHECK(status IN ('submitted','cancelled','acknowledged')), author TEXT NOT NULL,
 role TEXT NOT NULL, created_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER REFERENCES projects(id), author TEXT NOT NULL,
 action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE sessions(
 token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, role TEXT NOT NULL,
 project_id INTEGER REFERENCES projects(id), name TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE notifications(
 id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL REFERENCES projects(id),
 document_id INTEGER NOT NULL REFERENCES documents(id), email TEXT NOT NULL,
 kind TEXT NOT NULL DEFAULT 'document' CHECK(kind IN ('document','studio_response')), message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '', next_attempt INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL, sent_at TEXT);
CREATE TABLE login_attempts(
 bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
-- Explicit, transactional purges are the only exception to append-only history.
CREATE TABLE purge_guard(id INTEGER PRIMARY KEY CHECK(id=1));
CREATE TABLE pending_file_deletions(storage TEXT PRIMARY KEY);
CREATE TRIGGER documents_immutable BEFORE UPDATE OF root_id,revision,storage,pages,size,sha256,created_at ON documents BEGIN SELECT RAISE(ABORT,'immutable PDF revision'); END;
CREATE TRIGGER comments_identity_immutable BEFORE UPDATE OF document_id,page,x,y,author,role,owner_hash,created_at ON comments BEGIN SELECT RAISE(ABORT,'immutable comment identity'); END;
CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions WHEN NOT EXISTS(SELECT 1 FROM purge_guard) BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit WHEN NOT EXISTS(SELECT 1 FROM purge_guard) BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER documents_no_delete BEFORE DELETE ON documents WHEN NOT EXISTS(SELECT 1 FROM purge_guard) BEGIN SELECT RAISE(ABORT,'immutable PDF revision'); END;
CREATE INDEX idx_phases_project ON phases(project_id,position);
CREATE INDEX idx_documents_phase ON documents(phase_id);
CREATE INDEX idx_comments_document ON comments(document_id,id);
CREATE INDEX idx_decisions_document ON decisions(document_id,id);
CREATE INDEX idx_sessions_project ON sessions(project_id);
CREATE INDEX idx_notifications_pending ON notifications(status,next_attempt);
CREATE INDEX idx_audit_project ON audit(project_id,id);
