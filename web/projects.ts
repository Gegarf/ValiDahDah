import type {
  Created,
  Notification,
  Phase,
  Project,
  ProjectSummary,
  ReviewAlert,
} from "./types";
import {
  $,
  api,
  btn,
  clientPage,
  count,
  date,
  dateOnly,
  dialog,
  empty,
  es,
  field,
  form,
  icon,
  initials,
  isAdmin,
  modal,
  pill,
  previewProject,
  previewing,
  shell,
  state,
  toast,
} from "./core";
import { closePDF, openDoc } from "./viewer";

let reviewAlerts: ReviewAlert[] = [];

let reviewPoll = false;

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
            "</p><small>" +
            es(r.client_email) +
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

async function dashboard() {
  closePDF();
  const token = state.renderToken;
  const projects = await api<ProjectSummary[]>("/projects");
  if (token !== state.renderToken) return;
  state.projects = projects;
  let content =
    '<div class="page-head"><div><h1>Vos projets</h1><p>Organisez les échanges et les validations de chaque projet.</p></div>' +
    btn("new-project", "Nouveau projet", "plus", "primary") +
    '</div><div class="metrics" id="projectMetrics">' +
    dashboardMetrics() +
    '</div><div class="section-head"><h2>Tous les projets</h2><div class="row"><select id="projectFilter" aria-label="Filtrer les projets"><option value="all">Tous</option><option value="studio">Retour client</option><option value="client">En attente du client</option></select><div class="search">' +
    icon("search") +
    '<input id="projectSearch" placeholder="Rechercher un projet" aria-label="Rechercher"></div></div></div><div id="projectsList"></div>';
  shell(content, "<strong>Projets</strong>", "dashboard");
  renderProjects();
  $("#projectSearch").oninput = (e) =>
    renderProjects((e.target as HTMLInputElement).value);
  $("#projectFilter").onchange = () =>
    renderProjects($("#projectSearch").value);
}

function dashboardMetrics() {
  const projects = state.projects;
  return (
    [
      ["Projets", projects.length, "folder"],
      [
        "Documents partagés",
        projects.reduce((total, p) => total + p.documents, 0),
        "file",
      ],
      [
        "Remarques",
        projects.reduce((total, p) => total + p.comments, 0),
        "message",
      ],
    ] as const
  )
    .map(
      ([label, total, symbol]) =>
        '<div class="metric"><div class="row">' +
        icon(symbol) +
        "<small>" +
        label +
        '</small></div><div class="num">' +
        total +
        "</div></div>",
    )
    .join("");
}

async function refreshProjectView() {
  if (dialog.open || $(".phase.dragging")) return;
  const session = state.auth;
  const view = state.view;
  if (view === "dashboard") {
    const previous = state.projects;
    const projects = await api<ProjectSummary[]>("/projects");
    if (
      state.auth !== session ||
      state.view !== view ||
      state.projects !== previous ||
      dialog.open
    )
      return;
    if (JSON.stringify(projects) === JSON.stringify(previous)) return;
    state.projects = projects;
    $("#projectMetrics").innerHTML = dashboardMetrics();
    renderProjects($("#projectSearch").value);
  } else if (view === "project" && state.project) {
    const previous = state.project;
    const project = await api<Project>("/projects/" + previous.id);
    if (
      state.auth !== session ||
      state.view !== view ||
      state.project !== previous ||
      dialog.open ||
      $(".phase.dragging")
    )
      return;
    if (JSON.stringify(project) === JSON.stringify(previous)) return;
    state.project = project;
    renderProject();
  }
}

function renderProjects(q = "") {
  const filter = ($("#projectFilter") as HTMLSelectElement)?.value || "all";
  let projects = state.projects.filter((p) => {
    if (!(p.name + " " + p.email).toLowerCase().includes(q.toLowerCase()))
      return false;
    switch (filter) {
      case "studio":
        return reviewAlerts.some((r) => r.project_id === p.id);
      case "client":
        return p.awaiting_client > 0;
      default:
        return true;
    }
  });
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
            es(p.email) +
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
        q || filter !== "all" ? "Aucun résultat" : "Votre premier projet",
        q || filter !== "all"
          ? "Essayez une autre recherche."
          : "Créez un projet pour préparer ses phases et partager vos premiers PDF.",
        q || filter !== "all"
          ? ""
          : btn("new-project", "Créer un projet", "plus", "primary"),
      );
}

