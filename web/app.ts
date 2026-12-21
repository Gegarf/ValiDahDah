import type {
  Auth,
  Project,
  ProjectSummary,
  ReviewAlert,
  Phase,
  Doc,
  Audit,
  Notification,
  Settings,
  Created,
  State,
  PdfJs,
} from "./types";
const pdfModuleUrl = "/assets/vendor/pdfjs/pdf.min.mjs";
const pdfjs: PdfJs = await import(/* @vite-ignore */ pdfModuleUrl);
pdfjs.GlobalWorkerOptions.workerSrc = "/assets/vendor/pdfjs/pdf.worker.min.mjs";
// Les polices de la marque se chargent sans bloquer l'accès aux documents.
for (const kit of ["urf5cpw", "ded6udt"]) {
  const fonts = document.createElement("link");
  fonts.rel = "stylesheet";
  fonts.href = "https://use.typekit.net/" + kit + ".css";
  document.head.append(fonts);
}
function $(s: "#dialog"): HTMLDialogElement;
function $(s: "#loginForm"): HTMLFormElement;
function $(
  s: "#projectSearch" | "#pageInput" | "#commentBody",
): HTMLInputElement;
function $(s: string): HTMLElement;
function $(s: string): HTMLElement {
  return document.querySelector<HTMLElement>(s)!;
}
const app = $("#app"),
  dialog = $("#dialog");
const defaultPortalName = "ValiDahDah";
let portalName =
  document.querySelector<HTMLMetaElement>('meta[name="portal-name"]')
    ?.content || defaultPortalName;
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
const state: State = {
  auth: null,
  projects: [],
  project: null,
  doc: null,
  pdf: null,
  page: 1,
  zoom: 1,
  filter: "all",
  selected: null,
  draft: null,
  view: "dashboard",
  renderToken: 0,
  renderTask: null,
};
let reviewAlerts: ReviewAlert[] = [];
let reviewPoll = false;
const es = (s: unknown) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      (
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }) as Record<string, string>
      )[c],
  );
