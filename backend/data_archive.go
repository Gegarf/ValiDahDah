package main

import (
	"archive/tar"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
)

// createDataArchive snapshots SQLite with VACUUM INTO and archives only the immutable
// original PDFs referenced by that snapshot.
// A partial archive is never published.
func createDataArchive(dataDir, output string) (err error) {
	defer func() {
		if e := recover(); e != nil {
			err = fmt.Errorf("export: %v", e)
		}
	}()
	defer lockDataFiles(dataDir, false)()
	db := openExistingDB(dataDir)
	defer db.Close()
	parent := filepath.Dir(output)
	temp, err := os.MkdirTemp(parent, ".snapshot-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temp)
	snapshot := filepath.Join(temp, databaseName)
	// Bind the path as a parameter, so filenames are never SQL expressions.
	run(db, "VACUUM INTO ?", snapshot)
	snap := openDB(snapshot)
	defer snap.Close()
	docs := list(snap, "SELECT storage FROM documents ORDER BY id")
	if _, e := os.Stat(output); !os.IsNotExist(e) {
		return fmt.Errorf("fichier d’export déjà présent ou inaccessible")
	}
	tempOutput := filepath.Join(temp, "archive.tar.gz")
	file, err := os.OpenFile(tempOutput, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer file.Close()
	gz := gzip.NewWriter(file)
	tw := tar.NewWriter(gz)
	add := func(name, path string) error {
		infoBefore, e := os.Lstat(path)
		if e != nil {
			return e
		}
		if !infoBefore.Mode().IsRegular() {
			return fmt.Errorf("fichier non régulier")
		}
		f, e := os.Open(path)
		if e != nil {
			return e
		}
		defer f.Close()
		info, e := f.Stat()
		if e != nil {
			return e
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("fichier non régulier")
		}
		header := &tar.Header{Name: name, Mode: 0600, Size: info.Size(), ModTime: info.ModTime(), Typeflag: tar.TypeReg}
		if e = tw.WriteHeader(header); e != nil {
			return e
		}
		_, e = io.Copy(tw, f)
		return e
	}
	if err = add(databaseName, snapshot); err != nil {
		return err
	}
	for _, d := range docs {
		s := str(d["storage"])
		if !storageName.MatchString(s) {
			return fmt.Errorf("nom PDF invalide")
		}
		if err = add("pdf/"+s, filepath.Join(dataDir, "pdf", s)); err != nil {
			return err
		}
	}
	for _, name := range []string{"smtp.json", "share.key"} {
		path := filepath.Join(dataDir, name)
		if _, e := os.Stat(path); os.IsNotExist(e) {
			continue
		}
		if err = add(name, path); err != nil {
			return err
		}
	}
	if err = tw.Close(); err != nil {
		return err
	}
	if err = gz.Close(); err != nil {
		return err
	}
	if err = file.Sync(); err != nil {
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	// Link is atomic and refuses to replace an older archive, then temp is removed.
	if err = os.Link(tempOutput, output); err != nil {
		return err
	}
	return nil
}

// Restore into an empty staging directory. Never replace an active database.
func extractDataArchive(path, temp string) (err error) {
	defer func() {
		if e := recover(); e != nil {
			err = fmt.Errorf("contrôle de l’archive : %v", e)
		}
	}()
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	gz, err := gzip.NewReader(file)
	if err != nil {
		return err
	}
	defer gz.Close()
	contents, err := os.ReadDir(temp)
	if err != nil {
		return err
	}
	if len(contents) != 0 {
		return fmt.Errorf("le dossier de restauration doit être vide")
	}
	must(os.Mkdir(filepath.Join(temp, "pdf"), 0700))
	tr := tar.NewReader(gz)
	entries := map[string]int64{}
	var total int64
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		must(err)
		valid := h.Name == databaseName || h.Name == "smtp.json" || h.Name == "share.key" || (strings.HasPrefix(h.Name, "pdf/") && storageName.MatchString(strings.TrimPrefix(h.Name, "pdf/")))
		if !valid || h.Typeflag != tar.TypeReg || h.Size < 0 || (strings.HasPrefix(h.Name, "pdf/") && h.Size > 50*1024*1024) || (h.Name == "smtp.json" && h.Size > 1024*1024) || (h.Name == "share.key" && h.Size != 32) {
			return fmt.Errorf("entrée d’archive invalide")
		}
		if h.Size > (100<<30)-total {
			return fmt.Errorf("archive trop volumineuse")
		}
		total += h.Size
		if _, present := entries[h.Name]; present {
			return fmt.Errorf("entrée de archive dupliquée")
		}
		out, err := os.OpenFile(filepath.Join(temp, h.Name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		must(err)
		n, copyErr := io.Copy(out, tr)
		closeErr := out.Close()
		must(copyErr)
		must(closeErr)
		entries[h.Name] = n
	}
	_, err = io.Copy(io.Discard, gz) // verify the gzip checksum, too
	must(err)
	if _, ok := entries[databaseName]; !ok {
		return fmt.Errorf("base SQLite absente")
	}
	db := openDB(filepath.Join(temp, databaseName))
	defer db.Close()
	run(db, "PRAGMA trusted_schema=OFF")
	migrateSchema(db)
	if one(db, "PRAGMA integrity_check")["integrity_check"] != "ok" || len(list(db, "PRAGMA foreign_key_check")) != 0 {
		return fmt.Errorf("intégrité SQLite invalide")
	}
	docs := list(db, "SELECT storage,size,sha256 FROM documents")
	count := len(entries) - 1
	for _, name := range []string{"smtp.json", "share.key"} {
		if _, ok := entries[name]; ok {
			count--
		}
	}
	if count != len(docs) {
		return fmt.Errorf("nombre de PDF incorrect")
	}
	for _, d := range docs {
		name := "pdf/" + str(d["storage"])
		size, ok := entries[name]
		if !ok || size != num(d["size"]) {
			return fmt.Errorf("PDF absent ou incomplet")
		}
		if pdfHash(filepath.Join(temp, name)) != str(d["sha256"]) {
			return fmt.Errorf("empreinte PDF incorrecte")
		}
	}
	return nil
}

// The active directory pointer is replaced atomically only after the entire
// archive has been extracted and validated. Requests and workers are excluded
// during the switch.
var generationName = regexp.MustCompile(`^import-[0-9]+$`)

func activeDataDir(root string) string {
	name, err := os.ReadFile(filepath.Join(root, "active-data"))
	if os.IsNotExist(err) {
		return root
	}
	must(err)
	if !generationName.Match(name) {
		panic("Dossier de données actif invalide")
	}
	dir := filepath.Join(root, string(name))
	if _, err := os.Stat(filepath.Join(dir, databaseName)); err != nil {
		panic("Base active absente")
	}
	return dir
}

func cleanupData(root, active string) {
	entries, err := os.ReadDir(root)
	must(err)
	for _, entry := range entries {
		name := entry.Name()
		path := filepath.Join(root, name)
		if path == active {
			continue
		}
		if generationName.MatchString(name) || strings.HasPrefix(name, ".archive-") ||
			(active != root && (name == databaseName || name == databaseName+"-wal" || name == databaseName+"-shm" || name == "pdf" || name == "smtp.json" || name == "share.key")) {
			if err := os.RemoveAll(path); err != nil {
				log.Print("Nettoyage des anciennes données en attente")
			}
		}
	}
}

func (a *App) exportData(w http.ResponseWriter, r *http.Request) {
	a.admin(r, false)
	root := a.dataRoot
	if root == "" {
		root = a.cfg.DataDir
	}
	dir, err := os.MkdirTemp(root, ".archive-")
	must(err)
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, "vali.tar.gz")
	must(createDataArchive(a.cfg.DataDir, path))
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", `attachment; filename="vali-donnees-`+now()[:10]+`.tar.gz"`)
	http.ServeFile(w, r, path)
}

func (a *App) importData(w http.ResponseWriter, r *http.Request) {
	a.admin(r, true)
	if r.Header.Get("X-Vali-Confirmation") != "IMPORTER" {
		bad("Confirmez le remplacement des données.")
	}
	root := a.dataRoot
	if root == "" {
		root = a.cfg.DataDir
	}
	dir, err := os.MkdirTemp(root, "import-")
	must(err)
	committed := false
	defer func() {
		if !committed {
			os.RemoveAll(dir)
		}
	}()
	file, err := os.CreateTemp(root, ".archive-")
	must(err)
	defer os.Remove(file.Name())
	defer file.Close()
	// Limit the archive to 100 GiB, without buffering it in memory.
	r.Body = http.MaxBytesReader(w, r.Body, 100<<30)
	_, err = io.Copy(file, r.Body)
	if err != nil {
		bad("Archive incomplète ou trop volumineuse.")
	}
	must(file.Close())
	if err := extractDataArchive(file.Name(), dir); err != nil {
		bad("Archive invalide ou incompatible.")
	}
	cfg := a.cfg
	cfg.DataDir = dir
	// Verify the exact schema, including the immutability triggers.
	db := openExistingDB(dir)
	defer func() {
		if !committed {
			db.Close()
		}
	}()
	const schemaQuery = "SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name"
	if !reflect.DeepEqual(list(db, schemaQuery), list(a.db, schemaQuery)) {
		bad("Schéma SQLite incompatible.")
	}
	hash := str(one(db, "SELECT value FROM settings WHERE key='admin_hash'")["value"])
	if !hashFormat.MatchString(hash) {
		bad("Compte administrateur invalide.")
	}
	if raw, err := os.ReadFile(filepath.Join(dir, "smtp.json")); err == nil {
		var smtp smtpSettings
		if json.Unmarshal(raw, &smtp) != nil {
			bad("Configuration SMTP invalide.")
		}
	}
	if first(db, "SELECT 1 FROM projects WHERE share_nonce <> '' LIMIT 1") != nil {
		key, err := os.ReadFile(filepath.Join(dir, "share.key"))
		if err != nil || len(key) != 32 {
			bad("Clé de partage manquante ou invalide.")
		}
	}
	if first(db, "SELECT 1 FROM purge_guard") != nil {
		bad("Archive SQLite invalide.")
	}
	run(db, "DELETE FROM sessions")
	run(db, "DELETE FROM pending_file_deletions")
	run(db, "PRAGMA journal_mode=WAL")
	run(db, "PRAGMA wal_checkpoint(TRUNCATE)")
	// Flush imported files before publishing the pointer.
	must(filepath.WalkDir(dir, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		return f.Sync()
	}))
	pointer, err := os.CreateTemp(root, ".archive-pointer-")
	must(err)
	defer os.Remove(pointer.Name())
	defer pointer.Close()
	_, err = pointer.WriteString(filepath.Base(dir))
	must(err)
	must(pointer.Sync())
	must(pointer.Close())
	must(os.Rename(pointer.Name(), filepath.Join(root, "active-data")))
	committed = true
	old := a.db
	a.db = db
	a.cfg = cfg
	_ = old.Close()
	rootFD, err := os.Open(root)
	if err == nil {
		err = rootFD.Sync()
		rootFD.Close()
	}
	if err == nil {
		cleanupData(root, dir)
	}
	respond(w, 200, ok())
}
