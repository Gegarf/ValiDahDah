import type {
  Auth,
  Project,
  ProjectSummary,
  Phase,
  DocumentSummary,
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
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  logout:
    '<path d="M10 17l5-5-5-5m5 5H3m10-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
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
function brand() {
  return '<div class="brand"><img src="/assets/dahdahstudio_logo.png" class="studio-logo" alt="DahDah studio"><span class="brand-name">Vali<span>DahDah</span><span class="brand-sub">Espace de validation</span></span></div>';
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
function bytes(n: number) {
  return n > 1048576
    ? (n / 1048576).toFixed(1) + " Mo"
    : Math.ceil(n / 1024) + " Ko";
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
    approved: "Validé",
    changes: "Modifications demandées",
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
function password() {
  return (
    "VD-" +
    Array.from(crypto.getRandomValues(new Uint8Array(15)), (x) =>
      (x % 36).toString(36),
    ).join("")
  );
}
function slug() {
  let m = location.pathname.match(/^\/p\/([^/]+)$/);
  return m?.[1] || null;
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
function loginPage() {
  state.view = "login";
  app.innerHTML =
    '<div class="login"><div class="login-left">' +
    brand() +
    '<section class="login-form"><div class="eyebrow">' +
    (slug() ? "Votre espace projet" : "Espace administration") +
    "</div><h1>" +
    (slug() ? "Votre projet, ensemble." : "Bienvenue au studio.") +
    "</h1><p>" +
    (slug()
      ? "Accédez aux documents partagés par DahDah Studio, commentez directement les plans et validez les étapes."
      : "Connectez-vous pour partager vos documents et recueillir les validations de vos clients.") +
    '</p><form class="form" id="loginForm">' +
    (slug()
      ? '<label>Votre nom<input name="name" autocomplete="name" placeholder="Prénom et nom" required maxlength="100"></label>'
      : "") +
    '<label>Mot de passe<input name="password" type="password" autocomplete="current-password" required placeholder="Saisissez le mot de passe"></label><div class="error"></div><button class="btn primary" type="submit">Accéder ' +
    icon("chevron") +
    '</button></form></section><small>© DahDah Studio · Accès réservé</small></div><aside class="login-art"><div class="geometry"></div><div class="art-block"><div class="eyebrow" style="color:#a1732c;margin-bottom:16px">Relecture de projet</div><h2>Chaque détail compte.</h2><p>Un espace dédié aux échanges autour de vos documents, de l’esquisse à la réception.</p></div></aside></div>';
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    let form = e.target as HTMLFormElement,
      b = form.querySelector("button")!;
    b.disabled = true;
    try {
      state.auth = await api<Auth>("/login", "POST", {
        password: (form.elements.namedItem("password") as HTMLInputElement)
          .value,
        ...(slug()
          ? {
              slug: slug(),
              name: (form.elements.namedItem("name") as HTMLInputElement).value,
            }
          : {}),
      });
      await start();
    } catch (e) {
      form.querySelector(".error")!.textContent = (e as Error).message;
      b.disabled = false;
    }
  };
}
function shell(content: string, crumb = "", view = "dashboard") {
  state.view = view;
  app.innerHTML =
    '<div class="shell"><aside class="sidebar">' +
    brand() +
    '<nav><div class="side-label">ESPACE DE TRAVAIL</div>' +
    (isAdmin()
      ? ["dashboard", "notifications", "settings"]
          .map(
            (v, i) =>
              '<button class="nav-btn ' +
              (view === v ? "active" : "") +
              '" data-action="' +
              v +
              '">' +
              icon(["grid", "mail", "settings"][i]) +
              "<span>" +
              ["Projets", "Notifications", "Paramètres"][i] +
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
        [
          "Remarques à traiter",
          active.reduce((a, p) => a + p.comments, 0),
          "message",
        ],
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
function reviewPending(d: DocumentSummary) {
  return !d.archived && !d.locked;
}
function sharedPhases(project: Project, includeId: number | null = null) {
  return project.phases
    .filter((f) => !f.archived)
    .map((f) => ({
      ...f,
      documents: f.documents.filter(
        (d) => !d.archived && (d.id === includeId || reviewPending(d)),
      ),
    }))
    .filter((f) => f.documents.length);
}
async function openProject(id: number) {
  closePDF();
  state.project = await api<Project>("/projects/" + id);
  renderProject();
}
function renderProject() {
  const p = state.project!,
    admin = isAdmin(),
    phases = admin ? p.phases : sharedPhases(p);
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
    (admin ? "" : " à réviser") +
    "</p>" +
    (p.description ? "<p>" + es(p.description) + "</p>" : "") +
    '</div><div class="row">' +
    (admin
      ? btn("share", "Partager", "link") +
        btn("reset-password", "Réinitialiser le mot de passe", "lock") +
        btn("project-edit", "Paramètres", "settings")
      : "") +
    '</div></div><div class="section-head"><h2>' +
    (admin ? "Phases du projet" : "Documents à réviser") +
    '</h2><div class="row">' +
    (admin
      ? btn("history", "Historique", "clock") +
        btn("new-phase", "Ajouter une phase", "plus", "primary")
      : "") +
    '</div></div><div class="phase-grid">' +
    (phases.length
      ? phases.map(phaseHTML).join("")
      : empty(
          admin ? "Aucune phase pour le moment" : "Aucun document à réviser",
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
    (f.archived ? pill("archived") : "") +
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
          .map(
            (d) =>
              '<div class="doc-row" role="button" tabindex="0" data-action="open-doc" data-id="' +
              d.id +
              '"><div class="doc-icon">' +
              icon("file") +
              '</div><div class="doc-info"><strong>' +
              es(d.name) +
              "</strong><small>" +
              count(d.pages, "page") +
              " · " +
              dateOnly(d.created_at) +
              " · " +
              count(d.comments, "remarque") +
              "</small></div>" +
              pill(d.archived ? "archived" : d.status) +
              (d.locked ? pill("locked") : "") +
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
function newProject() {
  let p = password();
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
        field(
          "password",
          "Mot de passe client",
          p,
          'required minlength="12" maxlength="256"',
        ) +
        "<small>Ce mot de passe ne pourra pas être affiché après enregistrement. Vous pourrez le réinitialiser.</small>" +
        textarea("description", "Description (facultative)") +
        '<label class="check"><input type="checkbox" name="default_phases" checked> Ajouter les sept phases standards</label>',
      "Créer le projet",
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      v.default_phases = f.has("default_phases");
      let r = await api<Created>("/projects", "POST", v);
      dialog.close();
      await openProject(r.id);
      shareProject(String(v.password));
    },
  );
}
function shareProject(pass = "") {
  let p = state.project!;
  let link = p.share_url || location.origin + "/p/" + p.slug;
  modal(
    "Partager le projet",
    '<div class="stack"><p>Envoyez ce lien à votre client, ainsi que son mot de passe.</p><div class="eyebrow">Lien client</div><div class="linkbox" id="shareUrl">' +
      es(link) +
      "</div>" +
      btn("copy-link", "Copier le lien", "copy") +
      (pass
        ? '<div class="eyebrow">Mot de passe</div><div class="linkbox" id="sharePassword">' +
          es(pass) +
          "</div>" +
          btn(
            "copy-invite",
            "Copier le lien et le mot de passe",
            "copy",
            "primary",
          )
        : '<div class="info">Le mot de passe n’est pas récupérable. Vous pouvez en créer un nouveau.</div>' +
          btn("reset-password", "Réinitialiser le mot de passe", "lock") +
          "") +
      '<a class="btn" target="_blank" rel="noopener" href="' +
      es(link) +
      '">' +
      icon("external") +
      " Ouvrir le lien client</a></div>",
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
        "> Archiver le projet (accès client désactivé)</label>",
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
function resetPassword() {
  if (!isAdmin()) return;
  const p = state.project!;
  modal(
    "Réinitialiser le mot de passe client",
    form(
      "<p>Projet : <strong>" +
        es(p.name) +
        "</strong></p><p>Le nouveau mot de passe est proposé automatiquement ; vous pouvez le modifier.</p>" +
        field(
          "password",
          "Nouveau mot de passe",
          password(),
          'required minlength="12" maxlength="256" autocomplete="new-password"',
        ) +
        '<div class="warning">L’ancien mot de passe cessera immédiatement de fonctionner et les clients connectés devront se reconnecter. Le lien du projet ne change pas.</div>',
      "Réinitialiser le mot de passe",
    ),
    async (f) => {
      const pw = f.get("password");
      await api("/projects/" + p.id + "/reset-password", "POST", {
        password: pw,
      });
      dialog.close();
      toast("Mot de passe réinitialisé.");
      shareProject(String(pw));
    },
  );
}
function phaseModal(id?: number) {
  let f = state.project!.phases.find((f) => f.id === id);
  let order =
    f?.position ||
    Math.max(0, ...state.project!.phases.map((p) => p.position)) + 1;
  modal(
    f ? "Modifier la phase" : "Ajouter une phase",
    form(
      field(
        "position",
        "Numéro de tri",
        order,
        'required type="number" min="1" max="9999"',
      ) +
        field(
          "name",
          "Nom de la phase",
          f?.name || "",
          'required maxlength="160"',
        ) +
        (f
          ? '<label class="check"><input name="archived" type="checkbox" ' +
            (f.archived ? "checked" : "") +
            "> Archiver la phase (masquée aux clients)</label>"
          : ""),
      f ? "Enregistrer" : "Ajouter",
    ),
    async (d) => {
      let v: {
        name: FormDataEntryValue | null;
        position: number;
        archived?: boolean;
      } = { name: d.get("name"), position: Number(d.get("position")) };
      if (f) v.archived = d.has("archived");
      await api(
        f ? "/phases/" + id : "/projects/" + state.project!.id + "/phases",
        f ? "PATCH" : "POST",
        v,
      );
      dialog.close();
      await openProject(state.project!.id);
      toast("Phase enregistrée.");
    },
  );
}
function uploadModal(id: number) {
  let f = state.project!.phases.find((f) => f.id === id);
  modal(
    "Ajouter un document",
    form(
      '<p class="muted">Phase : ' +
        es(f?.name) +
        "</p>" +
        field(
          "title",
          "Titre du document (facultatif)",
          "",
          'maxlength="180" placeholder="Ex. Plans et intentions"',
        ) +
        '<label>Document PDF<input type="file" name="file" accept="application/pdf,.pdf" required></label><small>100 Mo maximum · Plusieurs pages acceptées.</small><div class="info">' +
        icon("mail") +
        " Un e-mail de demande de validation sera automatiquement mis en file d’envoi pour le client.</div>",
      "Téléverser le PDF",
    ),
    async (d, f) => {
      let file = d.get("file");
      if (!(file instanceof File) || file.size > 100 * 1024 * 1024)
        throw Error("PDF limité à 100 Mo.");
      f.querySelector<HTMLButtonElement>("[type=submit]")!.textContent =
        "Téléversement…";
      let r = await api<Created>("/phases/" + id + "/documents", "POST", d);
      dialog.close();
      await openProject(state.project!.id);
      toast(r.name + " ajouté. Notification mise en file.");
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
async function notifications() {
  closePDF();
  let n = await api<Notification[]>("/notifications");
  shell(
    '<div class="page-head"><div><h1>Notifications</h1><p>Suivi des e-mails de demande de relecture.</p></div>' +
      btn("notifications", "Actualiser", "refresh") +
      "</div>" +
      (n.length
        ? '<div class="tablewrap"><table class="table"><thead><tr><th>Document / projet</th><th>Destinataire</th><th>Statut</th><th>Envoi</th><th></th></tr></thead><tbody>' +
          n
            .map(
              (x) =>
                "<tr><td><strong>" +
                es(x.document_name) +
                "</strong><br><small>" +
                es(x.project_name) +
                "</small></td><td>" +
                es(x.email) +
                "</td><td>" +
                pill(x.status) +
                "<br><small>" +
                es(x.last_error) +
                "</small></td><td>" +
                date(x.created_at) +
                "<br><small>" +
                x.attempts +
                " tentative(s)</small></td><td>" +
                (x.status === "sent"
                  ? ""
                  : btn(
                      "retry-mail",
                      "Relancer",
                      "refresh",
                      "small",
                      'data-id="' + x.id + '"',
                    )) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>"
        : empty(
            "Aucune notification",
            "Les demandes de validation seront automatiquement listées après chaque envoi de PDF.",
            "",
            "mail",
          )),
    "<strong>Notifications</strong>",
    "notifications",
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
        (u.branch ? " · " + es(u.branch) : "") +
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
        '</div><small style="display:block;margin-top:8px">Vérification automatique toutes les 10 minutes. Versions stables uniquement. Installation sur confirmation, avec sauvegarde préalable.</small>'
      : '<div class="rule"></div><div class="warning">Le service de mise à jour n’est pas activé. Configurez votre dépôt GitHub lors de l’installation systemd (voir le guide).</div>')
  );
}
function backupPanel(s: Settings) {
  const b = s.backup_status || {},
    busy = s.backup_pending || b.status === "running";
  return (
    '<div class="row">' +
    icon("archive") +
    '<h2>Sauvegardes</h2></div><div class="rule"></div>' +
    (s.backup_enabled
      ? '<p class="muted">Sauvegarde complète de la base et des PDF, chaque jour et avant une mise à jour.</p>' +
        "<p><strong>" +
        es(
          s.backup_pending
            ? "Sauvegarde demandée"
            : b.status === "running"
              ? "Sauvegarde en cours"
              : b.message || "En attente de la première sauvegarde",
        ) +
        "</strong></p>" +
        (b.checked_at ? "<small>" + date(b.checked_at) + "</small>" : "") +
        '<div class="row" style="margin:12px 0">' +
        btn(
          "backup",
          "Sauvegarder maintenant",
          "archive",
          "primary",
          busy ? "disabled" : "",
        ) +
        "</div>" +
        (s.backups.length
          ? '<div class="stack">' +
            s.backups
              .map(
                (a) =>
                  '<div class="spread" style="flex-wrap:wrap"><div><strong>' +
                  date(a.created_at) +
                  "</strong><br><small>" +
                  bytes(a.size) +
                  " · " +
                  es(a.name) +
                  '</small></div><a class="btn small" href="/api/backups/' +
                  encodeURIComponent(a.name) +
                  '" download="' +
                  es(a.name) +
                  '">' +
                  icon("download") +
                  " Télécharger</a></div>",
              )
              .join("") +
            "</div>"
          : '<p class="muted">Aucune archive disponible.</p>') +
        '<div class="info" style="margin-top:12px">Conservez une copie hors serveur. La restauration s’effectue depuis le serveur pour éviter d’écraser des données par erreur.</div>'
      : '<div class="warning">Les sauvegardes supervisées sont activées lors de l’installation systemd.</div>')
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
async function settings() {
  closePDF();
  const s = await api<Settings>("/settings");
  shell(
    '<div class="page-head"><div><h1>Paramètres du serveur</h1><p>Configuration de votre installation ValiDahDah.</p></div>' +
      btn("settings", "Actualiser", "refresh") +
      '</div><div class="settings-block"><section class="details"><div class="row">' +
      icon("lock") +
      '<h2>Compte administrateur</h2></div><div class="rule"></div>' +
      btn("admin-password", "Modifier le mot de passe administrateur", "lock") +
      '</section><section class="details"><div class="row">' +
      icon("mail") +
      '<h2>E-mails</h2></div><div class="rule"></div><p>SMTP : ' +
      (s.smtp_configured
        ? '<span class="pill approved">Configuré</span>'
        : '<span class="pill changes">Non configuré</span>') +
      '</p><p class="muted" style="margin-top:12px">Les identifiants SMTP se configurent sur le serveur, jamais dans le navigateur. Les messages en attente seront envoyés dès que SMTP sera disponible.</p></section><section class="details" id="updatePanel">' +
      updatePanel(s) +
      '</section><section class="details" id="backupPanel">' +
      backupPanel(s) +
      "</section></div>",
    "<strong>Paramètres</strong>",
    "settings",
  );
}
async function refreshUpdatePanel() {
  if (state.view !== "settings") return;
  try {
    const s = await api<Settings>("/settings");
    if (state.view === "settings" && $("#updatePanel"))
      $("#updatePanel").innerHTML = updatePanel(s);
    if (state.view === "settings" && $("#backupPanel"))
      $("#backupPanel").innerHTML = backupPanel(s);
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
  const phases = isAdmin()
    ? state.project!.phases
    : sharedPhases(state.project!, state.doc!.id);
  return (
    brand() +
    phases
      .map(
        (f) =>
          '<div class="viewer-group"><div class="viewer-group-title">' +
          String(f.position).padStart(2, "0") +
          " · " +
          es(f.name) +
          "</div>" +
          f.documents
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
    '</h3></div><div class="row">' +
    pill(d.decisions[0]?.status || "review") +
    (d.locked ? pill("locked") : "") +
    (isAdmin()
      ? btn(
          "lock-doc",
          d.locked ? "Déverrouiller" : "Verrouiller et sauvegarder",
          d.locked ? "unlock" : "lock",
          "small",
        ) +
        btn(
          "doc-edit",
          "",
          "settings",
          "icon",
          'title="Paramètres du document" aria-label="Paramètres du document"',
        )
      : "") +
    '<a class="btn icon" href="/api/documents/' +
    d.id +
    '/file" download="' +
    es(d.name) +
    '.pdf" title="Télécharger le PDF" aria-label="Télécharger le PDF">' +
    icon("download") +
    "</a></div>"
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
    '</div></div><div id="canvasArea" class="canvas-area"><div class="loading">Chargement du document…</div></div></section><aside class="comment-pane" id="commentPane"></aside></div></div>';
  $("#pageInput").onchange = (e) =>
    goPage(Number((e.target as HTMLInputElement).value));
  renderComments();
}
function canWrite() {
  return isAdmin() || !state.doc!.locked;
}

function hasPending() {
  return !!state.doc?.comments.some((c) => c.pending);
}
function unsent() {
  return hasPending() || !!$("#commentBody")?.value.trim();
}
window.addEventListener("beforeunload", (e) => {
  if (unsent()) {
    e.preventDefault();
    e.returnValue = true;
  }
});

function stageComment() {
  const d = state.doc!,
    draft = state.draft!;
  const body = $("#commentBody").value.trim();
  if (!body) throw Error("Écrivez votre remarque.");
  const existing = d.comments.find((c) => c.id === draft.editId);
  if (existing) {
    existing.body = body;
    existing.pending = true;
    existing.resolved = 0;
  } else {
    const number = d.comments.length + 1;
    d.comments.push({
      ...draft,
      id: -number,
      number,
      document_id: d.id,
      author: state.auth!.name,
      role: "client",
      mine: 1,
      body,
      created_at: new Date().toISOString(),
      resolved: 0,
      pending: true,
    });
  }
  state.draft = null;
  state.filter = "all";
  state.selected = existing?.id ?? -d.comments.length;
  renderPins();
  renderComments();
  document
    .querySelector(".comment-card.active")
    ?.scrollIntoView({ block: "nearest" });
}

function reviewChanges(d: Doc) {
  return d.comments
    .filter((c) => c.pending)
    .map((c) => {
      if (c.id > 0) return { id: c.id, body: c.body };
      return c.page
        ? { page: c.page, x: c.x, y: c.y, body: c.body }
        : { body: c.body };
    });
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
    b.className =
      "pin" +
      (c.resolved ? " resolved" : "") +
      (state.selected === c.id ? " active" : "");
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
  let d = state.doc!;
  let oldText = $("#commentBody")?.value || "";
  let oldScroll = $(".comment-list")?.scrollTop || 0;
  let comments = d.comments.filter(
    (c) =>
      state.filter === "all" ||
      (state.filter === "page" && c.page === state.page) ||
      (state.filter === "open" && !c.resolved),
  );
  let status = d.decisions[0]?.status || "review";
  pane.innerHTML =
    '<div class="comment-head"><div class="spread"><h2>Remarques <span class="muted" style="font-size:13px;font-weight:400">' +
    d.comments.length +
    "</span></h2>" +
    (canWrite() && !state.draft
      ? btn("general-comment", "Remarque générale", "plus", "small")
      : "") +
    (hasPending() || state.draft
      ? ""
      : btn(
          "refresh-doc",
          "",
          "refresh",
          "icon",
          'title="Actualiser les remarques" aria-label="Actualiser"',
        )) +
    '</div><div class="filters">' +
    [
      ["all", "Toutes"],
      ["page", "Cette page"],
      ["open", "À traiter"],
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
    '</div></div><div class="comment-list">' +
    (comments.length
      ? comments
          .map(
            (c) =>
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
              (c.page ? "Page " + c.page : "Document entier") +
              " · " +
              (c.pending
                ? "À envoyer"
                : c.edited_at
                  ? "Modifiée le " + date(c.edited_at)
                  : date(c.created_at)) +
              "</div></div>" +
              (c.resolved ? '<span class="pill approved">Traitée</span>' : "") +
              "</div><p>" +
              es(c.body) +
              "</p>" +
              (c.mine && canWrite() && !state.draft
                ? btn(
                    "edit-comment",
                    "Modifier",
                    "edit",
                    "small",
                    'data-id="' + c.id + '"',
                  )
                : "") +
              (c.pending && c.id < 0 && !state.draft
                ? btn(
                    "discard-comment",
                    "Retirer",
                    "",
                    "subtle small",
                    'data-id="' + c.id + '"',
                  )
                : "") +
              (isAdmin()
                ? btn(
                    "resolve",
                    c.resolved ? "Réouvrir" : "Marquer traitée",
                    c.resolved ? "refresh" : "check",
                    "small",
                    'data-id="' +
                      c.id +
                      '" data-resolved="' +
                      (c.resolved ? "0" : "1") +
                      '"',
                  )
                : "") +
              "</div>",
          )
          .join("")
      : '<div class="comment-empty">' +
        icon("message") +
        "<strong>Aucune remarque " +
        (state.filter === "all" ? "" : "dans ce filtre") +
        "</strong><span>" +
        (canWrite()
          ? "Ajoutez une remarque générale ou cliquez sur le PDF pour indiquer un emplacement."
          : "La relecture de ce document est terminée ou verrouillée.") +
        "</span></div>") +
    "</div>" +
    (state.draft
      ? '<div class="compose"><div class="spread"><strong>' +
        (state.draft.editId ? "Modifier" : "Nouvelle remarque") +
        (state.draft.page
          ? " · page " + state.draft.page
          : " · document entier") +
        "</strong>" +
        btn(
          "cancel-draft",
          "",
          "close",
          "icon",
          'aria-label="Annuler la remarque"',
        ) +
        '</div><textarea id="commentBody" maxlength="6000" placeholder="Saisissez votre remarque…" aria-label="Votre remarque">' +
        es(oldText) +
        '</textarea><div class="spread"><small>' +
        (isAdmin() ? "Datée et conservée." : "Envoi avec votre décision.") +
        "</small>" +
        btn(
          "send-comment",
          isAdmin() ? "Publier" : state.draft.editId ? "Appliquer" : "Ajouter",
          "check",
          "primary small",
        ) +
        "</div></div>"
      : "") +
    decisionPanel(d);
  $(".comment-list").scrollTop = oldScroll;
}
async function selectComment(id: number) {
  let c = state.doc!.comments.find((c) => c.id === id);
  if (!c) return;
  state.selected = id;
  if (state.filter === "open" && c.resolved) state.filter = "all";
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
async function reloadDoc() {
  let id = state.doc?.id;
  if (!id) return;
  let updated = await api<Doc>("/documents/" + id);
  if (state.doc?.id !== id || state.view !== "viewer") return;
  if (hasPending() || state.draft) return;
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
    '<div class="decision-box"><div class="spread"><strong>Relecture du document</strong>' +
    pill(last?.status || "review") +
    "</div>";
  if (last && last.status !== "review") {
    html +=
      '<p style="font-size:12px;margin:6px 0">' +
      es(last.author) +
      " · " +
      date(last.created_at) +
      "</p>";
    if (last.note)
      html +=
        '<p style="font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:70px;overflow:auto;margin:6px 0">' +
        es(last.note) +
        "</p>";
  } else {
    html +=
      '<p class="muted" style="font-size:12px;margin:7px 0">Vérifiez le PDF et ajoutez vos remarques si nécessaire, puis transmettez votre décision.</p>';
  }
  if (!canWrite())
    html +=
      '<div class="info">' +
      icon("lock") +
      " Ce document n’est plus ouvert à la relecture.</div>";
  else if (state.draft && isAdmin())
    html +=
      '<p class="muted" style="font-size:12px">Publiez ou annulez la remarque en cours avant de terminer.</p>';
  else
    html +=
      (!isAdmin()
        ? '<p class="muted" style="font-size:12px;margin:6px 0">' +
          (hasPending() ? "Remarques en attente d’envoi. " : "") +
          "Vous pouvez modifier votre envoi jusqu’au verrouillage par le studio.</p>"
        : "") +
      '<div class="row">' +
      btn(
        "finish-review",
        !isAdmin()
          ? "Valider la relecture"
          : last && last.status !== "review"
            ? "Changer la décision"
            : "Terminer la relecture",
        "check",
        isAdmin() && last && last.status !== "review" ? "small" : "primary",
      ) +
      "</div>";
  if (last)
    html +=
      '<div class="row">' +
      (isAdmin()
        ? btn(
            "decision-history",
            "Historique (" + d.decisions.length + ")",
            "clock",
            "subtle small",
          ) +
          (last.status !== "review"
            ? btn("reopen-review", "Remettre en relecture", "refresh", "small")
            : "")
        : !canWrite()
          ? btn("back-project", "Retour aux documents", "back", "subtle small")
          : "") +
      "</div>";
  return html + "</div>";
}
function decisionModal() {
  if (!canWrite()) {
    toast("Ce document n’est plus ouvert à la relecture.");
    return;
  }
  if (state.draft && !isAdmin()) stageComment();
  if (state.draft) {
    toast("Publiez ou annulez la remarque en cours.");
    return;
  }
  if (!state.pdf) {
    toast("Attendez le chargement du PDF.");
    return;
  }
  const documentId = state.doc!.id;
  const changes = reviewChanges(state.doc!);
  const last = state.doc!.decisions[0];
  modal(
    last && last.status !== "review"
      ? "Changer la décision"
      : "Terminer la relecture",
    form(
      "<p><strong>" +
        es(state.doc!.name) +
        "</strong></p>" +
        (changes.length
          ? "<p>" +
            count(changes.length, "remarque") +
            " à transmettre avec votre décision.</p>"
          : "") +
        "<p>Choisissez l’issue de votre relecture pour ce document :</p>" +
        '<label class="check"><input type="radio" name="status" value="approved" required style="width:18px;height:18px;min-height:0;padding:0;margin:0;flex:0 0 18px;accent-color:var(--green)"> <strong>Valider le document</strong></label><small style="padding-left:27px">Le document me convient en l’état.</small>' +
        '<label class="check"><input type="radio" name="status" value="changes" required style="width:18px;height:18px;min-height:0;padding:0;margin:0;flex:0 0 18px;accent-color:var(--green)"> <strong>Demander des modifications</strong></label><small style="padding-left:27px">Le document nécessite des corrections. Vos remarques restent associées au PDF.</small>' +
        '<div id="decisionNote" hidden>' +
        textarea("note", "Précision générale (facultative)") +
        "</div>" +
        '<div class="warning">Votre décision sera datée et conservée dans l’historique.' +
        (last ? " Elle n’efface pas la décision précédente." : "") +
        "</div>",
      "Enregistrer la décision",
    ),
    async (f) => {
      const status = f.get("status");
      if (!status) throw Error("Choisissez une décision.");
      await api("/documents/" + documentId + "/decisions", "POST", {
        status,
        version: state.doc!.version,
        comments: changes,
        note: status === "changes" ? f.get("note") : "",
      });
      dialog.close();
      if (isAdmin()) await reloadDoc();
      else {
        state.doc!.comments.forEach((c) => (c.pending = false));
        await reloadDoc();
      }
      toast(
        status === "approved"
          ? "Validation enregistrée."
          : "Demande de modifications enregistrée.",
      );
    },
  );
  const formEl = dialog.querySelector("form")!;
  const submit = formEl.querySelector<HTMLButtonElement>("[type=submit]")!;
  submit.disabled = true;
  formEl.querySelectorAll("input[name=status]").forEach((r) =>
    r.addEventListener("change", () => {
      const changes =
        (formEl.elements.namedItem("status") as RadioNodeList).value ===
        "changes";
      $("#decisionNote").hidden = !changes;
      submit.disabled = false;
      submit.textContent = changes
        ? "Envoyer la demande"
        : "Confirmer la validation";
    }),
  );
}
function decisionHistory() {
  modal(
    "Historique des décisions",
    '<div class="stack">' +
      state
        .doc!.decisions.map(
          (d) =>
            '<div class="details" style="margin:0;padding:12px"><div class="spread">' +
            pill(d.status) +
            "<small>" +
            date(d.created_at) +
            '</small></div><p style="margin-top:8px">' +
            es(d.author) +
            " · " +
            (d.role === "admin" ? "Studio" : "Client") +
            "</p>" +
            (d.note
              ? '<p style="white-space:pre-wrap;overflow-wrap:anywhere">' +
                es(d.note) +
                "</p>"
              : "") +
            "</div>",
        )
        .join("") +
      "</div>",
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
        '> Archiver (masquer aux clients)</label><div class="info">L’archivage conserve les PDF et toutes les remarques.</div>',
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
async function start() {
  if (!state.auth) {
    loginPage();
    return;
  }
  if (slug()) {
    if (state.auth!.role === "client") {
      let p = await api<Project>("/projects/" + state.auth!.project_id);
      if (p.slug !== slug()) {
        state.auth = null;
        loginPage();
        return;
      }
      state.project = p;
      let doc = Number(new URLSearchParams(location.search).get("document"));
      if (doc && p.phases.some((f) => f.documents.some((d) => d.id === doc)))
        await openDoc(doc);
      else renderProject();
    } else {
      state.auth = null;
      loginPage();
    }
  } else if (isAdmin()) await dashboard();
  else await openProject(state.auth!.project_id!);
}
async function action(el: HTMLElement & { disabled?: boolean }) {
  let id = Number(el.dataset.id);
  if (
    ["open-doc", "back-project", "client-home", "logout", "dashboard"].includes(
      el.dataset.action || "",
    ) &&
    unsent() &&
    !confirm("Quitter et abandonner les remarques non envoyées ?")
  )
    return;
  switch (el.dataset.action) {
    case "dashboard":
      await dashboard();
      break;
    case "notifications":
      await notifications();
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
      newProject();
      break;
    case "open-project":
      await openProject(id);
      break;
    case "project-edit":
      projectEdit();
      break;
    case "reset-password":
      resetPassword();
      break;
    case "share":
      shareProject();
      break;
    case "copy-link":
      await copy($("#shareUrl").textContent || "");
      break;
    case "copy-invite":
      await copy(
        "Lien de votre projet : " +
          $("#shareUrl").textContent +
          "\nMot de passe : " +
          $("#sharePassword").textContent,
      );
      break;
    case "new-phase":
      phaseModal();
      break;
    case "phase-edit":
      phaseModal(id);
      break;
    case "upload":
      uploadModal(id);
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
    case "retry-mail":
      await api("/notifications/" + id + "/retry", "POST", {});
      await notifications();
      toast("Notification remise en file.");
      break;
    case "admin-password":
      changeAdminPassword();
      break;
    case "backup":
      await api("/backups", "POST", {});
      toast("Sauvegarde demandée.");
      await refreshUpdatePanel();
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
    case "general-comment":
    case "edit-comment": {
      if (!canWrite() || state.draft) break;
      const c = state.doc!.comments.find((c) => c.id === id && c.mine);
      if (el.dataset.action === "edit-comment" && !c) break;
      state.draft = c
        ? { editId: id, page: c.page, x: c.x, y: c.y }
        : { page: 0, x: 0, y: 0 };
      renderComments();
      $("#commentBody").value = c?.body || "";
      $("#commentBody").focus();
      break;
    }
    case "discard-comment": {
      const comments = state.doc!.comments.filter(
        (c) => c.id !== id || id >= 0,
      );
      comments.forEach((c, i) => {
        c.number = i + 1;
        if (c.id < 0) c.id = -c.number;
      });
      state.doc!.comments = comments;
      state.selected = null;
      renderComments();
      renderPins();
      break;
    }
    case "cancel-draft":
      state.draft = null;
      renderPins();
      renderComments();
      break;
    case "send-comment": {
      if (!isAdmin()) {
        stageComment();
        break;
      }
      let text = $("#commentBody").value.trim();
      if (!text) {
        toast("Écrivez votre remarque.");
        break;
      }
      el.disabled = true;
      try {
        let r = await api<Created>(
          "/documents/" + state.doc!.id + "/comments",
          "POST",
          state.draft?.page ? { ...state.draft, body: text } : { body: text },
        );
        state.draft = null;
        await reloadDoc();
        await selectComment(r.id);
        toast("Remarque enregistrée.");
      } catch (e) {
        el.disabled = false;
        throw e;
      }
      break;
    }
    case "resolve":
      await api("/comments/" + id + "/resolve", "POST", {
        resolved: el.dataset.resolved === "1",
      });
      await reloadDoc();
      break;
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
        state.doc!.locked
          ? "Relecture sauvegardée et verrouillée."
          : "Document déverrouillé.",
      );
      break;
    case "doc-edit":
      documentEdit();
      break;
    case "finish-review":
      decisionModal();
      break;
    case "reopen-review":
      if (
        confirm(
          "Remettre ce document dans les documents à réviser du client ? Le document ne sera visible que s’il est déverrouillé.",
        )
      ) {
        await api("/documents/" + state.doc!.id + "/decisions", "POST", {
          status: "review",
        });
        await reloadDoc();
        toast("Document remis en relecture.");
      }
      break;
    case "decision-history":
      decisionHistory();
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
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.view === "viewer")
      renderPage().catch((e) => toast((e as Error).message));
  }, 150);
});
setInterval(() => {
  if (state.view === "settings") refreshUpdatePanel();
}, 5000);
setInterval(() => {
  if (state.view === "viewer" && !state.draft && !hasPending() && !dialog.open)
    reloadDoc().catch((e) => {
      if ((e as { status?: number }).status === 401) {
        closePDF();
        state.auth = null;
        loginPage();
        toast("Votre session a expiré. Reconnectez-vous.");
      } else if ((e as { status?: number }).status === 404 && state.project)
        openProject(state.project!.id).catch(() => {});
    });
}, 20000);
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
