PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(
 id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL,
 email TEXT NOT NULL, password_hash TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS phases(
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
 name TEXT NOT NULL, position INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS documents(
 id INTEGER PRIMARY KEY, phase_id INTEGER NOT NULL REFERENCES phases(id),
 name TEXT NOT NULL, storage TEXT NOT NULL UNIQUE, pages INTEGER NOT NULL, size INTEGER NOT NULL,
 created_at TEXT NOT NULL, locked INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS comments(
 id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents(id),
 page INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL, body TEXT NOT NULL,
 author TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS resolutions(
 comment_id INTEGER PRIMARY KEY REFERENCES comments(id), resolved INTEGER NOT NULL,
 updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS decisions(
 id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents(id),
 status TEXT NOT NULL, author TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS audit(
 id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id), author TEXT NOT NULL,
 action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
 token_hash TEXT PRIMARY KEY, csrf TEXT NOT NULL, role TEXT NOT NULL,
 project_id INTEGER REFERENCES projects(id), name TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(
 id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id),
 document_id INTEGER NOT NULL REFERENCES documents(id), email TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
 last_error TEXT NOT NULL DEFAULT '', next_attempt INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL, sent_at TEXT);
CREATE TABLE IF NOT EXISTS login_attempts(
 bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS comments_no_update BEFORE UPDATE ON comments BEGIN SELECT RAISE(ABORT,'immutable comment'); END;
CREATE TRIGGER IF NOT EXISTS comments_no_delete BEFORE DELETE ON comments BEGIN SELECT RAISE(ABORT,'immutable comment'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
CREATE TRIGGER IF NOT EXISTS decisions_no_delete BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE INDEX IF NOT EXISTS idx_phases_project ON phases(project_id,position);
CREATE INDEX IF NOT EXISTS idx_documents_phase ON documents(phase_id);
CREATE INDEX IF NOT EXISTS idx_comments_document ON comments(document_id,id);
CREATE INDEX IF NOT EXISTS idx_decisions_document ON decisions(document_id,id);
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_notifications_pending ON notifications(status,next_attempt);
CREATE INDEX IF NOT EXISTS idx_audit_project ON audit(project_id,id);

-- Les remarques historiques sans preuve d'auteur restent en lecture seule.
CREATE TABLE IF NOT EXISTS comment_owners(
 comment_id INTEGER PRIMARY KEY REFERENCES comments(id), owner_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comment_revisions(
 id INTEGER PRIMARY KEY, comment_id INTEGER NOT NULL REFERENCES comments(id),
 body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_comment_revisions ON comment_revisions(comment_id,id);
CREATE TRIGGER IF NOT EXISTS revisions_no_update BEFORE UPDATE ON comment_revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END;
CREATE TRIGGER IF NOT EXISTS revisions_no_delete BEFORE DELETE ON comment_revisions BEGIN SELECT RAISE(ABORT,'immutable revision'); END;
