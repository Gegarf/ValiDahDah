import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs/promises";
const BASE = process.env.TEST_URL || "http://127.0.0.1:18080";
const { p, d, adminPassword, clientPassword } = JSON.parse(
  await fs.readFile(
    process.env.TEST_FIXTURE || "/tmp/validah-fixture.json",
    "utf8",
  ),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
  args: ["--no-sandbox"],
});
try {
  const a = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  a.on("pageerror", (e) => console.error("UI erreur:", e.message));
  a.on("console", (m) => {
    if (m.type() === "error") console.error("UI console:", m.text());
  });
  await a.goto(BASE);
  await a.locator("input[name=password]").fill(adminPassword);
  await a.getByRole("button", { name: "Accéder" }).click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  await a.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-dashboard.png",
  });
  await a.getByRole("button", { name: "Nouveau projet", exact: true }).click();
  await a.locator("dialog input[name=name]").fill("Projet navigateur");
  await a.locator("dialog input[name=client]").fill("Client interface");
  await a
    .locator("dialog input[name=email]")
    .fill("client-interface@example.com");
  await a.getByRole("button", { name: "Créer le projet", exact: true }).click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  await a
    .getByRole("button", { name: "Réinitialiser le mot de passe", exact: true })
    .click();
  await a
    .getByRole("heading", { name: "Réinitialiser le mot de passe client" })
    .waitFor();
  const newPassword = await a
    .locator("dialog input[name=password]")
    .inputValue();
  await a
    .getByRole("button", { name: "Réinitialiser le mot de passe", exact: true })
    .last()
    .click();
  await a.getByRole("heading", { name: "Partager le projet" }).waitFor();
  if ((await a.locator("#sharePassword").innerText()) !== newPassword)
    throw Error("Mot de passe de partage incorrect");
  await a.getByRole("button", { name: "Fermer", exact: true }).click();
  await a
    .getByRole("button", { name: "Ajouter un PDF", exact: true })
    .first()
    .click();
  await a.locator("dialog input[name=title]").fill("Plan UI");
  const { samplePDF } = await import("./smoke.mjs");
  await a.locator("dialog input[name=file]").setInputFiles({
    name: "plan.pdf",
    mimeType: "application/pdf",
    buffer: samplePDF(),
  });
  await a
    .getByRole("button", { name: "Téléverser le PDF", exact: true })
    .click();
  await a.locator("canvas.page-canvas").waitFor();
  await a
    .getByRole("button", { name: "Verrouiller et sauvegarder", exact: true })
    .click();
  await a.getByRole("button", { name: "Déverrouiller", exact: true }).waitFor();
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 950 },
  });
  const c = await ctx.newPage();
  c.on("pageerror", (e) => console.error("Client UI erreur:", e.message));
  c.on("console", (m) => {
    if (m.type() === "error") console.error("Client UI console:", m.text());
  });
  await c.goto(BASE + "/p/" + p.slug + "?document=" + d.id);
  await c.locator("input[name=name]").fill("Client navigateur");
  await c.locator("input[name=password]").fill(clientPassword);
  await c.getByRole("button", { name: "Accéder" }).click();
  await c
    .locator("canvas.page-canvas")
    .waitFor({ timeout: 10000 })
    .catch(async (e) => {
      console.error(await c.locator("body").innerText());
      await c.screenshot({
        path:
          (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-browser-error.png",
      });
      throw e;
    });
  await c.getByRole("button", { name: "Page suivante" }).click();
  await c.locator('canvas[aria-label="Page 2 du document PDF"]').waitFor();
  await c.waitForTimeout(500);
  await c.locator("canvas").click({ position: { x: 120, y: 140 } });
  await c
    .locator("#commentBody")
    .fill("Remarque créée depuis le navigateur sur la deuxième page.");
  await c.getByRole("button", { name: "Ajouter", exact: true }).click();
  await c
    .getByText("Remarque créée depuis le navigateur sur la deuxième page.", {
      exact: true,
    })
    .waitFor();
  await c.getByRole("button", { name: "Remarque générale" }).click();
  await c.locator("#commentBody").fill("Avis sur le dossier");
  await c.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-viewer.png",
  });
  await c
    .getByRole("button", { name: "Valider la relecture", exact: true })
    .click();
  await c.getByLabel("Demander des modifications", { exact: true }).check();
  await c
    .locator("dialog textarea[name=note]")
    .fill("Un ajustement général est nécessaire.");
  await c.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-v02-decision.png",
  });
  await c
    .getByRole("button", { name: "Envoyer la demande", exact: true })
    .click();
  await c
    .getByText("Demande de modifications enregistrée.", { exact: true })
    .waitFor();
  await c.reload();
  const general = c
    .locator(".comment-card")
    .filter({ hasText: "Avis sur le dossier" });
  await general.getByRole("button", { name: "Modifier" }).click();
  await c.locator("#commentBody").fill("Avis corrigé");
  await c.getByRole("button", { name: "Appliquer" }).click();
  await c.getByRole("button", { name: "Valider la relecture" }).click();
  await c.getByLabel("Valider le document", { exact: true }).check();
  await c.getByRole("button", { name: "Confirmer la validation" }).click();
  await c.getByText("Validation enregistrée.", { exact: true }).waitFor();
  await a.goto(BASE);
  await a.locator('.proj[data-id="' + p.id + '"]').click();
  const target = a.locator(".doc-row").filter({ hasText: "Plans à réviser" });
  await target.click();
  await a.locator("canvas.page-canvas").waitFor();
  await a
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .waitFor();
  await a.getByRole("button", { name: "Verrouiller et sauvegarder" }).click();
  await a.getByRole("button", { name: "Déverrouiller" }).waitFor();
  await c.reload();
  await c
    .getByRole("heading", { name: "Aucun document à réviser", exact: true })
    .waitFor();
  await a.getByRole("button", { name: "Déverrouiller" }).click();
  await a.getByRole("button", { name: "Verrouiller et sauvegarder" }).waitFor();
  await c.reload();
  await c
    .locator(".comment-card")
    .filter({ hasText: "Avis corrigé" })
    .waitFor();
  await a.getByRole("button", { name: "Retour au projet" }).click();
  await a.locator(".nav-btn[data-action=settings]").click();
  await a.getByRole("heading", { name: "Mises à jour", exact: true }).waitFor();
  await a.getByText("Installation demandée", { exact: true }).waitFor();
  if (
    !(await a
      .getByRole("button", { name: "Installer la dernière version" })
      .isDisabled())
  )
    throw Error("Mise à jour déjà demandée devrait rester désactivée");
  await a.getByRole("heading", { name: "Sauvegardes", exact: true }).waitFor();
  await a
    .getByRole("button", {
      name: "Modifier le mot de passe administrateur",
      exact: true,
    })
    .click();
  await a.locator("dialog input[name=current_password]").fill(adminPassword);
  const newAdmin = "Admin-Browser-Test-2026!";
  await a.locator("dialog input[name=password]").fill(newAdmin);
  await a.locator("dialog input[name=confirm_password]").fill(newAdmin);
  await a
    .getByRole("button", { name: "Modifier le mot de passe", exact: true })
    .click();
  await a
    .getByText("Mot de passe administrateur modifié. Reconnectez-vous.", {
      exact: true,
    })
    .waitFor();
  await a.locator("#loginForm input[name=password]").fill(newAdmin);
  await a.getByRole("button", { name: "Accéder" }).click();
  await a.getByRole("heading", { name: "Vos projets" }).waitFor();
  await a.locator(".nav-btn[data-action=settings]").click();
  await a
    .getByRole("heading", { name: "Compte administrateur", exact: true })
    .waitFor();
  await a.screenshot({
    path: (process.env.TEST_ARTIFACTS || "/tmp") + "/validah-go-settings.png",
  });
  console.log("Changement administrateur dans le navigateur : OK");
  console.log(
    "Tests navigateur : OK (connexion admin/client, création projet, reset mot de passe, upload, verrouillage, PDF multipage, marqueur, demande de modifications et nouvelle validation, masquage des phases traitées)",
  );
} finally {
  await browser.close();
}
