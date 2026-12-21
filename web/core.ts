import type { State } from "./types";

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

function setPortalName(name: string) {
  portalName = name;
}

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

let sessionEnded = () => {};
function setSessionEnded(handler: () => void) {
  sessionEnded = handler;
}
function endSession() {
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  state.auth = null;
  state.projects = [];
  state.project = null;
  sessionEnded();
}

const previewProject =
  Number(new URLSearchParams(location.search).get("preview")) || 0;

function previewing() {
  return previewProject > 0 && state.auth?.role === "admin";
}

function previewURL(url: string) {
  return previewing()
    ? url + (url.includes("?") ? "&" : "?") + "preview=" + previewProject
    : url;
}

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
        (isAdmin() ? "/" : previewURL("/projet")) +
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

async function api<T = { ok: boolean }>(
  url: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  if (previewing() && method !== "GET") throw Error("Aperçu en lecture seule.");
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
  let res = await fetch(previewURL("/api" + url), opts);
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
  return state.auth?.role === "admin" && !previewing();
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

function shell(content: string, crumb = "", view = "dashboard") {
  state.view = view;
  const displayName = previewing()
    ? state.project?.client || state.auth!.name
    : state.auth!.name;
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
    es(initials(displayName)) +
    '</span><div class="side-user"><div class="name">' +
    es(displayName) +
    "</div><small>" +
    (previewing()
      ? "Aperçu client"
      : isAdmin()
        ? "Administration"
        : "Accès client") +
    "</small></div>" +
    btn(
      previewing() ? "leave-preview" : "logout",
      "",
      "logout",
      "icon",
      previewing()
        ? 'title="Quitter l’aperçu" aria-label="Quitter l’aperçu"'
        : 'title="Se déconnecter" aria-label="Se déconnecter"',
    ) +
    '</div></aside><div class="content"><header class="topbar"><div class="crumb">' +
    crumb +
    '</div><span class="pill">' +
    (previewing()
      ? "Aperçu client · Lecture seule"
      : isAdmin()
        ? "Administration"
        : "Espace client") +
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
          endSession();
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

export {
  $,
  api,
  app,
  brand,
  btn,
  clientPage,
  copy,
  count,
  date,
  dateOnly,
  dialog,
  endSession,
  empty,
  es,
  field,
  form,
  icon,
  initials,
  isAdmin,
  modal,
  pill,
  portalName,
  previewProject,
  previewURL,
  previewing,
  setPortalName,
  setSessionEnded,
  shell,
  state,
  textarea,
  toast,
};
