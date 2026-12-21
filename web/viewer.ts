import type { Doc, PdfJs, Project } from "./types";
import {
  $,
  api,
  app,
  brand,
  btn,
  clientPage,
  count,
  date,
  dialog,
  es,
  field,
  form,
  icon,
  isAdmin,
  modal,
  pill,
  previewURL,
  previewing,
  state,
  textarea,
  toast,
} from "./core";
import { openProject, refreshReviewAlerts } from "./projects";

const pdfModuleUrl = "/assets/vendor/pdfjs/pdf.min.mjs";

let pdfjsPromise: Promise<PdfJs> | undefined;

function loadPDFJs() {
  return (pdfjsPromise ??= import(/* @vite-ignore */ pdfModuleUrl).then(
    (pdfjs: PdfJs) => {
      pdfjs.GlobalWorkerOptions.workerSrc =
        "/assets/vendor/pdfjs/pdf.worker.min.mjs";
      return pdfjs;
    },
  ));
}

let commentWidth = 340;

try {
  const saved = JSON.parse(
    localStorage.getItem("validahdah-display") || "null",
  );
  if (
    saved &&
    Number.isInteger(saved.width) &&
    saved.width >= 260 &&
    saved.width <= 640
  )
    commentWidth = saved.width;
} catch {}

function applyCommentWidth() {
  document.documentElement.style.setProperty(
    "--remark-width",
    commentWidth + "px",
  );
}

applyCommentWidth();

function closePDF() {
  state.renderToken++;
  try {
    state.renderTask?.cancel();
  } catch {}
  if (state.pdf) {
    state.pdf.destroy().catch(() => {});
    state.pdf = null;
  }
  state.doc = null;
  state.draft = null;
  state.selected = null;
}

async function openDoc(id: number) {
  closePDF();
  state.doc = await api<Doc>("/documents/" + id);
  state.project = await api<Project>("/projects/" + state.doc!.project_id);
  state.page = 1;
  state.zoom = 1;
  state.filter = "all";
  state.view = "viewer";
  if (!isAdmin() && clientPage())
    history.replaceState(null, "", previewURL("/projet?document=" + id));
  renderViewer();
  const docId = state.doc!.id;
  try {
    const pdfjs = await loadPDFJs();
    let pdf = await pdfjs.getDocument({
      url: previewURL("/api/documents/" + id + "/file"),
      cMapUrl: "/assets/vendor/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/assets/vendor/pdfjs/standard_fonts/",
      wasmUrl: "/assets/vendor/pdfjs/wasm/",
      iccUrl: "/assets/vendor/pdfjs/iccs/",
      disableRange: false,
      disableStream: false,
      isEvalSupported: false,
    }).promise;
    if (state.doc?.id !== docId || state.view !== "viewer") {
      await pdf.destroy();
      return;
    }
    state.pdf = pdf;
    await renderPage();
  } catch (e) {
    if ($("#canvasArea") && state.doc?.id === docId)
      $("#canvasArea").innerHTML =
        '<div class="empty"><h3>Impossible de lire ce PDF</h3><p>' +
        es((e as Error).message) +
        '</p><a class="btn" target="_blank" rel="noopener" href="' +
        previewURL("/api/documents/" + id + "/file") +
        '">Ouvrir le PDF</a></div>';
  }
}

function viewerSidebar() {
  const phases = state.project!.phases.filter((f) => !f.archived);
  return (
    brand(true) +
    phases
      .map(
        (f) =>
          '<div class="viewer-group"><div class="viewer-group-title">' +
          String(f.position).padStart(2, "0") +
          " · " +
          es(f.name) +
          "</div>" +
          f.documents
            .filter((d) => !d.superseded || d.id === state.doc!.id)
            .map(
              (d) =>
                '<button class="viewer-doc ' +
                (d.id === state.doc!.id ? "current" : "") +
                '" data-action="open-doc" data-id="' +
                d.id +
                '">' +
                icon("file") +
                "<span>" +
                es(d.name) +
                " · R" +
                String(d.revision).padStart(2, "0") +
                "</span></button>",
            )
            .join("") +
          "</div>",
      )
      .join("")
  );
}