const paths = {
  folder:
    '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  logout:
    '<path d="M10 17l5-5-5-5m5 5H3m10-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  file: '<path d="M6 3h8l4 4v14H6zM14 3v5h5M9 13h6m-6 4h6"/>',
  message:
    '<path d="M21 11a8 8 0 0 1-8 8H5l-3 3v-8a8 8 0 0 1 8-11h3a8 8 0 0 1 8 8Z"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  back: '<path d="m12 19-7-7 7-7M5 12h15"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  link: '<path d="m10 13 4-4M7 16l-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m4 10a4 4 0 0 0 6 0l5-5a4 4 0 0 0-6-6l-2 2" transform="translate(2 0) scale(.85)"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  edit: '<path d="M4 20h4l12-12-4-4L4 16zM13 7l4 4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock:
    '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  download: '<path d="M12 4v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  archive:
    '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8M9 12h6"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  refresh:
    '<path d="M20 6v6h-6M4 18v-6h6M4 12A8 8 0 0 1 18 6l2 6M20 12A8 8 0 0 1 6 18l-2-6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  external: '<path d="M13 5h6v6M19 5l-9 9M9 5H5v14h14v-4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};
function icon(n: string) {
  return (
    '<span class="icon" aria-hidden="true"><svg viewBox="0 0 24 24">' +
    ((paths as Record<string, string>)[n] || "") +
    "</svg></span>"
  );
}
function btn(action: string, label: string, ic = "", cls = "", extra = "") {
  return (
    '<button type="button" class="btn ' +
    cls +
    '" data-action="' +
    action +
    '" ' +
    extra +
    ">" +
    (ic ? icon(ic) : "") +
    (label ? "<span>" + es(label) + "</span>" : "") +
    "</button>"
  );
}
function brand(home = false) {
  const name =
    portalName === defaultPortalName
      ? "Vali<span>DahDah</span>"
      : es(portalName);
  return (
    (home
      ? '<a class="brand" href="' +
        (isAdmin() ? "/" : "/projet") +
        '" data-action="' +
        (isAdmin() ? "dashboard" : "client-home") +
        '" title="Retour à l’accueil" aria-label="Retour à l’accueil">'
      : '<div class="brand">') +
    '<img src="/assets/dahdahstudio_logo.png" class="studio-logo" alt="DahDah studio"><span class="brand-name">' +
    name +
    '<span class="brand-sub">Espace de validation</span></span>' +
    (home ? "</a>" : "</div>")
  );
}
function date(s: string | undefined) {
  return s
    ? new Date(s).toLocaleString("fr-FR", {
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
}
function dateOnly(s: string) {
  return new Date(s).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
function count(n: number, s: string, p = s + "s") {
  return n + " " + (n === 1 ? s : p);
}
function initials(s: string) {
  return String(s || "D")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
}
function pill(status: string) {
  let labels: Record<string, string> = {
    review: "À réviser",
    submitted: "Retour envoyé",
    acknowledged: "Retour du studio",
    locked: "Verrouillé",
    archived: "Archivé",
    sent: "Envoyé",
    pending: "En attente",
    failed: "Échec",
  };
  return (
    '<span class="pill ' +
    es(status) +
    '"><i class="dot"></i>' +
    es(labels[status] || status) +
    "</span>"
  );
}
let timer: ReturnType<typeof setTimeout>;
function toast(text: string) {
  let el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("show"), 4000);
}
async function refreshReviewAlerts() {
  const notice = $("#reviewAlerts");
  if (!isAdmin()) {
    reviewAlerts = [];
    notice.hidden = true;
    notice.innerHTML = "";
    return;
  }
  if (reviewPoll) return;
  reviewPoll = true;
  const session = state.auth;
  try {
    const next = await api<ReviewAlert[]>("/reviews/pending");
    if (state.auth !== session || !isAdmin()) return;
    const changed =
      next.map((r) => r.decision_id).join() !==
      reviewAlerts.map((r) => r.decision_id).join();
    reviewAlerts = next;
    notice.hidden = next.length === 0;
    if (changed)
      notice.innerHTML = next.length
        ? btn(
            "review-alerts",
            count(next.length, "retour client", "retours clients"),
            "bell",
            "review-alert-button",
          )
        : "";
    if (changed && state.view === "dashboard" && $("#projectsList"))
      renderProjects($("#projectSearch").value);
  } catch {
  } finally {
    reviewPoll = false;
  }
}
function reviewAlertsModal() {
  modal(
    "Retours clients",
    '<div class="stack">' +
      reviewAlerts
        .map(
          (r) =>
            '<div class="details"><strong>' +
            es(r.project_name) +
            "</strong><p>" +
            es(r.document_name) +
            " · R" +
            String(r.revision).padStart(2, "0") +
            "</p><small>" +
            es(r.client_name) +
            " · " +
            date(r.submitted_at) +
            '</small><div class="row">' +
            btn(
              "open-alert-doc",
              "Ouvrir la relecture",
              "file",
              "small",
              'data-id="' + r.document_id + '"',
            ) +
            "</div></div>",
        )
        .join("") +
      "</div>",
  );
}
async function api<T = { ok: boolean }>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  let opts: RequestInit & { headers: Record<string, string> } = {
    method,
    credentials: "same-origin",
    headers: {},
  };
  if (state.auth?.csrf) opts.headers["X-CSRF-Token"] = state.auth!.csrf;
  if (data instanceof FormData) {
    opts.body = data;
  } else if (data !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(data);
  }
  let res = await fetch("/api" + url, opts);
  let value;
  try {
    value = await res.json();
  } catch {
    value = { error: "Réponse inattendue du serveur (" + res.status + ")." };
  }
  if (!res.ok)
    throw Object.assign(new Error(value.error || "Une erreur est survenue."), {
      status: res.status,
    });
  return value;
}
function isAdmin() {
  return state.auth?.role === "admin";
}
function clientPage() {
  return location.pathname === "/projet";
}
function copy(txt: string) {
  if (navigator.clipboard && window.isSecureContext)
    return navigator.clipboard
      .writeText(txt)
      .then(() => toast("Copié dans le presse-papiers."));
  let input = document.createElement("textarea");
  input.value = txt;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  let ok = document.execCommand("copy");
  input.remove();
  if (ok) toast("Copié dans le presse-papiers.");
  else window.prompt("Copiez ce texte :", txt);
}
function loginPage(initial = false) {
  void refreshReviewAlerts();
  state.view = "login";
  if (clientPage()) {
    app.innerHTML =
      '<div class="login"><div class="login-left">' +
      brand() +
      '<section class="login-form"><div class="eyebrow">Votre espace projet</div><h1>Accès au projet</h1><p>Votre lien a été révoqué ou votre session est terminée. Ouvrez votre lien privé reçu par e-mail ou demandez-en un nouveau au studio.</p></section></div></div>';
    return;
  }
  app.innerHTML =
    '<div class="login"><div class="login-left">' +
    brand() +
    '<section class="login-form"><div class="eyebrow">' +
    "Espace administration" +
    "</div><h1>" +
    (initial ? "Configurer le portail." : "Bienvenue au studio.") +
    "</h1><p>" +
    (initial
      ? "Choisissez votre mot de passe administrateur (12 caractères minimum)."
      : "Connectez-vous pour partager vos documents et recueillir les validations de vos clients.") +
    '</p><form class="form" id="loginForm">' +
    (initial
      ? '<label>Mot de passe<input name="password" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><label>Confirmer le mot de passe<input name="confirm_password" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label>'
      : '<label>Mot de passe<input name="password" type="password" autocomplete="current-password" required placeholder="Saisissez le mot de passe"></label>') +
    '<div class="error"></div><button class="btn primary" type="submit">' +
    (initial ? "Initialiser le portail " : "Accéder ") +
    icon("chevron") +
    '</button></form></section><small>© DahDah Studio · Accès réservé</small></div><aside class="login-art"><div class="geometry"></div><div class="art-block"><div class="eyebrow" style="color:#a1732c;margin-bottom:16px">Relecture de projet</div><h2>Chaque détail compte.</h2><p>Un espace dédié aux échanges autour de vos documents, de l’esquisse à la réception.</p></div></aside></div>';
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    let form = e.target as HTMLFormElement,
      b = form.querySelector("button")!;
    b.disabled = true;
    try {
      const data = Object.fromEntries(new FormData(form));
      if (initial && data.password !== data.confirm_password)
        throw Error("Les mots de passe ne correspondent pas.");
      state.auth = await api<Auth>(initial ? "/setup" : "/login", "POST", data);
      await start();
    } catch (e) {
      if ((e as { status?: number }).status === 409) {
        await start();
        toast((e as Error).message);
        return;
      }
      form.querySelector(".error")!.textContent = (e as Error).message;
      b.disabled = false;
    }
  };
}
function shell(content: string, crumb = "", view = "dashboard") {
  state.view = view;
  app.innerHTML =
    '<div class="shell"><aside class="sidebar">' +
    brand(true) +
    '<nav><div class="side-label">ESPACE DE TRAVAIL</div>' +
    (isAdmin()
      ? ["dashboard", "settings"]
          .map(
            (v, i) =>
              '<button class="nav-btn ' +
              (view === v ? "active" : "") +
              '" data-action="' +
              v +
              '">' +
              icon(["grid", "settings"][i]) +
              "<span>" +
              ["Projets", "Paramètres"][i] +
              "</span></button>",
          )
          .join("")
      : '<button class="nav-btn active" data-action="client-home">' +
        icon("folder") +
        "<span>Mon projet</span></button>") +
    '</nav><div class="side-footer"><span class="avatar">' +
    es(initials(state.auth!.name)) +
    '</span><div class="side-user"><div class="name">' +
    es(state.auth!.name) +
    "</div><small>" +
    (isAdmin() ? "Administration" : "Accès client") +
    "</small></div>" +
    btn(
      "logout",
      "",
      "logout",
      "icon",
      'title="Se déconnecter" aria-label="Se déconnecter"',
    ) +
    '</div></aside><div class="content"><header class="topbar"><div class="crumb">' +
    crumb +
    '</div><span class="pill">' +
    (isAdmin() ? "Administration" : "Espace client") +
    '</span></header><div class="mainpad">' +
    content +
    "</div></div></div>";
}
function empty(title: string, body: string, button = "", ic = "folder") {
  return (
    '<div class="empty"><div class="empty-icon">' +
    icon(ic) +
    "</div><h3>" +
    es(title) +
    "</h3><p>" +
    es(body) +
    "</p>" +
    button +
    "</div>"
  );
}
async function dashboard() {
  closePDF();
  state.projects = await api<ProjectSummary[]>("/projects");
  let active = state.projects.filter((p) => !p.archived);
  let content =
    '<div class="page-head"><div><h1>Vos projets</h1><p>Organisez les échanges et les validations de chaque projet.</p></div>' +
    btn("new-project", "Nouveau projet", "plus", "primary") +
    '</div><div class="metrics">' +
    (
      [
        ["Projets actifs", active.length, "folder"],
        [
          "Documents partagés",
          active.reduce((a, p) => a + p.documents, 0),
          "file",
        ],
        ["Remarques", active.reduce((a, p) => a + p.comments, 0), "message"],
      ] as [string, number, string][]
    )
      .map(
        ([label, n, ic]) =>
          '<div class="metric"><div class="row">' +
          icon(ic) +
          "<small>" +
          label +
          '</small></div><div class="num">' +
          n +
          "</div></div>",
      )
      .join("") +
    '</div><div class="section-head"><h2>Tous les projets</h2><div class="search">' +
    icon("search") +
    '<input id="projectSearch" placeholder="Rechercher un projet" aria-label="Rechercher"></div></div><div id="projectsList"></div>';
  shell(content, "<strong>Projets</strong>", "dashboard");
  renderProjects();
  $("#projectSearch").oninput = (e) =>
    renderProjects((e.target as HTMLInputElement).value);
}
function renderProjects(q = "") {
  let projects = state.projects.filter((p) =>
    (p.name + " " + p.client).toLowerCase().includes(q.toLowerCase()),
  );
  $("#projectsList").innerHTML = projects.length
    ? '<div class="cards">' +
      projects
        .map(
          (p) =>
            '<button class="proj" data-action="open-project" data-id="' +
            p.id +
            '"><div class="proj-visual"><span class="initials">' +
            es(initials(p.name)) +
            '</span><div class="geometry"></div></div><div class="proj-body"><div class="spread"><h3>' +
            es(p.name) +
            "</h3>" +
            (p.archived ? pill("archived") : "") +
            (reviewAlerts.some((r) => r.project_id === p.id)
              ? '<span class="review-project-badge">' +
                icon("bell") +
                count(
                  reviewAlerts.filter((r) => r.project_id === p.id).length,
                  "retour client",
                  "retours clients",
                ) +
                "</span>"
              : "") +
            '</div><p class="muted">' +
            es(p.client) +
            '</p><div class="proj-stats"><span>' +
            count(p.phases, "phase") +
            "</span><span>" +
            count(p.documents, "PDF", "PDF") +
            "</span><span>" +
            count(p.comments, "remarque") +
            "</span></div></div></button>",
        )
        .join("") +
      "</div>"
    : empty(
        q ? "Aucun résultat" : "Votre premier projet",
        q
          ? "Essayez une autre recherche."
          : "Créez un projet pour préparer ses phases et partager vos premiers PDF.",
        q ? "" : btn("new-project", "Créer un projet", "plus", "primary"),
      );
}
async function openProject(id: number) {
  closePDF();
  state.project = await api<Project>("/projects/" + id);
  if (!isAdmin() && clientPage()) history.replaceState(null, "", "/projet");
  renderProject();
}
function renderProject() {
  const p = state.project!,
    admin = isAdmin(),
    phases = p.phases.filter((f) => !f.archived);
  const docs = phases.reduce(
    (total, f) => total + f.documents.filter((d) => !d.archived).length,
    0,
  );
  let content =
    '<div class="page-head"><div><div class="eyebrow">' +
    (p.archived ? "Projet archivé" : "Projet") +
    "</div><h1>" +
    es(p.name) +
    "</h1><p>" +
    es(p.client) +
    " · " +
    count(docs, "document") +
    "</p>" +
    (p.description ? "<p>" + es(p.description) + "</p>" : "") +
    (admin
      ? "<p>" +
        (p.access_enabled && !p.archived
          ? "Accès client actif"
          : "Accès client coupé") +
        "</p>"
      : "") +
    '</div><div class="row">' +
    (admin
      ? (!p.archived && p.access_enabled
          ? btn("share", "Partager", "link") +
            btn(
              "revoke-access",
              "Couper l’accès",
              "lock",
              "",
              'title="Invalider tous les liens et sessions du client"',
            )
          : "") +
        (!p.archived
          ? btn(
              "regenerate-link",
              "Régénérer le lien",
              "refresh",
              "",
              'title="Invalider les anciens liens et créer un nouveau lien"',
            )
          : "") +
        btn("project-edit", "Paramètres", "settings")
      : "") +
    '</div></div><div class="section-head"><h2>' +
    (admin ? "Phases du projet" : "Documents partagés") +
    '</h2><div class="row">' +
    (admin
      ? btn("history", "Historique", "clock") +
        btn("project-mail", "Envois d’e-mails", "mail") +
        '<a class="btn" href="/api/projects/' +
        p.id +
        '/export" download>' +
        icon("download") +
        " Exporter le projet</a>" +
        btn("new-phase", "Ajouter une phase", "plus", "primary")
      : "") +
    '</div></div><div class="phase-grid">' +
    (phases.length
      ? phases.map(phaseHTML).join("")
      : empty(
          admin ? "Aucune phase pour le moment" : "Aucun document partagé",
          admin
            ? "Ajoutez une phase pour organiser vos documents."
            : "Les nouveaux documents à relire apparaîtront ici.",
          admin ? btn("new-phase", "Ajouter une phase", "plus", "primary") : "",
          "folder",
        )) +
    "</div>";
  shell(
    content,
    (admin
      ? '<button data-action="dashboard">Projets</button>' + icon("chevron")
      : "") +
      "<strong>" +
      es(p.name) +
      "</strong>",
    "project",
  );
}
function phaseHTML(f: Phase) {
  return (
    '<section class="phase"><div class="phase-head"><div class="phase-num">' +
    String(f.position).padStart(2, "0") +
    '</div><div class="phase-title"><h3>' +
    es(f.name) +
    " " +
    "</h3><small>" +
    count(f.documents.filter((d) => !d.archived).length, "document") +
    "</small></div>" +
    (isAdmin()
      ? (!f.archived && !state.project!.archived
          ? btn(
              "upload",
              "Ajouter un PDF",
              "upload",
              "small",
              'data-id="' + f.id + '"',
            )
          : "") +
        btn(
          "phase-edit",
          "",
          "edit",
          "icon",
          'data-id="' +
            f.id +
            '" title="Paramètres de phase" aria-label="Modifier la phase"',
        )
      : "") +
    "</div>" +
    (f.documents.length
      ? '<div class="doc-list">' +
        f.documents
          .filter((d) => !d.superseded)
          .map(
            (d) =>
              '<div class="doc-row" role="button" tabindex="0" data-action="open-doc" data-id="' +
              d.id +
              '"><div class="doc-icon">' +
              icon("file") +
              '</div><div class="doc-info"><strong>' +
              es(d.name) +
              " · R" +
              String(d.revision).padStart(2, "0") +
              "</strong><small>" +
              count(d.pages, "page") +
              " · " +
              dateOnly(d.created_at) +
              " · " +
              count(d.comments, "remarque") +
              "</small></div>" +
              pill(d.archived && !d.superseded ? "archived" : d.status) +
              (d.locked ? pill("locked") : "") +
              (isAdmin() &&
              !d.archived &&
              !f.archived &&
              !state.project!.archived &&
              state.project!.access_enabled
                ? btn(
                    "notify-client",
                    "E-mail",
                    "mail",
                    "small",
                    'data-id="' + d.id + '"',
                  )
                : "") +
              icon("chevron") +
              "</div>",
          )
          .join("") +
        "</div>"
      : '<div style="padding:0 18px 14px;color:var(--muted);font-size:12px">Aucun document partagé.</div>') +
    "</section>"
  );
}
function modal(
  title: string,
  body: string,
  handler?: (data: FormData, form: HTMLFormElement) => Promise<void>,
) {
  if (dialog.open) dialog.close();
  dialog.innerHTML =
    '<div class="dialog-head"><h2>' +
    es(title) +
    "</h2>" +
    btn("close-dialog", "", "close", "icon", 'aria-label="Fermer"') +
    '</div><div class="dialog-body">' +
    body +
    "</div>";
  dialog.showModal();
  let f = dialog.querySelector("form");
  if (f && handler)
    f.onsubmit = async (e) => {
      e.preventDefault();
      let submit = f.querySelector<HTMLButtonElement>("[type=submit]");
      if (submit) submit.disabled = true;
      try {
        await handler(new FormData(f), f);
      } catch (e) {
        if ((e as { status?: number }).status === 401) {
          dialog.close();
          closePDF();
          state.auth = null;
          loginPage();
          toast("Votre session a expiré. Reconnectez-vous.");
          return;
        }
        let error = f.querySelector(".error");
        if (error) error.textContent = (e as Error).message;
        else toast((e as Error).message);
        if (submit) submit.disabled = false;
      }
    };
}
function form(fields: string, label = "Enregistrer") {
  return (
    '<form class="form">' +
    fields +
    '<div class="error"></div><div class="dialog-foot">' +
    btn("close-dialog", "Annuler") +
    '<button class="btn primary" type="submit">' +
    es(label) +
    "</button></div></form>"
  );
}
function field(name: string, label: string, value: unknown = "", attrs = "") {
  return (
    "<label>" +
    es(label) +
    '<input name="' +
    name +
    '" value="' +
    es(value) +
    '" ' +
    attrs +
    "></label>"
  );
}
function textarea(name: string, label: string, value: unknown = "") {
  return (
    "<label>" +
    es(label) +
    '<textarea name="' +
    name +
    '" maxlength="4000">' +
    es(value) +
    "</textarea></label>"
  );
}
async function newProject() {
  const templates = await api<string[]>("/phase-templates");
  modal(
    "Créer un projet",
    form(
      field(
        "name",
        "Nom du projet",
        "",
        'required maxlength="160" placeholder="Ex. Appartement Wilson"',
      ) +
        field("client", "Nom du client", "", 'required maxlength="160"') +
        field("email", "E-mail du client", "", 'required type="email"') +
        '<fieldset class="phase-choices"><legend>Phases du projet</legend>' +
        templates
          .map(
            (name) =>
              '<label class="check"><input type="checkbox" name="phases" value="' +
              es(name) +
              '" checked>' +
              es(name) +
              "</label>",
          )
          .join("") +
        "</fieldset><details><summary>Description (facultative)</summary>" +
        textarea("description", "Description") +
        "</details>",
      "Créer le projet",
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      v.phases = f.getAll("phases");
      let r = await api<{ id: number; link: string }>("/projects", "POST", v);
      dialog.close();
      await openProject(r.id);
      shareProject(r);
    },
  );
}
function shareProject(access: { link: string }) {
  modal(
    "Partager le projet",
    '<div class="stack"><p>Ce lien privé reste valable jusqu’à ce que vous coupiez ou régénériez l’accès.</p><div class="eyebrow">Lien client</div><div class="linkbox" id="shareUrl">' +
      es(access.link) +
      "</div>" +
      btn("copy-link", "Copier le lien", "copy", "primary") +
      "</div>",
  );
}
function projectEdit() {
  let p = state.project!;
  modal(
    "Paramètres du projet",
    form(
      field("name", "Nom du projet", p.name, "required") +
        field("client", "Nom du client", p.client, "required") +
        field("email", "E-mail du client", p.email, 'required type="email"') +
        textarea("description", "Description", p.description) +
        '<label class="check"><input type="checkbox" name="archived" ' +
        (p.archived ? "checked" : "") +
        "> Archiver le projet (accès client désactivé)</label>" +
        btn("delete-project", "Supprimer le projet", "trash", "danger"),
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      v.archived = f.has("archived");
      await api("/projects/" + p.id, "PATCH", v);
      dialog.close();
      await openProject(p.id);
      toast("Projet mis à jour.");
    },
  );
}
async function manageClientAccess(
  regenerate: boolean,
  button: HTMLElement & { disabled?: boolean },
) {
  const p = state.project!;
  if (
    !confirm(
      regenerate
        ? "Régénérer le lien ? Tous les anciens liens et les sessions du client seront immédiatement invalidés."
        : "Couper l’accès au projet ? Tous les liens et les sessions du client seront immédiatement invalidés. Pour rétablir son accès, vous devrez régénérer un lien.",
    )
  )
    return;
  button.disabled = true;
  try {
    const result = await api<{ link: string }>(
      "/projects/" +
        p.id +
        (regenerate ? "/regenerate-link" : "/revoke-access"),
      "POST",
      {},
    );
    await openProject(p.id);
    if (regenerate) shareProject(result);
    else toast("Accès client coupé.");
  } finally {
    button.disabled = false;
  }
}
async function phaseModal(id?: number) {
  const p = state.project!;
  const templates = await api<string[]>("/phase-templates");
  const phase = p.phases.find((f) => f.id === id);
  if (phase) {
    modal(
      "Modifier la phase",
      form(
        field(
          "name",
          "Nom de la phase",
          phase.name,
          'required maxlength="160"',
        ) +
          field(
            "position",
            "Numéro de tri",
            phase.position,
            'required type="number" min="1" max="9999"',
          ) +
          btn(
            "delete-phase",
            "Supprimer la phase",
            "trash",
            "danger",
            'data-id="' + phase.id + '"',
          ),
      ),
      async (data) => {
        await api("/phases/" + phase.id, "PATCH", {
          name: data.get("name"),
          position: Number(data.get("position")),
        });
        dialog.close();
        await openProject(p.id);
        toast("Phase enregistrée.");
      },
    );
    return;
  }
  const available = [
    ...new Set([
      ...templates,
      ...p.phases.filter((f) => f.archived).map((f) => f.name),
    ]),
  ].filter((name) => !p.phases.some((f) => f.name === name && !f.archived));
  modal(
    "Ajouter une phase",
    form(
      '<label>Phase<select name="template">' +
        available
          .map(
            (name) =>
              '<option value="' +
              es(name) +
              '">' +
              es(name) +
              (p.phases.some((f) => f.name === name && f.archived)
                ? " (rétablir)"
                : "") +
              "</option>",
          )
          .join("") +
        '<option value="">Autre phase</option></select></label>' +
        '<div id="customPhase" hidden>' +
        field("custom_name", "Nom de la phase", "", 'maxlength="160"') +
        "</div>",
      "Ajouter",
    ),
    async (data) => {
      await api("/projects/" + p.id + "/phases", "POST", {
        name: data.get("template") || data.get("custom_name"),
      });
      dialog.close();
      await openProject(p.id);
      toast("Phase enregistrée.");
    },
  );
  const select = dialog.querySelector<HTMLSelectElement>(
    'select[name="template"]',
  )!;
  const custom = dialog.querySelector<HTMLInputElement>(
    'input[name="custom_name"]',
  )!;
  const update = () => {
    const other = select.value === "";
    $("#customPhase").hidden = !other;
    custom.required = other;
    custom.disabled = !other;
  };
  select.onchange = update;
  update();
}
function uploadModal(id: number, revision = false) {
  let f = state.project!.phases.find((f) => f.id === id);
  modal(
    revision ? "Déposer une nouvelle révision" : "Ajouter un document",
    form(
      (revision
        ? "<p>La révision précédente de « " +
          es(state.doc!.name) +
          " » sera archivée avec ses remarques et décisions.</p>"
        : '<p class="muted">Phase : ' +
          es(f?.name) +
          "</p>" +
          field(
            "title",
            "Titre du document (facultatif)",
            "",
            'maxlength="180" placeholder="Ex. Plans et intentions"',
          )) +
        '<label>Document PDF<input type="file" name="file" accept="application/pdf,.pdf" required></label><small>100 Mo maximum · Plusieurs pages acceptées.</small><div class="info">' +
        icon("mail") +
        " Vous pourrez prévenir le client depuis le document.</div>",
      "Téléverser le PDF",
    ),
    async (d, f) => {
      let file = d.get("file");
      if (!(file instanceof File) || file.size > 100 * 1024 * 1024)
        throw Error("PDF limité à 100 Mo.");
      f.querySelector<HTMLButtonElement>("[type=submit]")!.textContent =
        "Téléversement…";
      let r = await api<Created>(
        revision
          ? "/documents/" + id + "/revisions"
          : "/phases/" + id + "/documents",
        "POST",
        d,
      );
      dialog.close();
      await openProject(state.project!.id);
      toast(r.name + " ajouté.");
      await openDoc(r.id);
    },
  );
}
async function auditModal() {
  let h = await api<Audit[]>("/projects/" + state.project!.id + "/history");
  modal(
    "Historique du projet",
    h.length
      ? '<div class="stack">' +
          h
            .map(
              (x) =>
                '<div class="details" style="padding:12px;margin:0"><strong>' +
                es(x.action) +
                "</strong><p>" +
                es(x.detail) +
                "</p><small>" +
                es(x.author) +
                " · " +
                date(x.created_at) +
                "</small></div>",
            )
            .join("") +
          "</div>"
      : '<p class="muted">Aucune action enregistrée.</p>',
  );
}
async function projectMailModal() {
  const project = state.project!;
  const notifications = await api<Notification[]>(
    "/projects/" + project.id + "/notifications",
  );
  modal(
    "Envois d’e-mails",
    btn("project-mail", "Actualiser", "refresh", "small") +
      (notifications.length
        ? '<div class="stack">' +
          notifications
            .map(
              (x) =>
                '<div class="details"><div class="spread"><strong>' +
                es(x.document_name) +
                "</strong>" +
                pill(x.status) +
                "</div><p>" +
                (x.kind === "reminder" ? "Relance" : "Nouveau PDF") +
                " · " +
                es(x.email) +
                "</p><small>" +
                date(x.created_at) +
                " · " +
                count(x.attempts, "tentative") +
                "</small>" +
                (x.last_error
                  ? '<p class="muted">' + es(x.last_error) + "</p>"
                  : "") +
                (x.status !== "sent"
                  ? '<div class="row">' +
                    btn(
                      "retry-mail",
                      "Relancer",
                      "refresh",
                      "small",
                      'data-id="' + x.id + '"',
                    ) +
                    "</div>"
                  : "") +
                "</div>",
            )
            .join("") +
          "</div>"
        : '<p class="muted">Aucun e-mail pour ce projet.</p>'),
  );
}
function updatePanel(s: Settings) {
  const u = s.update_status || {},
    busy =
      s.update_pending ||
      s.check_pending ||
      ["checking", "running", "deploying"].includes(u.status || "");
  const labels: Record<string, string> = {
    idle: "En attente de vérification",
    checking: "Vérification en cours",
    available: "Mise à jour disponible",
    waiting: "En attente de publication GitHub",
    running: "Téléchargement de la version",
    deploying: "Redémarrage et vérification",
    success: "Mise à jour installée",
    "up-to-date": "Version à jour",
    failed: "Échec de la mise à jour",
    refused: "Mise à jour refusée",
  };
  return (
    '<div class="row">' +
    icon("refresh") +
    '<h2>Mises à jour</h2></div><div class="rule"></div><p>Version : <strong>' +
    es(s.version) +
    "</strong></p><p>Adresse : " +
    es(s.public_url) +
    "</p>" +
    (s.updates_enabled
      ? '<p style="overflow-wrap:anywhere">Dépôt : ' +
        es(u.repo || "Dépôt GitHub configuré") +
        "</p><p>Version installée : <strong>" +
        es(u.current_version || "v" + s.version) +
        "</strong></p><p>Dernière version stable : <strong>" +
        es(u.remote_version || "Non renseignée") +
        "</strong></p>" +
        "<p><strong>" +
        es(
          s.update_pending
            ? "Installation demandée"
            : s.check_pending
              ? "Vérification demandée"
              : labels[u.status || ""] || "En attente",
        ) +
        "</strong></p>" +
        (u.checked_at
          ? "<small>Dernière vérification : " + date(u.checked_at) + "</small>"
          : "") +
        (u.message
          ? '<p class="muted" style="margin-top:8px">' + es(u.message) + "</p>"
          : "") +
        (u.release_notes
          ? '<details style="margin-top:8px"><summary>Notes de version</summary><p style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto">' +
            es(u.release_notes) +
            "</p></details>"
          : "") +
        '<div class="rule"></div><div class="row" style="flex-wrap:wrap">' +
        btn(
          "check-update",
          "Rechercher une mise à jour",
          "refresh",
          "",
          busy ? "disabled" : "",
        ) +
        btn(
          "update",
          "Installer la dernière version",
          "download",
          "primary",
          busy || u.status !== "available" ? "disabled" : "",
        ) +
        '</div><small style="display:block;margin-top:8px">Vérification sur demande. Installation sur confirmation, avec sauvegarde préalable.</small>'
      : '<div class="rule"></div><div class="warning">Le service de mise à jour n’est pas activé. Configurez votre dépôt GitHub lors de l’installation systemd (voir le guide).</div>')
  );
}
function changeAdminPassword() {
  modal(
    "Modifier le mot de passe administrateur",
    form(
      field(
        "current_password",
        "Mot de passe actuel",
        "",
        'required type="password" autocomplete="current-password" maxlength="256"',
      ) +
        field(
          "password",
          "Nouveau mot de passe",
          "",
          'required type="password" autocomplete="new-password" minlength="12" maxlength="256"',
        ) +
        field(
          "confirm_password",
          "Confirmer le nouveau mot de passe",
          "",
          'required type="password" autocomplete="new-password" minlength="12" maxlength="256"',
        ) +
        '<div class="warning">12 caractères minimum. Après la modification, toutes les sessions d’administration seront déconnectées. Les accès clients restent inchangés.</div>',
      "Modifier le mot de passe",
    ),
    async (f) => {
      if (f.get("password") !== f.get("confirm_password"))
        throw Error("Les nouveaux mots de passe ne correspondent pas.");
      await api("/admin/password", "POST", {
        current_password: f.get("current_password"),
        password: f.get("password"),
        confirm_password: f.get("confirm_password"),
      });
      dialog.close();
      dialog.replaceChildren();
      closePDF();
      state.auth = null;
      state.projects = [];
      state.project = null;
      loginPage();
      toast("Mot de passe administrateur modifié. Reconnectez-vous.");
    },
  );
}
async function emailTemplatesModal() {
  const t = await api<Record<string, string>>("/settings/email-templates");
  modal(
    "Modèles d’e-mails",
    form(
      "<p>Variables disponibles : {portail}, {projet}, {document}, {lien}. Le lien est obligatoire dans chaque message.</p>" +
        field(
          "document_subject",
          "Nouveau document — objet",
          t.document_subject,
          'required maxlength="300"',
        ) +
        textarea("document_body", "Message", t.document_body) +
        field(
          "reminder_subject",
          "Relance — objet",
          t.reminder_subject,
          'required maxlength="300"',
        ) +
        textarea("reminder_body", "Message", t.reminder_body),
    ),
    async (data) => {
      await api("/settings/email-templates", "PATCH", Object.fromEntries(data));
      dialog.close();
      toast("Modèles enregistrés.");
    },
  );
}
function notifyModal(id: number) {
  modal(
    "Envoyer un e-mail au client",
    form(
      "<p>Destinataire : <strong>" +
        es(state.project?.email || "") +
        "</strong></p>" +
        '<label>Modèle<select name="kind"><option value="document">Nouveau document</option><option value="reminder">Relance de relecture</option></select></label>',
      "Envoyer",
    ),
    async (data) => {
      await api("/documents/" + id + "/notify", "POST", {
        kind: data.get("kind"),
      });
      dialog.close();
      toast("E-mail mis en file d’envoi.");
    },
  );
}
async function settings() {
  closePDF();
  const s = await api<Settings>("/settings");
  portalName = s.portal_name;
  document.title = portalName + " — DahDah Studio";
  shell(
    '<div class="page-head"><div><h1>Paramètres du serveur</h1><p>Configuration de votre portail ' +
      es(portalName) +
      ".</p></div>" +
      btn("settings", "Actualiser", "refresh") +
      '</div><div class="settings-block"><section class="details"><div class="row">' +
      icon("edit") +
      '<h2>Identité du portail</h2></div><div class="rule"></div><p><strong>' +
      es(portalName) +
      '</strong></p><p class="muted" style="margin:8px 0 14px">Nom affiché au studio et aux clients.</p>' +
      btn("portal-name", "Modifier le nom du portail", "edit") +
      '</section><section class="details"><div class="row">' +
      icon("lock") +
      '<h2>Compte administrateur</h2></div><div class="rule"></div>' +
      btn("admin-password", "Modifier le mot de passe administrateur", "lock") +
      '</section><section class="details"><div class="row">' +
      icon("mail") +
      '<h2>E-mails</h2></div><div class="rule"></div><p>SMTP : ' +
      (s.smtp_configured
        ? '<span class="pill approved">Configuré</span>'
        : '<span class="pill changes">Non configuré</span>') +
      '</p><div class="row" style="margin-top:12px">' +
      btn("smtp-settings", "Configurer SMTP", "mail") +
      btn("email-templates", "Modèles d’e-mails", "edit") +
      '</div></section><section class="details" id="updatePanel">' +
      updatePanel(s) +
      "</section></div>",
    "<strong>Paramètres</strong>",
    "settings",
  );
}
async function smtpModal() {
  const s = await api<{
    host: string;
    port: string;
    mode: string;
    user: string;
    from: string;
    has_password: boolean;
  }>("/settings/smtp");
  modal(
    "Configuration SMTP",
    form(
      field("host", "Serveur SMTP", s.host) +
        field(
          "port",
          "Port",
          s.port,
          'required type="number" min="1" max="65535"',
        ) +
        '<label>Chiffrement<select name="mode"><option value="starttls" ' +
        (s.mode === "starttls" ? "selected" : "") +
        '>STARTTLS</option><option value="tls" ' +
        (s.mode === "tls" ? "selected" : "") +
        ">TLS</option></select></label>" +
        field("user", "Identifiant", s.user) +
        field(
          "password",
          "Mot de passe",
          "",
          'type="password" autocomplete="new-password" placeholder="' +
            (s.has_password ? "Mot de passe enregistré" : "Mot de passe SMTP") +
            '"',
        ) +
        '<label class="check"><input type="checkbox" name="clear_password"> Effacer le mot de passe enregistré</label>' +
        field("from", "Expéditeur", s.from),
      "Enregistrer",
    ),
    async (data) => {
      await api("/settings/smtp", "PATCH", {
        ...Object.fromEntries(data),
        clear_password: data.has("clear_password"),
      });
      dialog.close();
      await settings();
      toast("SMTP enregistré.");
    },
  );
}
function changePortalName() {
  modal(
    "Modifier le nom du portail",
    form(
      field("name", "Nom du logiciel", portalName, 'required maxlength="80"') +
        "<small>Ce nom apparaîtra sur les écrans, dans le titre du navigateur et les notifications.</small>",
      "Enregistrer le nom",
    ),
    async (data) => {
      await api("/settings/name", "PATCH", { name: data.get("name") });
      dialog.close();
      await settings();
      toast("Nom du portail enregistré.");
    },
  );
}
async function refreshUpdatePanel() {
  if (state.view !== "settings") return;
  try {
    const s = await api<Settings>("/settings");
    if (state.view === "settings" && $("#updatePanel"))
      $("#updatePanel").innerHTML = updatePanel(s);
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      state.auth = null;
      loginPage();
    }
  }
}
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
    history.replaceState(null, "", "/projet?document=" + id);
  renderViewer();
  const docId = state.doc!.id;
  try {
    let pdf = await pdfjs.getDocument({
      url: "/api/documents/" + id + "/file",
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
        '</p><a class="btn" target="_blank" rel="noopener" href="/api/documents/' +
        id +
        '/file">Ouvrir le PDF</a></div>';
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
  return isAdmin() || (!d.locked && !d.superseded);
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
    html +=
      d.locked || d.superseded
        ? '<div class="info">Relecture clôturée par le studio. Les échanges restent consultables.</div>'
        : d.decisions.some((decision) => decision.status === "submitted")
          ? '<div class="info">Votre retour a été envoyé. Vous pouvez encore modifier vos commentaires.</div>'
          : '<div class="row">' +
            btn("finish-review", "Valider la relecture", "check", "primary") +
            "</div>";
  }
  if (!state.draft && !unsent())
    html +=
      '<div class="row"><a class="btn small" href="/api/documents/' +
      d.id +
      '/annotated" download>' +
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
function purgeModal(scope: "project" | "phase" | "document", phaseID?: number) {
  const p = state.project!,
    d = state.doc;
  const project = scope === "project",
    phase = scope === "phase" ? p.phases.find((f) => f.id === phaseID)! : null;
  const id = project ? p.id : phase ? phase.id : d!.id;
  const title = project
    ? "Supprimer le projet"
    : phase
      ? "Supprimer la phase"
      : "Supprimer le document";
  const empty = phase !== null && phase.documents.length === 0;
  modal(
    title,
    form(
      '<div class="warning"><strong>' +
        es(project ? p.name : phase ? phase.name : d!.name) +
        "</strong><p>" +
        (project
          ? "Tous les PDF, révisions, relectures et l’accès client de ce projet seront supprimés."
          : phase
            ? empty
              ? "Cette phase sera supprimée du projet."
              : "La phase, tous ses PDF, révisions, commentaires et validations seront supprimés."
            : "Toutes les révisions de ce document, leurs PDF, remarques et validations seront supprimés.") +
        " Cette opération est définitive.</p></div>" +
        (empty
          ? ""
          : "<p>Conservez les PDF annotés sur votre ordinateur avant de supprimer les données.</p>" +
            '<a class="btn" href="/api/projects/' +
            p.id +
            '/export" download>' +
            icon("download") +
            " Télécharger le dossier ZIP avec les PDF annotés</a>" +
            (scope === "document"
              ? '<a class="btn" href="/api/documents/' +
                id +
                '/annotated" download>' +
                icon("download") +
                " Télécharger le PDF annoté actuel</a>"
              : "") +
            "<small>Les sauvegardes techniques antérieures suivent leur durée de conservation.</small>" +
            field(
              "confirmation",
              "Saisissez SUPPRIMER pour confirmer",
              "",
              'required pattern="SUPPRIMER" autocomplete="off"',
            )),
      "Supprimer définitivement",
    ),
    async (data) => {
      const result = await api<{ ok: boolean; pending_files: number }>(
        (project ? "/projects/" : phase ? "/phases/" : "/documents/") + id,
        "DELETE",
        {
          confirmation: empty ? "SUPPRIMER" : data.get("confirmation"),
          ...(empty ? { empty_only: true } : {}),
        },
      );
      dialog.close();
      closePDF();
      if (project) await dashboard();
      else await openProject(p.id);
      toast(
        result.pending_files
          ? "Données supprimées. Le nettoyage des fichiers restants est en cours."
          : "Suppression effectuée.",
      );
    },
  );
}
async function start() {
  if (clientPage()) {
    if (
      state.auth?.role !== "client" ||
      new URLSearchParams(location.search).has("access")
    ) {
      state.auth = null;
      loginPage();
      return;
    }
    const p = await api<Project>("/projects/" + state.auth.project_id);
    state.project = p;
    const doc = Number(new URLSearchParams(location.search).get("document"));
    if (doc && p.phases.some((f) => f.documents.some((d) => d.id === doc)))
      await openDoc(doc);
    else renderProject();
  } else if (isAdmin()) {
    await dashboard();
    void refreshReviewAlerts();
  } else {
    state.auth = null;
    const setup = await api<{ required: boolean }>("/setup");
    loginPage(setup.required);
  }
}
async function action(el: HTMLElement & { disabled?: boolean }) {
  let id = Number(el.dataset.id);
  if (
    [
      "open-doc",
      "open-alert-doc",
      "open-revision",
      "new-revision",
      "back-project",
      "client-home",
      "logout",
      "dashboard",
    ].includes(el.dataset.action || "") &&
    unsent() &&
    !confirm("Quitter et abandonner les remarques non envoyées ?")
  )
    return;
  switch (el.dataset.action) {
    case "review-alerts":
      reviewAlertsModal();
      break;
    case "open-alert-doc":
      dialog.close();
      await openDoc(id);
      break;
    case "dashboard":
      await dashboard();
      break;
    case "settings":
      await settings();
      break;
    case "client-home":
      await openProject(state.auth!.project_id!);
      break;
    case "logout":
      await api("/logout", "POST", {});
      closePDF();
      state.auth = null;
      loginPage();
      break;
    case "new-project":
      await newProject();
      break;
    case "open-project":
      await openProject(id);
      break;
    case "project-edit":
      projectEdit();
      break;
    case "delete-project":
      purgeModal("project");
      break;
    case "regenerate-link":
      await manageClientAccess(true, el);
      break;
    case "revoke-access":
      await manageClientAccess(false, el);
      break;
    case "share": {
      const p = state.project!;
      const result = await api<{ link: string }>(
        "/projects/" + p.id + "/share-link",
        "POST",
        {},
      );
      if (state.project?.id === p.id && state.view === "project") {
        renderProject();
        shareProject(result);
      }
      break;
    }
    case "copy-link":
      await copy($("#shareUrl").textContent || "");
      break;
    case "new-phase":
      await phaseModal();
      break;
    case "phase-edit":
      await phaseModal(id);
      break;
    case "delete-phase":
      purgeModal("phase", id);
      break;
    case "upload":
      uploadModal(id);
      break;
    case "new-revision":
      uploadModal(state.doc!.id, true);
      break;
    case "revision-history":
      revisionHistory();
      break;
    case "open-revision":
      dialog.close();
      await openDoc(id);
      break;
    case "open-doc":
      await openDoc(id);
      break;
    case "history":
      await auditModal();
      break;
    case "close-dialog":
      dialog.close();
      break;
    case "back-project":
      await openProject(state.project!.id);
      break;
    case "project-mail":
      await projectMailModal();
      break;
    case "retry-mail":
      await api("/notifications/" + id + "/retry", "POST", {});
      await projectMailModal();
      toast("Notification remise en file.");
      break;
    case "email-templates":
      await emailTemplatesModal();
      break;
    case "notify-client":
      notifyModal(id);
      break;
    case "smtp-settings":
      await smtpModal();
      break;
    case "admin-password":
      changeAdminPassword();
      break;
    case "portal-name":
      changePortalName();
      break;
    case "check-update":
      await api("/update/check", "POST", {});
      toast("Vérification demandée.");
      await refreshUpdatePanel();
      break;
    case "update":
      if (
        confirm(
          "Installer la dernière version depuis GitHub ? Les données sont sauvegardées. Le service pourra être brièvement indisponible.",
        )
      ) {
        await api("/update", "POST", {});
        toast("Mise à jour demandée.");
        await refreshUpdatePanel();
      }
      break;
    case "prev-page":
      await goPage(state.page - 1);
      break;
    case "next-page":
      await goPage(state.page + 1);
      break;
    case "zoom-in":
      state.zoom = Math.min(4, state.zoom + 0.25);
      await renderPage();
      break;
    case "zoom-out":
      state.zoom = Math.max(0.5, state.zoom - 0.25);
      await renderPage();
      break;
    case "fit":
      state.zoom = 1;
      await renderPage();
      break;
    case "filter":
      state.filter = el.dataset.filter || "all";
      renderComments();
      break;
    case "select-comment":
      await selectComment(id);
      break;
    case "edit-comment": {
      if (!canWrite() || state.draft) break;
      const c = state.doc!.comments.find((c) => c.id === id && c.mine);
      if (!c || (unsent() && !confirm("Abandonner le commentaire en cours ?")))
        break;
      state.draft = { editId: id, page: c.page, x: c.x, y: c.y };
      renderComments();
      $("#commentBody").value = c.body;
      $("#commentBody").focus();
      break;
    }
    case "delete-comment":
      if (confirm("Supprimer cette remarque ?")) {
        await api("/comments/" + id, "DELETE");
        if (state.selected === id) state.selected = null;
        await reloadDoc(true);
        toast("Remarque supprimée.");
      }
      break;
    case "cancel-draft":
      clearComposer();
      renderPins();
      renderComments();
      break;
    case "send-comment": {
      const text = $("#commentBody").value.trim();
      if (!text) {
        toast("Écrivez votre remarque.");
        break;
      }
      el.disabled = true;
      $("#commentBody").disabled = true;
      const reviewButton = document.querySelector<HTMLButtonElement>(
        '[data-action="finish-review"], [data-action="studio-review"]',
      );
      if (reviewButton) reviewButton.disabled = true;
      try {
        const draft = state.draft;
        let commentId: number;
        if (draft?.editId) {
          await api("/comments/" + draft.editId, "PATCH", { body: text });
          commentId = draft.editId;
        } else {
          const created = await api<Created>(
            "/documents/" + state.doc!.id + "/comments",
            "POST",
            draft?.page
              ? { page: draft.page, x: draft.x, y: draft.y, body: text }
              : { body: text },
          );
          commentId = created.id;
        }
        clearComposer();
        state.filter = "all";
        await reloadDoc(true);
        await selectComment(commentId);
        toast("Remarque enregistrée.");
      } catch (e) {
        el.disabled = false;
        if ($("#commentBody")) $("#commentBody").disabled = false;
        if (reviewButton) reviewButton.disabled = false;
        throw e;
      }
      break;
    }
    case "refresh-doc":
      await reloadDoc();
      break;
    case "lock-doc":
      await api("/documents/" + state.doc!.id, "PATCH", {
        locked: !state.doc!.locked,
        version: state.doc!.version,
      });
      await reloadDoc();
      toast(
        state.doc!.locked ? "Relecture verrouillée." : "Document déverrouillé.",
      );
      break;
    case "doc-edit":
      documentEdit();
      break;
    case "delete-document":
      purgeModal("document");
      break;
    case "finish-review":
      decisionModal();
      break;
    case "studio-review":
      studioReviewModal();
      break;
  }
}
document.addEventListener("click", (e) => {
  let el = (e.target as HTMLElement).closest<
    HTMLElement & { disabled?: boolean }
  >("[data-action]");
  if (!el || el.disabled) return;
  e.preventDefault();
  e.stopPropagation();
  action(el).catch((e) => {
    if ((e as { status?: number }).status === 401) {
      if (dialog.open) dialog.close();
      closePDF();
      state.auth = null;
      loginPage();
    }
    toast((e as Error).message);
  });
});
document.addEventListener("keydown", (e) => {
  if (
    (e.key === "Enter" || e.key === " ") &&
    (e.target as HTMLElement).matches("[role=button][data-action]")
  ) {
    e.preventDefault();
    (e.target as HTMLElement).click();
  }
});
let resizeTimer: ReturnType<typeof setTimeout>;
window.addEventListener("resize", () => {
  updateCommentDivider();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.view === "viewer")
      renderPage().catch((e) => toast((e as Error).message));
  }, 150);
});
setInterval(() => {
  if (state.view === "settings") refreshUpdatePanel();
  void refreshReviewAlerts();
}, 5000);
setInterval(() => {
  if (state.view === "viewer" && !state.draft && !unsent() && !dialog.open)
    reloadDoc().catch((e) => {
      if ((e as { status?: number }).status === 401) {
        closePDF();
        state.auth = null;
        loginPage();
        toast("Votre session a expiré. Reconnectez-vous.");
      } else if ((e as { status?: number }).status === 404 && state.project)
        openProject(state.project!.id).catch(() => {});
    });
}, 5000);
(async () => {
  try {
    state.auth = await api<Auth>("/session");
  } catch {}
  try {
    await start();
  } catch (e) {
    state.auth = null;
    loginPage();
    toast((e as Error).message);
  }
})();
