package main

import (
	"archive/tar"
	"compress/gzip"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// createBackup snapshots SQLite with VACUUM INTO and archives only the immutable
// original PDFs referenced by that snapshot (including archived documents).
// A partial archive is never published.
func createBackup(dataDir, output string) (err error) {
	defer func() {
		if e := recover(); e != nil {
			err = fmt.Errorf("sauvegarde: %v", e)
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
		return fmt.Errorf("fichier de sauvegarde déjà présent ou inaccessible")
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

// Test a restoration in an isolated directory; never replace live data.
func verifyBackup(path string) (err error) {
	temp, err := os.MkdirTemp(filepath.Dir(path), ".restore-check-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temp)
	return restoreBackup(path, temp)
}

// Restore into an empty staging directory. Never replace an active database.
func restoreBackup(path, temp string) (err error) {
	defer func() {
		if e := recover(); e != nil {
			err = fmt.Errorf("contrôle de sauvegarde : %v", e)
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
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		must(err)
		valid := h.Name == databaseName || (strings.HasPrefix(h.Name, "pdf/") && storageName.MatchString(strings.TrimPrefix(h.Name, "pdf/")))
		if !valid || h.Typeflag != tar.TypeReg {
			return fmt.Errorf("entrée de sauvegarde invalide")
		}
		if _, present := entries[h.Name]; present {
			return fmt.Errorf("entrée de sauvegarde dupliquée")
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
	db := openExistingDB(temp)
	defer db.Close()
	if one(db, "PRAGMA integrity_check")["integrity_check"] != "ok" || len(list(db, "PRAGMA foreign_key_check")) != 0 {
		return fmt.Errorf("intégrité SQLite invalide")
	}
	docs := list(db, "SELECT storage,size,sha256 FROM documents")
	if len(entries) != len(docs)+1 {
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