async function openProject(id: number) {
  closePDF();
  const token = state.renderToken;
  const project = await api<Project>("/projects/" + id);
  if (token !== state.renderToken) return;
  state.project = project;
  if (!isAdmin() && clientPage())
    history.replaceState(
      null,
      "",
      previewing() ? "/projet?preview=" + previewProject : "/projet",
    );
  renderProject();
}

function renderProject() {
  const p = state.project!,
    admin = isAdmin(),
    phases = p.phases;
  const docs = phases.reduce((total, f) => total + f.documents.length, 0);
  let content =
    '<div class="page-head"><div><div class="eyebrow">Projet</div><h1>' +
    es(p.name) +
    "</h1><p>" +
    es(p.email) +
    " · " +
    count(docs, "document") +
    "</p>" +
    (admin
      ? "<p>" +
        (p.access_enabled ? "Accès client actif" : "Accès client verrouillé") +
        "</p>"
      : "") +
    '</div><div class="row">' +
    (admin
      ? btn(
          "share",
          p.access_enabled
            ? "Voir le lien de partage"
            : "Créer un lien de partage",
          "link",
        ) +
        (p.access_enabled
          ? '<a class="btn" target="_blank" rel="noopener" href="/projet?preview=' +
            p.id +
            '">' +
            icon("eye") +
            " Aperçu client</a>" +
            btn("revoke-access", "Verrouiller l’accès", "lock")
          : "") +
        btn("project-edit", "Paramètres", "settings")
      : "") +
    '</div></div><div class="section-head"><h2>' +
    (admin ? "Phases du projet" : "Documents partagés") +
    '</h2><div class="row">' +
    (admin
      ? btn("project-mail", "Envois d’e-mails", "mail") +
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
          "",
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
  if (admin) {
    for (const phase of document.querySelectorAll<HTMLElement>(
      ".phase[data-phase-id]",
    )) {
      phase.ondragover = (event) => {
        if (!event.dataTransfer?.types.includes("Files")) return;
        event.preventDefault();
        phase.classList.add("dragging");
      };
      phase.ondragleave = (event) => {
        if (!phase.contains(event.relatedTarget as Node))
          phase.classList.remove("dragging");
      };
      phase.ondrop = (event) => {
        event.preventDefault();
        phase.classList.remove("dragging");
        if (event.dataTransfer?.files.length)
          uploadModal(Number(phase.dataset.phaseId), event.dataTransfer.files);
      };
    }
  }
}

function phaseHTML(f: Phase) {
  return (
    '<section class="phase" data-phase-id="' +
    f.id +
    '"><div class="phase-head"><div class="phase-num">' +
    String(f.position).padStart(2, "0") +
    '</div><div class="phase-title"><h3>' +
    es(f.name) +
    " " +
    "</h3><small>" +
    count(f.documents.length, "document") +
    "</small></div>" +
    (isAdmin()
      ? btn(
          "upload",
          "Ajouter un PDF",
          "upload",
          "small",
          'data-id="' + f.id + '"',
        ) +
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
              pill(d.status) +
              (d.locked ? pill("locked") : "") +
              (isAdmin() && state.project!.access_enabled
                ? btn(
                    "notify-client",
                    "E-mail",
                    "mail",
                    d.email_sent ? "small orange" : "small",
                    'data-id="' +
                      d.id +
                      '"' +
                      (d.locked
                        ? ' disabled title="La relecture est terminée"'
                        : d.email_sent
                          ? ' title="Un e-mail a déjà été envoyé"'
                          : ""),
                  )
                : "") +
              (isAdmin()
                ? btn(
                    "doc-edit",
                    "",
                    "edit",
                    "icon",
                    'data-id="' +
                      d.id +
                      '" title="Modifier le document" aria-label="Modifier le document"',
                  )
                : "") +
              "</div>",
          )
          .join("") +
        "</div>"
      : '<div style="padding:0 18px 14px;color:var(--muted);font-size:12px">Aucun document partagé.</div>') +
    "</section>"
  );
}

