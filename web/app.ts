import {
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
} from "./projects";
import {
  $,
  api,
  app,
  brand,
  clientPage,
  copy,
  dialog,
  endSession,
  icon,
  es,
  studioName,
  setPortalName,
  setStudioName,
  field,
  isAdmin,
  previewProject,
  previewing,
  setSessionEnded,
  state,
  toast,
} from "./core";
import type { Auth, Created, Project, Settings } from "./types";
import {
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
  selectComment,
  setZoom,
  unsent,
  updateCommentDivider,
} from "./viewer";
import {
  changeAdminPassword,
  changeIdentity,
  emailTemplatesModal,
  notifyModal,
  checkVersion,
  importDataModal,
  settings,
  smtpModal,
  smtpTestModal,
} from "./settings";

function loginPage(initial = false) {
  void refreshReviewAlerts();
  state.view = "login";
  if (clientPage()) {
    app.innerHTML =
      '<div class="login"><div class="login-left">' +
      brand() +
      '<section class="login-form"><div class="eyebrow">Votre espace projet</div><h1>Accès au projet</h1><p>Votre lien a été révoqué ou votre session est terminée. Ouvrez votre lien privé reçu par e-mail ou demandez-en un nouveau à ' +
      es(studioName || "l’administrateur du portail") +
      ".</p></section></div></div>";
    return;
  }
  app.innerHTML =
    '<div class="login"><div class="login-left">' +
    brand() +
    '<section class="login-form"><div class="eyebrow">' +
    "Espace administration" +
    "</div><h1>" +
    (initial
      ? "Configurer le portail."
      : studioName
        ? "Bienvenue à " + es(studioName) + "."
        : "Connexion au portail.") +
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
    "</button></form></section><small>" +
    (studioName ? "© " + es(studioName) + " · " : "") +
    'Accès réservé</small></div><aside class="login-art"><div class="geometry"></div><div class="art-block"><div class="eyebrow" style="color:#a1732c;margin-bottom:16px">Relecture de projet</div><h2>Chaque détail compte.</h2><p>Un espace dédié aux échanges autour de vos documents, de l’esquisse à la réception.</p></div></aside></div>';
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

function identitySetupPage() {
  state.view = "setup-identity";
  app.innerHTML =
    '<div class="login"><div class="login-left">' +
    brand() +
    '<section class="login-form"><div class="eyebrow">Configuration initiale</div>' +
    "<h1>Personnalisez votre portail.</h1><p>Choisissez le nom affiché du portail et celui de votre organisation.</p>" +
    '<form class="form" id="loginForm">' +
    field(
      "portal_name",
      "Nom du portail",
      "",
      'required maxlength="80" autocomplete="off"',
    ) +
    field(
      "studio_name",
      "Nom de l’organisation",
      "",
      'required maxlength="160" autocomplete="organization"',
    ) +
    '<div class="error"></div><button class="btn primary" type="submit">Terminer la configuration ' +
    icon("chevron") +
    '</button></form></section><small>Accès réservé</small></div><aside class="login-art"><div class="geometry"></div><div class="art-block"><h2>Chaque détail compte.</h2><p>Un portail de relecture à votre image.</p></div></aside></div>';
  $("#loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const button = form.querySelector("button")!;
    button.disabled = true;
    try {
      await api(
        "/settings/identity",
        "PATCH",
        Object.fromEntries(new FormData(form)),
      );
      await start();
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        endSession();
        return;
      }
      form.querySelector(".error")!.textContent = (e as Error).message;
      button.disabled = false;
    }
  };
}

async function start() {
  if (clientPage()) {
    if (
      (state.auth?.role !== "client" && !previewing()) ||
      new URLSearchParams(location.search).has("access")
    ) {
      state.auth = null;
      loginPage();
      return;
    }
    const p = await api<Project>(
      "/projects/" + (previewing() ? previewProject : state.auth!.project_id),
    );
    state.project = p;
    const doc = Number(new URLSearchParams(location.search).get("document"));
    if (doc && p.phases.some((f) => f.documents.some((d) => d.id === doc)))
      await openDoc(doc);
    else renderProject();
  } else if (isAdmin()) {
    const identity = await api<Settings>("/settings");
    setPortalName(identity.portal_name);
    setStudioName(identity.studio_name);
    if (!identity.portal_name || !identity.studio_name) {
      identitySetupPage();
      return;
    }
    document.title = identity.portal_name + " — " + identity.studio_name;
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
      await openProject(
        previewing() ? previewProject : state.auth!.project_id!,
      );
      break;
    case "logout":
      await api("/logout", "POST", {});
      endSession();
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
      manageClientAccess(true);
      break;
    case "revoke-access":
      manageClientAccess(false);
      break;
    case "leave-preview":
      location.href = "/";
      break;
    case "share": {
      const p = state.project!;
      const result = await api<{ link: string }>(
        "/projects/" + p.id + "/share-link",
        "POST",
        {},
      );
      if (state.project?.id === p.id && state.view === "project") {
        await openProject(p.id);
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
    case "open-doc":
      await openDoc(id);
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
    case "email-templates":
      await emailTemplatesModal();
      break;
    case "notify-client":
      await notifyModal(id);
      break;
    case "smtp-settings":
      await smtpModal();
      break;
    case "smtp-test":
      smtpTestModal();
      break;
    case "admin-password":
      changeAdminPassword();
      break;
    case "identity":
      changeIdentity();
      break;
    case "check-version":
      await checkVersion();
      break;
    case "import-data":
      importDataModal();
      break;
    case "prev-page":
      await goPage(state.page - 1);
      break;
    case "next-page":
      await goPage(state.page + 1);
      break;
    case "zoom-in":
      await setZoom(state.zoom + 0.25);
      break;
    case "zoom-out":
      await setZoom(state.zoom - 0.25);
      break;
    case "fit":
      await setZoom(1);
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
        '[data-action="finish-review"]',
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
    case "doc-edit":
      await documentEdit(id);
      break;
    case "delete-document":
      purgeModal("document");
      break;
    case "finish-review":
      decisionModal();
      break;
  }
}

setSessionEnded(() => {
  closePDF();
  loginPage();
});

document.addEventListener("click", (e) => {
  let el = (e.target as HTMLElement).closest<
    HTMLElement & { disabled?: boolean }
  >("[data-action]");
  if (!el || el.disabled) return;
  e.preventDefault();
  e.stopPropagation();
  action(el).catch((e) => {
    if ((e as { status?: number }).status === 401) {
      endSession();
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

let refreshing = false;
setInterval(async () => {
  if (refreshing || !state.auth || state.view === "setup-identity") return;
  refreshing = true;
  const session = state.auth;
  try {
    await refreshReviewAlerts();
    if (session !== state.auth) return;
    else if (
      state.view === "viewer" &&
      !state.draft &&
      !unsent() &&
      !dialog.open
    )
      await reloadDoc();
    else if (state.view === "project" && dialog.open)
      await refreshProjectMail();
    else if (state.view === "project" || state.view === "dashboard")
      await refreshProjectView();
  } catch (e) {
    if (session !== state.auth) return;
    const status = (e as { status?: number }).status;
    if (status === 401) {
      endSession();
      toast("Votre session a expiré. Reconnectez-vous.");
    } else if (status === 404 && state.view === "viewer" && state.project) {
      await openProject(state.project.id).catch(() => {});
    }
  } finally {
    refreshing = false;
  }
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
