import {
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
  isAdmin,
  previewProject,
  previewing,
  setSessionEnded,
  state,
  toast,
} from "./core";
import type { Auth, Created, Project } from "./types";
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
  revisionHistory,
  selectComment,
  studioReviewModal,
  unsent,
  updateCommentDivider,
} from "./viewer";
import {
  changeAdminPassword,
  changePortalName,
  emailTemplatesModal,
  notifyModal,
  refreshUpdatePanel,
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
      await manageClientAccess(true, el);
      break;
    case "revoke-access":
      await manageClientAccess(false, el);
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

setInterval(() => {
  if (state.view === "settings") refreshUpdatePanel();
  void refreshReviewAlerts();
}, 5000);

setInterval(() => {
  if (state.view === "viewer" && !state.draft && !unsent() && !dialog.open)
    reloadDoc().catch((e) => {
      if ((e as { status?: number }).status === 401) {
        endSession();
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