function viewerHead() {
  let d = state.doc!;
  return (
    btn(
      "back-project",
      "",
      "back",
      "icon",
      'title="Retour au projet" aria-label="Retour au projet"',
    ) +
    '<div class="viewer-title"><small>' +
    es(d.project_name) +
    " / " +
    es(d.phase_name) +
    "</small><h3>" +
    es(d.name) +
    " · R" +
    String(d.revision).padStart(2, "0") +
    '</h3></div><div class="row">' +
    pill(d.decisions[0]?.status || "review") +
    (previewing() ? '<span class="pill">Aperçu client</span>' : "") +
    (d.locked ? pill("locked") : "") +
    (isAdmin() && !d.superseded
      ? btn(
          "doc-edit",
          "",
          "settings",
          "icon",
          'title="Paramètres du document" aria-label="Paramètres du document"',
        )
      : "") +
    "</div>"
  );
}

function renderViewer() {
  app.innerHTML =
    '<div class="viewer"><header id="viewerHead" class="viewer-head">' +
    viewerHead() +
    '</header><div class="viewer-layout"><aside class="viewer-side">' +
    viewerSidebar() +
    '</aside><section class="viewer-center"><div class="toolbar"><div class="row">' +
    btn("prev-page", "", "left", "icon", 'aria-label="Page précédente"') +
    '<div class="pager"><input id="pageInput" type="number" min="1" max="' +
    state.doc!.pages +
    '" value="1" aria-label="Numéro de page"><small>/ ' +
    state.doc!.pages +
    "</small></div>" +
    btn("next-page", "", "chevron", "icon", 'aria-label="Page suivante"') +
    '</div><div class="row">' +
    btn("zoom-out", "", "minus", "icon", 'aria-label="Zoom arrière"') +
    '<small id="zoomVal" class="zoom-text">100 %</small>' +
    btn("zoom-in", "", "plus", "icon", 'aria-label="Zoom avant"') +
    btn(
      "fit",
      "",
      "fit",
      "icon",
      'title="Ajuster à la largeur" aria-label="Ajuster à la largeur"',
    ) +
    '</div></div><div id="canvasArea" class="canvas-area"><div class="loading">Chargement du document…</div></div></section><div id="commentDivider" class="comment-divider" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="commentPane" aria-label="Redimensionner la colonne de discussion" title="Glisser pour ajuster la largeur"></div><aside class="comment-pane" id="commentPane"></aside></div></div>';
  $("#pageInput").onchange = (e) =>
    goPage(Number((e.target as HTMLInputElement).value));
  renderComments();
  bindCommentDivider();
}

function maxCommentWidth() {
  return Math.min(
    640,
    Math.floor(window.innerWidth * (window.innerWidth <= 820 ? 0.48 : 0.42)),
  );
}

function updateCommentDivider() {
  const divider = $("#commentDivider");
  if (!divider || window.innerWidth <= 560) return;
  divider.setAttribute("aria-valuemin", "260");
  divider.setAttribute("aria-valuemax", String(maxCommentWidth()));
  divider.setAttribute(
    "aria-valuenow",
    String(Math.round($("#commentPane").getBoundingClientRect().width)),
  );
}

function bindCommentDivider() {
  const divider = $("#commentDivider");
  const pane = $("#commentPane");
  let startX = 0;
  let startWidth = 0;
  const setWidth = (width: number) => {
    commentWidth = Math.max(
      260,
      Math.min(maxCommentWidth(), Math.round(width)),
    );
    applyCommentWidth();
    updateCommentDivider();
  };
  const finish = () => {
    try {
      localStorage.setItem(
        "validahdah-display",
        JSON.stringify({ width: commentWidth }),
      );
    } catch {}
    renderPage().catch((e) => toast((e as Error).message));
  };
  divider.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    divider.focus();
    startX = e.clientX;
    startWidth = pane.getBoundingClientRect().width;
    divider.setPointerCapture(e.pointerId);
    divider.classList.add("dragging");
  };
  divider.onpointermove = (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    setWidth(startWidth + startX - e.clientX);
  };
  divider.onlostpointercapture = () => {
    divider.classList.remove("dragging");
    finish();
  };
  divider.onkeydown = (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    setWidth(
      pane.getBoundingClientRect().width + (e.key === "ArrowLeft" ? 20 : -20),
    );
    finish();
  };
  updateCommentDivider();
}

