package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/color"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/types"
)

var pdfConfigOnce sync.Once

func pdfConfiguration() *model.Configuration {
	pdfConfigOnce.Do(func() { model.ConfigPath = "disable" })
	conf := model.NewDefaultConfiguration()
	conf.ValidationMode = model.ValidationRelaxed
	return conf
}

// Match the PDF.js viewport's top-left normalized coordinates, accounting for
// page rotation and the visible crop box. The icon is centered near the pin.
func annotationRect(attrs *model.InheritedPageAttrs, x, y float64) types.Rectangle {
	box := *attrs.MediaBox
	if crop := attrs.CropBox; crop != nil {
		visible := types.NewRectangle(max(box.LL.X, crop.LL.X), max(box.LL.Y, crop.LL.Y), min(box.UR.X, crop.UR.X), min(box.UR.Y, crop.UR.Y))
		if visible.UR.X > visible.LL.X && visible.UR.Y > visible.LL.Y {
			box = *visible
		}
	}
	var u, v float64
	switch (attrs.Rotate%360 + 360) % 360 {
	case 90:
		u, v = y, x
	case 180:
		u, v = 1-x, y
	case 270:
		u, v = 1-y, 1-x
	default:
		u, v = x, 1-y
	}
	w, h := box.UR.X-box.LL.X, box.UR.Y-box.LL.Y
	size := min(20.0, w, h)
	px := max(box.LL.X, min(box.UR.X-size, box.LL.X+u*w-size/2))
	py := max(box.LL.Y, min(box.UR.Y-size, box.LL.Y+v*h-size/2))
	return *types.NewRectangle(px, py, px+size, py+size)
}

// On Linux an unlinked temporary file remains usable via its descriptor and
// cannot accumulate on disk after a process interruption.
func temporaryExport(dataDir, pattern string) *os.File {
	f, err := os.CreateTemp(dataDir, pattern)
	must(err)
	if err = os.Remove(f.Name()); err != nil {
		_ = f.Close()
		must(err)
	}
	return f
}

// Native PDF annotations preserve the original pages. The first page carries
// a discussion note with all messages and decisions, including general remarks.
func createAnnotatedPDF(ctx context.Context, dataDir, storage string, remarks, decisions []Row, output io.Writer) {
	if !storageName.MatchString(storage) {
		panic("Nom PDF invalide")
	}
	original, err := os.Open(filepath.Join(dataDir, "pdf", storage))
	must(err)
	defer original.Close()
	if len(remarks) == 0 && len(decisions) == 0 {
		_, err = io.Copy(output, original)
		must(err)
		return
	}
	conf := pdfConfiguration()
	conf.Cmd = model.ADDANNOTATIONS
	pdf, err := api.ReadValidateAndOptimize(ctx, original, conf, nil)
	must(err)
	annotations := map[int][]model.AnnotationRenderer{}
	pageAttrs := map[int]*model.InheritedPageAttrs{}
	attrsFor := func(page int) *model.InheritedPageAttrs {
		if attrs := pageAttrs[page]; attrs != nil {
			return attrs
		}
		_, _, attrs, err := pdf.PageDict(ctx, page, false)
		must(err)
		pageAttrs[page] = attrs
		return attrs
	}
	var conversation strings.Builder
	for _, c := range remarks {
		page := int(num(c["page"]))
		location := "Général"
		if page > 0 {
			location = fmt.Sprintf("Page %d", page)
		}
		content := fmt.Sprintf("Remarque %d — %s — %s\n%s\n%s", num(c["number"]), location, str(c["author"]), str(c["created_at"]), str(c["body"]))
		if edited := str(c["edited_at"]); edited != "" {
			content += "\nModifiée : " + edited
		}
		conversation.WriteString(content + "\n\n")
		if page == 0 {
			continue
		}
		col := color.NewSimpleColor(0xa1732c)
		ann := model.NewTextAnnotation(annotationRect(attrsFor(page), coordinate(c["x"]), coordinate(c["y"])), 0, content, "validahdah-"+randomHex(12), "", model.AnnPrint|model.AnnNoZoom|model.AnnNoRotate, &col, str(c["author"]), nil, nil, "", fmt.Sprintf("Remarque %d", num(c["number"])), 0, 0, 0, false, "Comment")
		if created, err := time.Parse(time.RFC3339Nano, str(c["created_at"])); err == nil {
			ann.CreationDate = types.DateString(created)
		}
		annotations[page] = append(annotations[page], ann)
	}
	for _, d := range decisions {
		label := "Relecture envoyée"
		switch str(d["status"]) {
		case "submitted":
			label = "Retour du client validé"
		case "cancelled":
			label = "Retour du client annulé"
		case "acknowledged":
			label = "Retour du studio"
		}
		fmt.Fprintf(&conversation, "%s — %s\n%s\n%s\n\n", label, str(d["author"]), str(d["created_at"]), str(d["note"]))
	}
	// Place the general discussion on the first page, away from the plan's pins.
	col := color.NewSimpleColor(0x82917f)
	ann := model.NewTextAnnotation(annotationRect(attrsFor(1), .03, .03), 0, conversation.String(), "validahdah-"+randomHex(12), "", model.AnnPrint|model.AnnNoZoom|model.AnnNoRotate, &col, "DahDah Studio", nil, nil, "", "Échanges et décisions", 0, 0, 0, false, "Note")
	annotations[1] = append(annotations[1], ann)
	added, err := pdfcpu.AddAnnotationsMap(ctx, pdf, annotations, false)
	must(err)
	if !added {
		panic("Les annotations PDF n’ont pas été créées")
	}
	must(api.Write(ctx, pdf, output, conf))
}

func (a *App) annotatedPDF(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	defer lockDataFiles(a.cfg.DataDir, false)()
	var doc Row
	var remarks, decisions []Row
	func() {
		a.mu.Lock()
		defer a.mu.Unlock()
		s := a.auth(r, false)
		docAccess(a.db, s, id)
		doc = one(a.db, "SELECT id,storage,sha256,revision FROM documents WHERE id=?", id)
		remarks = documentComments(a.db, id, s, "")
		decisions = list(a.db, "SELECT * FROM decisions WHERE document_id=? ORDER BY id", id)
	}()
	storage := str(doc["storage"])
	if !storageName.MatchString(storage) {
		panic("Nom PDF invalide")
	}
	if pdfHash(filepath.Join(a.cfg.DataDir, "pdf", storage)) != str(doc["sha256"]) {
		fail(409, "L’empreinte du PDF a changé. Vérifiez le fichier original.")
	}
	select {
	case a.uploadSlot <- struct{}{}:
		defer func() { <-a.uploadSlot }()
	default:
		fail(429, "Un traitement PDF est déjà en cours. Réessayez dans quelques instants.")
	}
	file := temporaryExport(a.cfg.DataDir, ".annotated-*.pdf")
	defer file.Close()
	createAnnotatedPDF(r.Context(), a.cfg.DataDir, storage, remarks, decisions, file)
	_, err := file.Seek(0, io.SeekStart)
	must(err)
	name := fmt.Sprintf("document-%d-R%02d-annote.pdf", id, num(doc["revision"]))
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", "attachment; filename="+name)
	http.ServeContent(w, r, name, time.Time{}, file)
}