async function newProject() {
  modal(
    "Créer un projet",
    form(
      field(
        "name",
        "Nom du projet",
        "",
        'required maxlength="160" placeholder="Ex. Appartement Wilson"',
      ) + field("email", "E-mail du client", "", 'required type="email"'),
      "Créer le projet",
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      let r = await api<Created>("/projects", "POST", v);
      dialog.close();
      await openProject(r.id);
    },
  );
}

function shareProject(access: { link: string }) {
  modal(
    "Partager le projet",
    '<div class="stack"><p>Ce lien privé reste valable jusqu’à ce que vous verrouilliez ou régénériez l’accès.</p><div class="eyebrow">Lien client</div><div class="linkbox" id="shareUrl">' +
      es(access.link) +
      "</div>" +
      btn("copy-link", "Copier le lien", "copy", "primary") +
      btn("regenerate-link", "Régénérer le lien", "refresh") +
      "</div>",
  );
}

function projectEdit() {
  let p = state.project!;
  modal(
    "Paramètres du projet",
    form(
      field("name", "Nom du projet", p.name, "required") +
        field("email", "E-mail du client", p.email, 'required type="email"') +
        btn("delete-project", "Supprimer le projet", "trash", "danger"),
    ),
    async (f) => {
      let v: Record<string, unknown> = Object.fromEntries(f);
      await api("/projects/" + p.id, "PATCH", v);
      dialog.close();
      await openProject(p.id);
      toast("Projet mis à jour.");
    },
  );
}

function manageClientAccess(regenerate: boolean) {
  const p = state.project!;
  const title = regenerate
    ? "Régénérer le lien de partage"
    : "Verrouiller l’accès client";
  modal(
    title,
    form(
      '<div class="access-warning"><div class="access-warning-icon">' +
        icon(regenerate ? "refresh" : "lock") +
        "</div><div><strong>" +
        es(p.name) +
        "</strong><p>" +
        es(p.email) +
        '</p></div></div><div class="warning"><strong>Tous les liens et sessions du client seront immédiatement invalidés.</strong><p>' +
        (regenerate
          ? "Un nouveau lien privé sera créé. Vous pourrez le transmettre au client."
          : "Le client perdra l’accès à son projet. Pour le rétablir, créez un nouveau lien de partage.") +
        "</p></div>",
      regenerate ? "Régénérer le lien" : "Verrouiller l’accès",
    ),
    async () => {
      const result = await api<{ link: string }>(
        "/projects/" +
          p.id +
          (regenerate ? "/regenerate-link" : "/revoke-access"),
        "POST",
        {},
      );
      dialog.close();
      await openProject(p.id);
      if (regenerate) shareProject(result);
      else toast("Accès client verrouillé.");
    },
  );
  const submit = dialog.querySelector<HTMLButtonElement>('[type="submit"]')!;
  submit.classList.add("warning-submit");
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
  const available = templates.filter(
    (name) => !p.phases.some((f) => f.name === name),
  );
  modal(
    "Ajouter une phase",
    form(
      '<label>Phase<select name="template">' +
        available
          .map(
            (name) =>
              '<option value="' + es(name) + '">' + es(name) + "</option>",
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

function uploadModal(id: number, dropped?: FileList) {
  const phase = state.project!.phases.find((f) => f.id === id);
  modal(
    "Ajouter un document",
    form(
      '<p class="muted">Phase : ' +
        es(phase?.name) +
        "</p>" +
        field("title", "Titre du document", "", 'required maxlength="180"') +
        '<label class="upload-zone">Déposer ou sélectionner un PDF<input type="file" name="file" accept="application/pdf,.pdf" required></label><small>50 Mo maximum.</small><progress id="uploadProgress" max="100" value="0" hidden></progress>',
      "Téléverser le PDF",
    ),
    async (data) => {
      const file = data.get("file");
      if (!(file instanceof File) || !file.size || file.size > 50 * 1024 * 1024)
        throw Error("Sélectionnez un PDF de 50 Mo maximum.");
      const progress = $("#uploadProgress") as HTMLProgressElement;
      const buttons = dialog.querySelectorAll<HTMLButtonElement>("button");
      const preventClose = (event: Event) => event.preventDefault();
      buttons.forEach((b) => (b.disabled = true));
      dialog.addEventListener("cancel", preventClose);
      progress.hidden = false;
      try {
        const result = await uploadPDF(
          "/phases/" + id + "/documents",
          data,
          (percent) => (progress.value = percent),
        );
        dialog.close();
        await openProject(state.project!.id);
        toast("PDF ajouté.");
        await openDoc(result.id);
      } finally {
        buttons.forEach((b) => (b.disabled = false));
        dialog.removeEventListener("cancel", preventClose);
      }
    },
  );
  const input = dialog.querySelector<HTMLInputElement>("input[type=file]")!;
  const zone = dialog.querySelector<HTMLElement>(".upload-zone")!;
  function select(files: FileList) {
    if (files.length !== 1) {
      toast("Sélectionnez un seul PDF.");
      return;
    }
    input.files = files;
  }
  if (dropped) select(dropped);
  zone.ondragover = (event) => event.preventDefault();
  zone.ondrop = (event) => {
    event.preventDefault();
    if (event.dataTransfer?.files.length) select(event.dataTransfer.files);
  };
}

function uploadPDF(
  url: string,
  payload: FormData,
  progress: (percent: number) => void,
): Promise<Created> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api" + url);
    request.setRequestHeader("X-CSRF-Token", state.auth!.csrf);
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) progress((event.loaded * 100) / event.total);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300)
        resolve(request.response);
      else
        reject(
          Object.assign(
            new Error(request.response?.error || "Téléversement impossible."),
            { status: request.status },
          ),
        );
    };
    request.onerror = () => reject(Error("Téléversement interrompu."));
    request.send(payload);
  });
}

