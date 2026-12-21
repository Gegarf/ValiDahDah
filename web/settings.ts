import type { Settings } from "./types";
import {
  $,
  api,
  btn,
  date,
  dialog,
  endSession,
  es,
  field,
  form,
  icon,
  modal,
  portalName,
  setPortalName,
  shell,
  state,
  textarea,
  toast,
} from "./core";
import { closePDF } from "./viewer";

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
      endSession();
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

async function notifyModal(id: number) {
  modal(
    "Envoyer un e-mail au client",
    form(
      "<p>Destinataire : <strong>" +
        es(state.project?.email || "") +
        "</strong></p>" +
        '<label>Modèle<select name="kind"><option value="document">Nouveau document</option><option value="reminder">Relance de relecture</option></select></label><div class="info" id="mailPreview" aria-live="polite">Chargement de l’aperçu…</div>',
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
  const select = dialog.querySelector<HTMLSelectElement>(
    'select[name="kind"]',
  )!;
  const preview = $("#mailPreview");
  const submit = dialog.querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  )!;
  const refresh = async () => {
    const kind = select.value;
    submit.disabled = true;
    try {
      const result = await api<{ subject: string; body: string }>(
        "/documents/" + id + "/email-preview?kind=" + kind,
      );
      if (select.value === kind) {
        preview.innerHTML =
          "<strong>" +
          es(result.subject) +
          '</strong><p style="white-space:pre-wrap">' +
          es(result.body) +
          "</p>";
        submit.disabled = false;
      }
    } catch (e) {
      preview.textContent = (e as Error).message;
    }
  };
  select.onchange = () => void refresh();
  await refresh();
}

async function settings() {
  closePDF();
  const s = await api<Settings>("/settings");
  setPortalName(s.portal_name);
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
      (s.smtp_configured ? btn("smtp-test", "Tester SMTP", "check") : "") +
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

function smtpTestModal() {
  modal(
    "Tester SMTP",
    form(
      field(
        "email",
        "Destinataire du message de test",
        "",
        'type="email" required',
      ) +
        '<div class="info">Un e-mail de test sera envoyé à cette adresse.</div>',
      "Envoyer le test",
    ),
    async (data) => {
      await api("/settings/smtp/test", "POST", { email: data.get("email") });
      dialog.close();
      toast("Message de test accepté par le serveur SMTP.");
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
      endSession();
    }
  }
}

export {
  changeAdminPassword,
  changePortalName,
  emailTemplatesModal,
  notifyModal,
  refreshUpdatePanel,
  settings,
  smtpModal,
  smtpTestModal,
};
