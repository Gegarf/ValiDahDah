import type {
  Audit,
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
  textarea,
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
    if (changed && state.view === "dashboard" && $("#projectsList")) {
      const current = await api<ProjectSummary[]>("/projects");
      if (state.auth === session && state.view === "dashboard") {
        state.projects = current;
        renderProjects($("#projectSearch").value);
      }
    }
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
    '</div><div class="section-head"><h2>Tous les projets</h2><div class="row"><select id="projectFilter" aria-label="Filtrer les projets"><option value="all">Tous</option><option value="studio">À traiter par le studio</option><option value="client">En attente du client</option><option value="active">Actifs</option><option value="archived">Archives</option></select><div class="search">' +
    icon("search") +
    '<input id="projectSearch" placeholder="Rechercher un projet" aria-label="Rechercher"></div></div></div><div id="projectsList"></div>';
  shell(content, "<strong>Projets</strong>", "dashboard");
  renderProjects();
  $("#projectSearch").oninput = (e) =>
    renderProjects((e.target as HTMLInputElement).value);
  $("#projectFilter").onchange = () =>
    renderProjects($("#projectSearch").value);
}

function renderProjects(q = "") {
  const filter = ($("#projectFilter") as HTMLSelectElement)?.value || "all";
  let projects = state.projects.filter((p) => {
    if (!(p.name + " " + p.client).toLowerCase().includes(q.toLowerCase()))
      return false;
    switch (filter) {
      case "studio":
        return reviewAlerts.some((r) => r.project_id === p.id);
      case "client":
        return p.awaiting_client > 0;
      case "active":
        return !p.archived;
      case "archived":
        return !!p.archived;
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
  state.project = await api<Project>("/projects/" + id);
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
          ? btn(
              "share",
              "Créer un lien de partage",
              "link",
              "",
              'title="Les liens existants restent valides"',
            ) +
            '<a class="btn" target="_blank" rel="noopener" href="/projet?preview=' +
            p.id +
            '">' +
            icon("eye") +
            " Aperçu client</a>" +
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
  if (admin && !p.archived) {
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
          uploadModal(
            Number(phase.dataset.phaseId),
            false,
            event.dataTransfer.files,
          );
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

function uploadModal(id: number, revision = false, dropped?: FileList) {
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
        '<label class="upload-zone">Déposer ou sélectionner ' +
        (revision ? "un PDF" : "des PDF") +
        '<input type="file" name="file" accept="application/pdf,.pdf" required ' +
        (revision ? "" : "multiple") +
        '></label><small>100 Mo maximum par PDF. Pour plusieurs fichiers, chaque titre est repris du nom du fichier.</small><progress id="uploadProgress" max="100" value="0" hidden></progress><div id="uploadStatus" role="status"></div><div class="info">' +
        icon("mail") +
        " Vous pourrez prévenir le client depuis le document.</div>",
      "Téléverser le PDF",
    ),
    async (d, f) => {
      const input = f.querySelector<HTMLInputElement>("input[name=file]")!;
      const files = Array.from(input.files || []);
      if (
        !files.length ||
        (revision && files.length !== 1) ||
        files.some((file) => !file.size || file.size > 100 * 1024 * 1024)
      )
        throw Error("Sélectionnez des PDF de 100 Mo maximum chacun.");
      const progress = $("#uploadProgress") as HTMLProgressElement;
      const status = $("#uploadStatus");
      const submit = f.querySelector<HTMLButtonElement>("[type=submit]")!;
      const created: Created[] = [];
      const closeButtons = dialog.querySelectorAll<HTMLButtonElement>(
        'button[data-action="close-dialog"]',
      );
      const preventClose = (event: Event) => event.preventDefault();
      closeButtons.forEach((button) => {
        button.disabled = true;
      });
      dialog.addEventListener("cancel", preventClose);
      progress.hidden = false;
      input.disabled = true;
      submit.textContent = "Téléversement…";
      try {
        for (const [index, file] of files.entries()) {
          const payload = new FormData();
          payload.append("file", file);
          if (!revision && files.length === 1)
            payload.append("title", String(d.get("title") || ""));
          status.textContent =
            index + 1 + "/" + files.length + " — " + file.name;
          const result = await uploadPDF(
            revision
              ? "/documents/" + id + "/revisions"
              : "/phases/" + id + "/documents",
            payload,
            (percent) => {
              progress.value = ((index + percent / 100) * 100) / files.length;
            },
          );
          created.push(result);
          // Retrying after a partial failure only uploads the remaining files.
          const remaining = new DataTransfer();
          for (const pending of files.slice(index + 1))
            remaining.items.add(pending);
          input.files = remaining.files;
          progress.value = ((index + 1) * 100) / files.length;
        }
        dialog.close();
        await openProject(state.project!.id);
        toast(count(created.length, "PDF ajouté", "PDF ajoutés") + ".");
        if (created.length === 1) await openDoc(created[0].id);
      } finally {
        closeButtons.forEach((button) => {
          button.disabled = false;
        });
        dialog.removeEventListener("cancel", preventClose);
        input.disabled = false;
        submit.textContent = "Téléverser le PDF";
        if (created.length && created.length !== files.length)
          status.textContent =
            count(created.length, "PDF ajouté", "PDF ajoutés") +
            ". Réessayez les fichiers restants.";
      }
    },
  );
  const zone = dialog.querySelector<HTMLElement>(".upload-zone")!;
  const input = zone.querySelector<HTMLInputElement>("input")!;
  if (dropped) input.files = dropped;
  zone.ondragover = (event) => {
    event.preventDefault();
    zone.classList.add("dragging");
  };
  zone.ondragleave = () => zone.classList.remove("dragging");
  zone.ondrop = (event) => {
    event.preventDefault();
    zone.classList.remove("dragging");
    if (input.disabled || !event.dataTransfer?.files.length) return;
    if (revision && event.dataTransfer.files.length !== 1) {
      toast("Déposez un seul PDF pour une révision.");
      return;
    }
    input.files = event.dataTransfer.files;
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

export {
  auditModal,
  dashboard,
  manageClientAccess,
  newProject,
  openProject,
  phaseModal,
  projectEdit,
  projectMailModal,
  purgeModal,
  refreshReviewAlerts,
  renderProject,
  reviewAlertsModal,
  shareProject,
  uploadModal,
};