function notificationHTML(notifications: Notification[]) {
  return notifications.length
    ? '<div class="stack">' +
        notifications
          .map(
            (x) =>
              '<div class="details"><div class="spread"><strong>' +
              es(x.document_name) +
              "</strong>" +
              pill(x.status) +
              "</div><p>" +
              (x.kind === "reminder" ? "Relance" : "Nouveau document") +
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
              "</div>",
          )
          .join("") +
        "</div>"
    : '<p class="muted">Aucun e-mail pour ce projet.</p>';
}

async function projectMailModal() {
  const project = state.project!;
  const notifications = await api<Notification[]>(
    "/projects/" + project.id + "/notifications",
  );
  if (state.project?.id !== project.id || state.view !== "project") return;
  modal(
    "Envois d’e-mails",
    '<div id="notificationHistory">' +
      notificationHTML(notifications) +
      "</div>",
  );
}

async function refreshProjectMail() {
  const panel = $("#notificationHistory");
  if (!dialog.open || !panel || !state.project) return;
  const notifications = await api<Notification[]>(
    "/projects/" + state.project.id + "/notifications",
  );
  if (!dialog.open || panel !== $("#notificationHistory")) return;
  const html = notificationHTML(notifications);
  if (panel.innerHTML !== html) panel.innerHTML = html;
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
          ? "Tous les PDF, relectures et l’accès client de ce projet seront supprimés."
          : phase
            ? empty
              ? "Cette phase sera supprimée du projet."
              : "La phase, tous ses PDF, commentaires et validations seront supprimés."
            : "Le PDF, ses remarques et ses validations seront supprimés.") +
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

export {
  dashboard,
  manageClientAccess,
  newProject,
  openProject,
  phaseModal,
  projectEdit,
  projectMailModal,
  purgeModal,
  refreshReviewAlerts,
  refreshProjectView,
  refreshProjectMail,
  renderProject,
  reviewAlertsModal,
  shareProject,
  uploadModal,
};
