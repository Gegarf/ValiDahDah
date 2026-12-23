package main

import (
	"archive/tar"
	"compress/gzip"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestPasswordAndHash(t *testing.T) {
	hash := hashPassword("Mot-de-passe-Test-2026")
	if !verifyPassword("Mot-de-passe-Test-2026", hash) || verifyPassword("faux", hash) || verifyPassword("x", "invalid") {
		t.Fatal("vérification incorrecte")
	}
}
func TestCompleteDataArchive(t *testing.T) {
	data := t.TempDir()
	db := initDB(Config{DataDir: data, AdminPassword: "Mot-de-passe-Test-2026"})
	defer db.Close()
	p := insert(db, "INSERT INTO projects(name,email,created_at) VALUES(?,?,?)", "Projet test", "client@example.com", now())
	f := insert(db, "INSERT INTO phases(project_id,name,position) VALUES(?,?,?)", p, "Esquisse", 1)
	storage := "0123456789abcdef0123456789abcdef.pdf"
	original := []byte("%PDF-1.4 fixture de test")
	if err := os.WriteFile(filepath.Join(data, "pdf", storage), original, 0600); err != nil {
		t.Fatal(err)
	}
	d := insert(db, "INSERT INTO documents(phase_id,name,storage,pages,size,sha256,created_at) VALUES(?,?,?,?,?,?,?)", f, "Plan", storage, 1, len(original), pdfHash(filepath.Join(data, "pdf", storage)), now())
	run(db, "INSERT INTO comments(document_id,page,x,y,body,author,role,owner_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)", d, 1, .5, .5, "Remarque originale", "Client", "client", digest("test"), now())
	// An unrelated partial file must never be copied.
	if err := os.WriteFile(filepath.Join(data, "pdf", "upload.part"), []byte("partial"), 0600); err != nil {
		t.Fatal(err)
	}
	key := make([]byte, 32)
	must(os.WriteFile(filepath.Join(data, "share.key"), key, 0600))
	smtp := []byte(`{"Host":"smtp.example.test","Password":"private"}`)
	must(os.WriteFile(filepath.Join(data, "smtp.json"), smtp, 0600))
	output := filepath.Join(t.TempDir(), "data.tar.gz")
	if err := createDataArchive(data, output); err != nil {
		t.Fatal(err)
	}
	if err := verifyDataArchive(output); err != nil {
		t.Fatal(err)
	}
	staging := t.TempDir()
	if err := extractDataArchive(output, staging); err != nil {
		t.Fatal(err)
	}
	staged, err := os.ReadFile(filepath.Join(staging, "pdf", storage))
	if err != nil || string(staged) != string(original) || extractDataArchive(output, staging) == nil {
		t.Fatal("restauration ou refus d’écrasement incorrect")
	}
	for _, orphan := range []string{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf.part"} {
		if err := os.WriteFile(filepath.Join(data, "pdf", orphan), []byte("orphelin"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	a := &App{cfg: Config{DataDir: data}, db: db}
	release := lockDataFiles(data, true)
	a.removeOrphanedPDFs()
	release()
	for _, orphan := range []string{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.pdf", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.pdf.part"} {
		if _, err := os.Stat(filepath.Join(data, "pdf", orphan)); !os.IsNotExist(err) {
			t.Fatal("PDF orphelin encore présent")
		}
	}
	if _, err := os.Stat(filepath.Join(data, "pdf", storage)); err != nil {
		t.Fatal("PDF référencé supprimé")
	}
	file, err := os.Open(output)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	gz, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	entries := map[string][]byte{}
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		b, err := io.ReadAll(tr)
		if err != nil {
			t.Fatal(err)
		}
		entries[h.Name] = b
	}
	if len(entries) != 4 || string(entries["pdf/"+storage]) != string(original) || string(entries["share.key"]) != string(key) || string(entries["smtp.json"]) != string(smtp) {
		t.Fatalf("contenu de la sauvegarde invalide")
	}
	recovered := filepath.Join(t.TempDir(), databaseName)
	if err = os.WriteFile(recovered, entries[databaseName], 0600); err != nil {
		t.Fatal(err)
	}
	restored := openDB(recovered)
	defer restored.Close()
	if one(restored, "SELECT body FROM comments WHERE document_id=?", d)["body"] != "Remarque originale" {
		t.Fatal("remarque absente")
	}
	if _, err = restored.Exec("UPDATE comments SET page=2"); err == nil {
		t.Fatal("le repère d'une remarque doit rester lié à sa page")
	}
	if createDataArchive(data, output) == nil {
		t.Fatal("écrasement d’une sauvegarde existante")
	}
	// Even a same-sized alteration must be detected during the restore check.
	original[len(original)-1] = '!'
	if err = os.WriteFile(filepath.Join(data, "pdf", storage), original, 0600); err != nil {
		t.Fatal(err)
	}
	altered := filepath.Join(t.TempDir(), "altered.tar.gz")
	if err = createDataArchive(data, altered); err != nil {
		t.Fatal(err)
	}
	if verifyDataArchive(altered) == nil {
		t.Fatal("altération du PDF non détectée")
	}
}

func TestInitialPasswordAndPersistence(t *testing.T) {
	data := t.TempDir()
	db := initDB(Config{DataDir: data})
	h := str(one(db, "SELECT value FROM settings WHERE key='admin_hash'")["value"])
	if h != "" {
		t.Fatal("un mot de passe existe avant l'initialisation")
	}
	db.Close()
	db = initDB(Config{DataDir: data, AdminPassword: "Mot-de-passe-Initial-Perso-2026"})
	if str(one(db, "SELECT value FROM settings WHERE key='admin_hash'")["value"]) != "" {
		t.Fatal("la configuration a modifié une base existante")
	}
	changed := hashPassword("Mot-de-passe-Personnalise-2026")
	run(db, "UPDATE settings SET value=? WHERE key='admin_hash'", changed)
	db.Close()
	db = initDB(Config{DataDir: data})
	defer db.Close()
	current := str(one(db, "SELECT value FROM settings WHERE key='admin_hash'")["value"])
	if current != changed {
		t.Fatal("le mot de passe personnalisé a été réinitialisé")
	}
	custom := initDB(Config{DataDir: t.TempDir(), AdminPassword: "Mot-de-passe-Initial-Perso-2026"})
	defer custom.Close()
	override := str(one(custom, "SELECT value FROM settings WHERE key='admin_hash'")["value"])
	if !verifyPassword("Mot-de-passe-Initial-Perso-2026", override) {
		t.Fatal("surcharge ADMIN_PASSWORD incorrecte")
	}
}

// Test a restoration in an isolated directory; never replace live data.
func verifyDataArchive(path string) (err error) {
	temp, err := os.MkdirTemp(filepath.Dir(path), ".restore-check-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temp)
	return extractDataArchive(path, temp)
}