function revisionHistory() {
  const d = state.doc!;
  modal(
    "Révisions du document",
    '<div class="stack">' +
      (d.revisions || [])
        .map(
          (r) =>
            '<div class="details"><div class="spread"><strong>Révision ' +
            String(r.revision).padStart(2, "0") +
            "</strong>" +
            pill(r.status) +
            "</div><p>" +
            date(r.created_at) +
            " · " +
            count(r.comments, "remarque") +
            "</p>" +
            (r.id === d.id
              ? "<small>PDF affiché</small>"
              : btn(
                  "open-revision",
                  "Ouvrir cette révision",
                  "file",
                  "small",
                  'data-id="' + r.id + '"',
                )) +
            "</div>",
        )
        .join("") +
      "</div>",
  );
}

function canWrite() {
  const d = state.doc!;
  return !previewing() && (isAdmin() || (!d.locked && !d.superseded));
}

function unsent() {
  return !!$("#commentBody")?.value.trim();
}

window.addEventListener("beforeunload", (e) => {
  if (unsent()) {
    e.preventDefault();
    e.returnValue = true;
  }
});

function clearComposer() {
  const body = $("#commentBody");
  if (body) body.value = "";
  state.draft = null;
}

async function renderPage() {
  if (!state.pdf || state.view !== "viewer") return;
  let seq = ++state.renderToken;
  try {
    state.renderTask?.cancel();
  } catch {}
  let area = $("#canvasArea");
  let page = await state.pdf.getPage(state.page);
  if (seq !== state.renderToken || !area.isConnected) return;
  let natural = page.getViewport({ scale: 1 });
  let available = Math.max(180, area.clientWidth - 48);
  let displayScale = Math.min(available / natural.width, 1.8) * state.zoom;
  let viewport = page.getViewport({ scale: displayScale });
  let ratio = Math.min(devicePixelRatio || 1, 2);
  let width = Math.ceil(viewport.width),
    height = Math.ceil(viewport.height);
  let wrap = document.createElement("div");
  wrap.className = "canvas-wrap" + (!canWrite() ? " readonly" : "");
  wrap.style.width = width + "px";
  wrap.style.height = height + "px";
  let canvas = document.createElement("canvas");
  canvas.className = "page-canvas";
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(height * ratio);
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  canvas.setAttribute("aria-label", "Page " + state.page + " du document PDF");
  wrap.append(canvas);
  area.replaceChildren(wrap);
  canvas.onclick = (e) => {
    if (!canWrite()) {
      toast("Ce document n’est plus ouvert à la relecture.");
      return;
    }
    if (state.draft) {
      $("#commentBody").focus();
      return;
    }
    let r = canvas.getBoundingClientRect();
    state.draft = {
      page: state.page,
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
    state.selected = null;
    renderPins();
    renderComments();
    setTimeout(() => $("#commentBody")?.focus(), 20);
  };
  renderPins();
  let task = page.render({
    canvasContext: canvas.getContext("2d")!,
    viewport,
    transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
  });
  state.renderTask = task;
  try {
    await task.promise;
  } catch (e) {
    if (
      (e as Error).name !== "RenderingCancelledException" &&
      seq === state.renderToken
    )
      toast("Erreur d’affichage de la page.");
  }
  if (seq !== state.renderToken) return;
  $("#pageInput").value = String(state.page);
  $("#zoomVal").textContent = Math.round(state.zoom * 100) + " %";
  let prev = $('[data-action="prev-page"]'),
    next = $('[data-action="next-page"]');
  (prev as HTMLButtonElement).disabled = state.page === 1;
  (next as HTMLButtonElement).disabled = state.page === state.doc!.pages;
}

async function goPage(n: number) {
  n = Math.min(state.doc!.pages, Math.max(1, Math.trunc(n) || 1));
  if (n === state.page) {
    $("#pageInput").value = String(n);
    return;
  }
  state.page = n;
  state.selected = null;
  renderComments();
  await renderPage();
}

function renderPins() {
  let wrap = $(".canvas-wrap");
  if (!wrap) return;
  wrap.querySelectorAll(".pin").forEach((el) => el.remove());
  for (let c of state.doc!.comments.filter((c) => c.page === state.page)) {
    let b = document.createElement("button");
    b.className = "pin" + (state.selected === c.id ? " active" : "");
    b.style.left = c.x * 100 + "%";
    b.style.top = c.y * 100 + "%";
    b.textContent = String(c.number);
    b.dataset.action = "select-comment";
    b.dataset.id = String(c.id);
    b.title = "Remarque " + c.number + " — " + c.author;
    b.setAttribute("aria-label", b.title);
    wrap.append(b);
  }
  if (state.draft?.page === state.page && !state.draft.editId) {
    let b = document.createElement("span");
    b.className = "pin draft";
    b.style.left = state.draft.x * 100 + "%";
    b.style.top = state.draft.y * 100 + "%";
    b.textContent = "+";
    wrap.append(b);
  }
}

function renderComments() {
  let pane = $("#commentPane");
  if (!pane) return;
  const d = state.doc!;
  const oldText = $("#commentBody")?.value || "";
  const oldList = $(".comment-list");
  const oldScroll = oldList?.scrollTop || 0;
  const atBottom =
    !oldList || oldList.scrollHeight - oldList.clientHeight - oldScroll < 40;
  const general = d.comments.find((c) => c.role === "client" && c.page === 0);
  const comments = d.comments.filter(
    (c) =>
      c === general ||
      state.filter === "all" ||
      (state.filter === "page" && c.page === state.page),
  );
  const entries = comments.map((c) => ({
    date: c.created_at,
    pinned: c === general,
    html:
      '<div class="comment-card ' +
      (state.selected === c.id ? "active" : "") +
      '" data-action="select-comment" data-id="' +
      c.id +
      '" tabindex="0" role="button"><div class="row"><span class="comment-num">' +
      c.number +
      '</span><div style="flex:1;min-width:0"><div class="comment-author">' +
      es(c.author) +
      (c.role === "admin" ? " · Studio" : "") +
      '</div><div class="comment-meta">' +
      (c.page ? "Page " + c.page : "Commentaire général") +
      " · " +
      (c.edited_at ? "Modifiée le " + date(c.edited_at) : date(c.created_at)) +
      "</div></div>" +
      "</div><p>" +
      es(c.body) +
      '</p><div class="row">' +
      (c.mine && canWrite() && !state.draft
        ? btn(
            "edit-comment",
            "",
            "edit",
            "icon small",
            'data-id="' +
              c.id +
              '"' +
              ' title="Modifier" aria-label="Modifier"',
          ) +
          btn(
            "delete-comment",
            "",
            "trash",
            "icon small danger",
            'data-id="' +
              c.id +
              '"' +
              ' title="Supprimer" aria-label="Supprimer"',
          )
        : "") +
      "</div></div>",
  }));
  if (state.filter === "all") {
    for (const decision of d.decisions
      .filter((decision) => decision.status === "acknowledged")
      .slice(0, 1)) {
      entries.push({
        date: decision.created_at,
        pinned: false,
        html:
          '<div class="conversation-decision"><div class="spread"><strong>' +
          es(decision.author) +
          (decision.role === "admin" ? " · Studio" : " · Client") +
          "</strong>" +
          pill(decision.status) +
          "</div><small>" +
          date(decision.created_at) +
          "</small>" +
          (decision.note ? "<p>" + es(decision.note) + "</p>" : "") +
          "</div>",
      });
    }
  }
  entries.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const pinned = entries.filter((e) => e.pinned);
  const discussion = entries.filter((e) => !e.pinned);
  pane.innerHTML =
    '<div class="comment-head"><div class="spread"><h2>Discussion <span class="muted" style="font-size:13px;font-weight:400">' +
    d.comments.length +
    "</span></h2>" +
    btn(
      "refresh-doc",
      "",
      "refresh",
      "icon",
      'title="Actualiser la discussion" aria-label="Actualiser"',
    ) +
    '</div><div class="filters">' +
    [
      ["all", "Toutes"],
      ["page", "Cette page"],
    ]
      .map(
        ([key, label]) =>
          '<button class="filter ' +
          (state.filter === key ? "active" : "") +
          '" data-action="filter" data-filter="' +
          key +
          '">' +
          label +
          "</button>",
      )
      .join("") +
    "</div></div>" +
    (pinned.length
      ? '<div class="general-comment">' +
        pinned.map((e) => e.html).join("") +
        "</div>"
      : "") +
    '<div class="comment-list">' +
    (discussion.length
      ? discussion.map((e) => e.html).join("")
      : '<div class="comment-empty">' +
        icon("message") +
        "<strong>Aucun échange dans cette discussion</strong><span>" +
        (canWrite()
          ? general && !isAdmin()
            ? "Cliquez sur le PDF pour ajouter un repère ou modifiez votre commentaire général."
            : "Écrivez un commentaire ou cliquez sur un point du PDF pour ajouter un repère."
          : d.locked || d.superseded
            ? "La relecture est verrouillée."
            : "Votre retour a été envoyé au studio.") +
        "</span></div>") +
    "</div>" +
    (canWrite() && (isAdmin() || !general || state.draft)
      ? '<div class="compose"><div class="spread"><strong>' +
        (state.draft?.editId
          ? "Modifier la remarque"
          : state.draft?.page
            ? "Remarque · page " + state.draft.page
            : "Commentaire général") +
        "</strong>" +
        (state.draft
          ? btn(
              "cancel-draft",
              "",
              "close",
              "icon",
              'aria-label="Annuler la remarque"',
            )
          : "") +
        '</div><textarea id="commentBody" maxlength="6000" placeholder="Écrivez votre commentaire…" aria-label="Votre commentaire">' +
        es(oldText) +
        '</textarea><div class="spread">' +
        (isAdmin() && !d.superseded
          ? btn(
              d.locked ? "lock-doc" : "studio-review",
              d.locked ? "Déverrouiller" : "Valider et verrouiller",
              d.locked ? "unlock" : "lock",
              "small",
            )
          : "<small>" +
            (state.draft?.page
              ? "Repère sur le PDF"
              : isAdmin()
                ? "Discussion avec le client"
                : "Discussion avec le studio") +
            "</small>") +
        btn(
          "send-comment",
          "",
          state.draft?.editId ? "check" : "send",
          "primary icon small",
          state.draft?.editId
            ? 'aria-label="Enregistrer" title="Enregistrer"'
            : 'aria-label="Envoyer" title="Envoyer"',
        ) +
        "</div></div>"
      : "") +
    decisionPanel(d);
  $(".comment-list").scrollTop = atBottom
    ? $(".comment-list").scrollHeight
    : oldScroll;
}

async function selectComment(id: number) {
  let c = state.doc!.comments.find((c) => c.id === id);
  if (!c) return;
  state.selected = id;
  if (c.page && c.page !== state.page) {
    state.page = c.page;
    await renderPage();
  }
  renderPins();
  renderComments();
  document
    .querySelector('.comment-card[data-id="' + id + '"]')
    ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

async function reloadDoc(force = false) {
  let id = state.doc?.id;
  if (!id) return;
  let updated = await api<Doc>("/documents/" + id);
  if (state.doc?.id !== id || state.view !== "viewer") return;
  if (BigInt(updated.version) < BigInt(state.doc.version)) return;
  if (
    !force &&
    (unsent() || state.draft || dialog.open || $("#commentBody:disabled"))
  )
    return;
  state.doc = updated;
  const projectDoc = state.project?.phases
    .flatMap((f) => f.documents)
    .find((d) => d.id === id);
  if (projectDoc) {
    projectDoc.status = updated.decisions[0]?.status || "review";
    projectDoc.locked = updated.locked;
    projectDoc.comments = updated.comments.length;
  }
  if (!canWrite()) state.draft = null;
  $("#viewerHead").innerHTML = viewerHead();
  $(".viewer-side").innerHTML = viewerSidebar();
  $(".canvas-wrap")?.classList.toggle("readonly", !canWrite());
  renderPins();
  renderComments();
}

function decisionPanel(d: Doc) {
  const last = d.decisions[0];
  let html =
    '<div class="decision-box"><div class="spread"><strong>Relecture</strong>' +
    pill(last?.status || "review") +
    "</div>";
  if (!isAdmin()) {
    html += previewing()
      ? '<div class="info">Aperçu client en lecture seule.</div>'
      : d.locked || d.superseded
        ? '<div class="info">Relecture clôturée par le studio. Les échanges restent consultables.</div>'
        : d.decisions.some((decision) => decision.status === "submitted")
          ? '<div class="info">Votre retour a été envoyé. Vous pouvez encore modifier vos commentaires.</div>'
          : '<div class="row">' +
            btn("finish-review", "Valider la relecture", "check", "primary") +
            "</div>";
  }
  if (!state.draft && !unsent())
    html +=
      '<div class="row"><a class="btn small" href="' +
      previewURL("/api/documents/" + d.id + "/annotated") +
      '" download>' +
      icon("download") +
      " PDF annoté</a></div>";
  if (isAdmin())
    html +=
      '<div class="row">' +
      btn(
        "revision-history",
        "Révisions (" + (d.revisions?.length || 1) + ")",
        "clock",
        "small",
      ) +
      (!d.superseded &&
      !d.archived &&
      !state.project!.archived &&
      !state.project!.phases.find((f) => f.id === d.phase_id)?.archived
        ? btn("new-revision", "Nouvelle révision", "upload", "small") +
          (state.project!.access_enabled
            ? btn(
                "notify-client",
                "E-mail",
                "mail",
                "small",
                'data-id="' + d.id + '"',
              )
            : "")
        : "") +
      "</div>";
  return html + "</div>";
}

function decisionModal() {
  const d = state.doc!;
  if (
    !canWrite() ||
    d.decisions.some((decision) => decision.status === "submitted")
  )
    return;
  if (unsent() || state.draft) {
    toast("Envoyez ou annulez le commentaire en cours.");
    return;
  }
  modal(
    "Envoyer votre retour",
    form(
      "<p>Confirmer l’envoi de vos commentaires au studio ? Vous pourrez encore les modifier tant que le studio n’a pas verrouillé le document.</p>",
      "Confirmer l’envoi",
    ),
    async () => {
      await api("/documents/" + d.id + "/decisions", "POST", {
        status: "submitted",
        version: d.version,
      });
      dialog.close();
      await reloadDoc(true);
      toast("Retour envoyé au studio.");
    },
  );
}

function studioReviewModal() {
  if (unsent() || state.draft) {
    toast("Envoyez ou annulez le commentaire en cours.");
    return;
  }
  const d = state.doc!;
  modal(
    "Valider et verrouiller",
    form(
      "<p><strong>" +
        es(d.name) +
        "</strong></p>" +
        textarea("note", "Réponse globale au client (facultative)") +
        '<div class="info">Le retour du studio apparaîtra dans la discussion. Le client pourra consulter le PDF et les échanges en lecture seule jusqu’à la prochaine révision.</div>',
      "Envoyer et verrouiller",
    ),
    async (data) => {
      await api("/documents/" + d.id + "/decisions", "POST", {
        status: "acknowledged",
        note: data.get("note"),
        version: d.version,
      });
      dialog.close();
      await reloadDoc(true);
      toast("Retour du studio enregistré. Relecture verrouillée.");
      void refreshReviewAlerts();
    },
  );
}

function documentEdit() {
  let d = state.doc!;
  modal(
    "Paramètres du document",
    form(
      field("name", "Titre du document", d.name, 'required maxlength="180"') +
        '<label>Phase<select name="phase_id">' +
        state
          .project!.phases.filter((f) => !f.archived)
          .map(
            (f) =>
              '<option value="' +
              f.id +
              '" ' +
              (f.id === d.phase_id ? "selected" : "") +
              ">" +
              es(f.position + " · " + f.name) +
              "</option>",
          )
          .join("") +
        '</select></label><label class="check"><input type="checkbox" name="archived" ' +
        (d.archived ? "checked" : "") +
        '> Archiver (masquer aux clients)</label><div class="info">L’archivage conserve les PDF et toutes les remarques.</div>' +
        btn(
          "delete-document",
          "Supprimer le document et ses révisions",
          "trash",
          "danger",
        ),
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      v.archived = f.has("archived");
      v.phase_id = Number(v.phase_id);
      await api("/documents/" + d.id, "PATCH", v);
      dialog.close();
      await openProject(d.project_id);
      toast("Document mis à jour.");
    },
  );
}

export {
  canWrite,
  clearComposer,
  closePDF,
  decisionModal,
  documentEdit,
  goPage,
  openDoc,
  reloadDoc,
  renderComments,
  renderPage,
  renderPins,
  revisionHistory,
  selectComment,
  studioReviewModal,
  unsent,
  updateCommentDivider,
};
