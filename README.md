# ValiDahDah v0.5.0 — Go + TypeScript

Portail temporaire de relecture et de validation PDF de DahDah Studio. Les preuves de validation peuvent être téléchargées et classées localement, puis les données du portail supprimées. Backend Go, frontend TypeScript/Vite, lecteur PDF.js, SQLite intégré. **Un exécutable autonome Linux, sans Docker, sans Node.js, sans compilateur ni serveur SQL sur le serveur de production.** Node.js et Go servent uniquement au développement et à la compilation sur GitHub Actions.

Les styles, logo et écrans existants sont conservés. Les polices Europa/Report sont chargées via les kits Adobe de l'agence (polices de secours en cas d'indisponibilité).

## 1. Essai immédiat avec le binaire fourni

Sur Linux 64 bits, décompressez l'archive des exécutables. Choisissez `validahdah-linux-amd64` pour x86-64 ou `validahdah-linux-arm64` pour ARM 64 bits (vérifiez avec `uname -m`).

```bash
sha256sum -c SHA256SUMS
cp .env.example .env
# Facultatif : modifiez .env pour personnaliser l’adresse ou le mot de passe.
chmod +x validahdah-linux-amd64
./validahdah-linux-amd64
```

Ouvrez **http://localhost:8088**. Le mot de passe administrateur initial est `ValiDahDah!!`. Le serveur écoute par défaut sur localhost : changez le mot de passe dans Paramètres avant d’autoriser des connexions extérieures. Pour un accès depuis un autre poste, configurez ensuite HOST=0.0.0.0 et PUBLIC_URL avec l’adresse IP et le port, puis redémarrez. Le port 8088 et l'adresse d'écoute sont configurables dans .env. Si WordPress ou une ancienne installation utilise déjà ce port, choisissez un autre port.

Les PDF et SQLite sont créés dans `data/`, distincts de l'exécutable. Pour arrêter un processus de développement, utilisez Ctrl+C. Dans ce mode autonome, le superviseur de mises à jour et la copie technique avant mise à jour ne sont pas actifs. Le binaire contient une commande de sauvegarde manuelle (`./validahdah-linux-amd64 backup /chemin/backup.tar.gz`).

Ne publiez jamais des dossiers clients réels en HTTP non chiffré sur Internet. Pour la production, préférez la procédure systemd ci-dessous.

## 2. Développer avec VS Code / Codex

Prérequis de développement : Node.js 24 et Go 1.26.12 (version de compilation testée), Git. Ouvrez le dossier source dans VS Code, installez les extensions recommandées (Go, Codex, Prettier), puis :

```bash
npm ci
cp .env.example .env
# ADMIN_PASSWORD est facultatif : par défaut ValiDahDah!! ; configurez SMTP si nécessaire.
npm run build:web
CGO_ENABLED=0 go build -buildvcs=false -trimpath -o bin/validahdah .
./bin/validahdah
```

Le build embarque l'interface et ses ressources dans le binaire. Après changement du frontend : reconstruire avec `npm run build:web`, puis compiler Go. `npm run build` effectue les deux étapes (sur Linux avec Go installé). `npm run dev` reconstruit puis lance la source Go pour un essai; relancez après modification. Le port reste 8088. Pour développer sur Windows, conservez VS Code/Go/Node ; les scripts de déploiement fournis sont réservés au serveur Linux.

```bash
npm run typecheck
go vet -buildvcs=false ./...
CGO_ENABLED=0 go test -buildvcs=false ./...
npm test
npx playwright install chromium
npm run test:browser
npm run test:supervisor
```

Les tests démarrent un serveur isolé, utilisent des documents fictifs et une base temporaire, testent les autorisations, les deux types de décision et la sauvegarde. Aucun test ne touche le serveur réel. Pour modifier ce projet, suivez `AGENTS.md`.

## 3. Publier sur GitHub

Créez un dépôt GitHub public, par exemple `VOTRE-COMPTE/validahdah`. Publiez le contenu du dossier source, pas les binaires locaux ni les fichiers de données.

```bash
git init -b main
git add .
git commit -m "ValiDahDah 0.5.0 - Révisions et validation"
git remote add origin https://github.com/VOTRE-COMPTE/validahdah.git
git push -u origin main
```

GitHub Actions teste chaque modification de main et chaque pull request. **Un push sur main ne déploie rien en production.** Pour publier une version stable :

```bash
git tag v0.5.0
git push origin v0.5.0
```

Le workflow vérifie les versions, compile les exécutables Linux x86-64 et ARM64 (CGO désactivé), génère les empreintes SHA-256 et publie automatiquement une GitHub Release stable (avec notes générées). Elle contient :

- `validahdah-linux-amd64`
- `validahdah-linux-arm64`
- `validahdah-install.tar.gz` (scripts et guide)
- `SHA256SUMS`

Attendez le succès du workflow. Pour une nouvelle version, modifiez le numéro dans package.json (et le défaut `version` dans main.go pour les tests locaux), mettez à jour package-lock.json avec `npm install --package-lock-only`, créez un nouveau tag vX.Y.Z. Ne réutilisez jamais un numéro de version publié. Protégez vos identifiants GitHub et la création des tags. Le superviseur ne prend en charge que les publications publiques stables, jamais les préversions ni les commits de développement.

Laissez .env, données et sauvegardes hors dépôt (.gitignore les exclut). Choisissez votre licence de code avant publication si vous souhaitez autoriser la redistribution. Les licences tierces sont incluses; le logo et les polices commerciales restent soumis à leurs droits propres.

## 4. Installation supervisée sur Linux

Prérequis du serveur : Linux avec systemd, curl, jq, sha256sum, flock, runuser, useradd, ss (iproute2), accès HTTPS à GitHub. Par exemple sur Debian/Ubuntu, installez `curl jq ca-certificates iproute2` si nécessaire; Git seulement si vous récupérez les scripts par clone. **Pas de Docker, pas de Go, pas de Node.js à installer sur le serveur.**

Une fois la première GitHub Release publique disponible, récupérez le dépôt (ou l'archive installateur vérifiée par SHA256SUMS) :

```bash
git clone https://github.com/VOTRE-COMPTE/validahdah.git
cd validahdah
sudo bash deploy/install.sh VOTRE-COMPTE/validahdah 8088
```

L'installateur vérifie l'architecture et la présence de la publication, propose un mot de passe administrateur personnalisé (Entrée pour utiliser le mot de passe intégré) et demande l'URL publique, crée un utilisateur système dédié, installe les unités systemd, télécharge et vérifie le binaire puis démarre le portail. Le service écoute par défaut sur localhost, notamment pour un proxy inverse sur le même serveur. Vous pouvez préciser cette adresse explicitement :

```bash
sudo bash deploy/install.sh VOTRE-COMPTE/validahdah 8088 127.0.0.1
```

L'installateur vérifie aussi la disponibilité du port. Sur une installation déjà configurée, relancez la commande avec le même dépôt pour mettre à niveau le superviseur et le service en conservant app.env, deploy.conf et les données. Il contrôle ensuite le démarrage du portail. Pour une URL ou une écoute réseau, fournissez un mot de passe personnalisé : le binaire refuse également de démarrer avec le mot de passe initial si ces paramètres exposent le portail.

Pour votre futur domaine vali.dahdahstudio.com : paramétrez DNS, HTTPS et virtual host distinct de WordPress vers http://127.0.0.1:8088; choisissez PUBLIC_URL=https://vali.dahdahstudio.com et SECURE_COOKIE=1. L'installateur ne modifie pas la configuration WordPress, DNS ou TLS. Les liens clients utilisent des cookies Secure et nécessitent HTTPS (localhost fonctionne pour les essais). Excluez les chemins `/r/` des journaux d’accès du proxy inverse, ou masquez le secret dans ces journaux. Autorisez les uploads jusqu'à au moins 105 Mio et prévoyez un délai de requête adapté dans le proxy.

Les fichiers sont isolés ainsi :

| Chemin | Usage |
|---|---|
| /opt/validahdah-go/releases/vX.Y.Z/validahdah | Exécutables immuables détenus par root |
| /opt/validahdah-go/current | Lien atomique vers la version en cours |
| /etc/validahdah-go/app.env | Configuration privée de service (root) |
| /etc/validahdah-go/deploy.conf | Dépôt de confiance, architecture, port, conservation |
| /var/lib/validahdah-go | Base et PDF privés détenus par le service |
| /var/lib/validahdah-go-control | État non secret, écrit par le superviseur root |
| /var/backups/validahdah-go | Copies techniques avant mise à jour |

**Première connexion :** le mot de passe initial intégré est `ValiDahDah!!` si ADMIN_PASSWORD est absent/vide. Depuis un ordinateur distant, utilisez un tunnel SSH (par exemple `ssh -L 8088:127.0.0.1:8088 utilisateur@serveur`) pour vous connecter à http://localhost:8088. Changez immédiatement le mot de passe avant de rendre le portail accessible via le proxy public ou le réseau. Le mot de passe initial n'est appliqué qu'à une nouvelle base : aucune mise à jour ne réinitialise un compte existant.

Unités : `validahdah-go.service` et `validahdah-go-maintenance.timer`. Après premier démarrage, vous pouvez supprimer la ligne ADMIN_PASSWORD de app.env (et de .env en local) : le mot de passe est stocké **haché** dans la base. Les modifications de cette variable ne modifient jamais un compte existant.

## 5. Mettre à jour depuis ValiDahDah

Ouvrez **Paramètres > Mises à jour**. Toutes les dix minutes, le superviseur recherche la dernière GitHub Release stable. Vous pouvez déclencher une vérification immédiate. Si une version est disponible, ses notes, le numéro installé et le numéro stable sont affichés. L'installation est uniquement sur confirmation.

Le superviseur :
1. Vérifie le dépôt public configuré par root, refuse les versions inférieures.
2. Télécharge l'actif correspondant à l'architecture et SHA256SUMS via HTTPS.
3. Vérifie l'empreinte SHA-256 et le numéro de l'exécutable (sous le compte dédié).
4. Prend une sauvegarde complète de SQLite et des PDF avant toute bascule.
5. Bascule atomiquement le lien current et redémarre le service.
6. Contrôle le processus et l'en-tête de version de /health. Si l'installation échoue, tente de rétablir l'exécutable précédent et conserve la sauvegarde.

Le portail n'exécute jamais de commande du système et ne peut pas modifier le dépôt de confiance, les services, les binaires ni les fichiers du superviseur. Il écrit seulement des fichiers-signaux vides dans son répertoire de données. Le superviseur indépendant applique les opérations privilégiées. Les mises à jour du superviseur lui-même se font manuellement avec SSH. Les SHA-256 détectent les téléchargements corrompus ou non conformes à l'empreinte publiée; ce n'est pas une signature indépendante du compte GitHub.

Le retour automatique porte sur l'exécutable. **Il ne restaure pas automatiquement une base**, afin de ne pas perdre de nouvelles données créées entre le redémarrage et la détection d'un échec. À partir de la première utilisation en production, les évolutions du schéma devront rester rétrocompatibles. Une sauvegarde de la base et des PDF est conservée pour une restauration explicite si nécessaire.

Diagnostic :
```bash
sudo systemctl status validahdah-go.service
sudo journalctl -u validahdah-go.service -n 100 --no-pager
sudo journalctl -u validahdah-go-maintenance.service -n 100 --no-pager
sudo cat /var/lib/validahdah-go-control/status.json
```

En cas d'échec de la première installation, corrigez la cause et redemandez l'installation via SSH :
```bash
sudo -u validahdah-go touch /var/lib/validahdah-go/update-request
sudo systemctl start validahdah-go-maintenance.service
```

## 6. Administration et relecture

- À la création d’un projet, cochez les phases standard souhaitées (toutes sélectionnées par défaut) : Esquisse, Avant-projet, Projet, Administratif, Consultation des entreprises, Chantier, Réception. Les noms standard sont fixes. **Ajouter une phase** propose les phases manquantes ou archivées et permet aussi de créer une phase personnalisée. Le numéro de tri est proposé automatiquement. **Supprimer la phase** la retire définitivement du projet avec ses PDF et leurs relectures. Une phase vide peut être ajoutée à nouveau. Les phases précédemment archivées sont masquées de la liste et peuvent être rétablies depuis l’ajout de phase.
- **Paramètres > Identité du portail > Modifier le nom du portail** personnalise le nom du logiciel (1 à 80 caractères). Ce nom est mémorisé dans SQLite et apparaît dans les interfaces, le titre du navigateur et les sujets des notifications. Le nom initial est ValiDahDah.
- **Partager** crée un lien privé réutilisable pendant 30 jours. Le client ouvre directement son projet et peut revenir sur le même navigateur grâce au cookie de session, dont la durée est limitée à celle du lien. Seule l’empreinte SHA-256 du secret est enregistrée. **Couper l’accès** révoque tous les liens et sessions du projet et suspend ses notifications. **Régénérer le lien** rétablit l’accès avec un nouveau lien de 30 jours et invalide les anciens.
- **Paramètres > Compte administrateur > Modifier le mot de passe administrateur** : mot de passe actuel, nouveau mot de passe (12 à 256 caractères), confirmation. La modification révoque toutes les sessions d'administration, mais laisse les sessions client inchangées. Le nouveau mot de passe est haché et n'apparaît ni dans les journaux ni les historiques.
- Après dépôt d'un PDF (100 Mio, 5 000 pages maximum, non chiffré), une notification SMTP est mise en file. Chaque notification e-mail contient un nouveau lien privé valable 30 jours, qui ouvre directement le PDF. Les liens déjà transmis restent utilisables jusqu’à leur expiration ou révocation. Aucune connexion manuelle n'est nécessaire. Le client voit les PDF actifs, avec accès en lecture seule aux échanges pour les PDF verrouillés.
- Depuis un PDF actif, utilisez **Nouvelle révision** pour déposer le fichier suivant dans la même phase. Les anciennes révisions sont verrouillées et archivées, avec leurs PDF, commentaires et décisions. Le bouton **Révisions** permet au studio de les consulter. Chaque premier dépôt crée la révision 01.
- **PDF annoté** télécharge le PDF avec les repères natifs à leur emplacement sur les pages et une note « Échanges et décisions » sur la première page, contenant la discussion générale, les remarques et l'état de la relecture. Le fichier original reste intact et conserve son nombre de pages.
- **Exporter le projet** télécharge un ZIP avec les originaux, les PDF annotés et un inventaire JSON des échanges, décisions et actions du projet. Les secrets des liens privés, mots de passe, sessions et identifiants de navigateur sont exclus.
- Dans le lecteur, faites glisser la séparation entre le PDF et la discussion pour ajuster la largeur de la colonne (260 à 640 px, adaptée à l’écran). Cette préférence reste locale au navigateur.
- La colonne Discussion permet d'envoyer un commentaire général ou une remarque liée à un point précis du PDF. Les commentaires sont enregistrés immédiatement et la discussion s'actualise régulièrement. Le client peut modifier ou supprimer ses propres commentaires depuis le navigateur utilisé pour les publier tant que la relecture est ouverte et qu’aucun retour client n’est en attente. Le studio peut commenter, modifier et supprimer ses propres commentaires.
- **Valider la relecture** envoie le retour des commentaires au studio et suspend leur modification. Le client peut fermer la fenêtre de confirmation ou, après envoi, utiliser **Annuler mon retour** pour reprendre ses commentaires tant que le studio n’a pas verrouillé le PDF. Il peut ensuite envoyer un nouveau retour. Les envois et annulations restent dans la discussion.
- Un retour client déclenche une notification visuelle dans les écrans administrateur. La cloche affiche les retours en attente et permet d'ouvrir directement la relecture concernée. L'indicateur disparaît après annulation, verrouillage ou dépôt d'une nouvelle révision.
- **Valider et verrouiller** permet au studio d'envoyer une réponse globale au client. Elle apparaît dans la discussion et une notification e-mail est mise en file. Le verrouillage prend effet immédiatement. Le client peut toujours consulter les échanges et télécharger le PDF annoté, tandis que le studio prépare une nouvelle révision. Le studio peut déverrouiller le document si nécessaire.

Le portail sert aux échanges de relecture en cours. Conservez les PDF annotés et leurs échanges sur votre système de classement local, puis libérez les données du portail à votre convenance.

- Dans les paramètres d'un document, **Supprimer le document et ses révisions** efface toutes les versions du PDF, les remarques et les décisions associées. Le journal administratif du projet est conservé jusqu'à la suppression du projet.
- Dans les paramètres du projet, **Supprimer le projet** efface les PDF, révisions, remarques, décisions, notifications, phases, journal du projet et accès client. Le lien du projet cesse de fonctionner.

La suppression d’un projet, d’un document ou d’une phase contenant des PDF exige une confirmation par saisie de `SUPPRIMER`. Une phase vide exige une simple confirmation. L'export préalable est proposé dans la fenêtre de confirmation. Les fichiers sont supprimés après la transaction SQLite ; le nettoyage est repris automatiquement en cas d'interruption. Les archives de maintenance créées avant une suppression restent soumises à leur politique de conservation.

La traçabilité interne repose sur l’identité client enregistrée par le studio et le lien privé du projet; elle n'est pas une signature électronique certifiée. L'agence conserve le compte administrateur partagé et chaque projet conserve son accès client.

### Mot de passe administrateur oublié : récupération hors ligne

Si le mot de passe actuel est perdu et que vous avez accès SSH root, arrêtez le service et utilisez la commande intégrée. Le mot de passe est lu sur l'entrée standard, pas exposé comme argument :

```bash
sudo systemctl stop validahdah-go.service
read -rsp 'Nouveau mot de passe administrateur : ' PW; echo
printf '%s\n' "$PW" | sudo -u validahdah-go env DATA_DIR=/var/lib/validahdah-go /opt/validahdah-go/current/validahdah reset-admin
unset PW
sudo systemctl start validahdah-go.service
```

Les sessions administrateur sont révoquées; aucun accès client n'est modifié.

## 7. SMTP

Dans **Paramètres > E-mails > Configurer SMTP**, renseignez le serveur, le port, le mode STARTTLS ou TLS, l'identifiant, le mot de passe et l'expéditeur. Le mot de passe enregistré ne revient jamais dans l'interface. Laisser le champ mot de passe vide conserve la valeur existante. Les réglages sont pris en compte sans redémarrage. Le fichier privé `smtp.json` est enregistré dans le dossier de données et exclu des copies techniques. Les notifications restent en attente si SMTP est désactivé (serveur vide).

## 8. Copie technique avant mise à jour

Le superviseur crée et vérifie une copie technique de SQLite et des PDF avant chaque changement de version. Les copies expirent selon KEEP_BACKUP_DAYS dans deploy.conf. Le classement des projets se fait au moyen des exports PDF annotés et ZIP. Une restauration éventuelle se réalise sur le serveur, service arrêté, dans un répertoire vide, après vérification de l'archive.

## 9. Données

Le schéma SQLite initial est complet dès la création de `validahdah-go.sqlite3` (version interne 7). Chaque PDF possède son numéro de révision et son empreinte dès le dépôt. Les identifiants SQLite auto-incrémentés évitent de réutiliser les liens après une suppression. La discussion et les décisions sont enregistrées dans SQLite.

Cette version démarre avec un nouveau dossier de données. Les bases créées par les prototypes antérieurs sont refusées sans modification. Pour repartir sur une base de développement vierge en conservant les anciens essais, choisissez un autre dossier `DATA_DIR` dans `.env` (par exemple `DATA_DIR=data/nouveau`). Si une installation supervisée de test existe déjà, arrêtez le service et le timer de maintenance, puis mettez son ancien répertoire de données de côté avant de recréer un répertoire vide au même emplacement. Les redémarrages et restaurations d'une base du schéma actuel conservent les comptes et les données.

## 10. Structure et validation

```
main.go            serveur HTTP et CLI, interface embarquée
config.go          configuration
db.go / schema.sql SQLite + validation + transactions
auth.go            sessions, permissions et mots de passe
projects.go        projets, phases et journal
documents.go       PDF multipage, remarques et décisions
annotated.go       PDF annotés et discussion native
deletion.go        suppression confirmée et nettoyage des fichiers
export.go          export ZIP du projet
mail.go            file SMTP TLS
backup.go          création d’archive cohérente
settings.go        mises à jour, SMTP, notifications
web/               TypeScript strict, styles et Vite
public/assets/     logo et PDF.js
deploy/            installateur et superviseur systemd
tests/             tests API, navigateur et simulateur de maintenance
.github/workflows/ CI et GitHub Releases
AGENTS.md          consignes Codex
```

Tests de compilation Go et TypeScript, fichiers autonomes, API et navigateur Chromium (annotations, validations, révocation des liens et changement admin), intégrité SQLite, sauvegarde/restauration de test, téléchargement protégé, requêtes PDF par plages, simulateur du superviseur (SHA-256 et échec/retour arrière). Le serveur réel, les publications GitHub Releases, SMTP avec vos identifiants et systemd sur votre distribution restent à valider avant mise en production. Les polices Adobe nécessitent un service accessible et une autorisation du domaine.

## 11. Feuille de route

- **0.5** : fondations, révisions et historique, PDF annotés et preuves de validation à télécharger, suppression des données, installation, récupération après incident et confort de lecture.
- **0.6–0.9** : retours de l’agence sur de vrais parcours de test anonymisés, ergonomie sur tablette et ordinateur, contrôle de restauration sur un environnement séparé, qualification du proxy et du SMTP.
- **1.0** : première version stable après validation de ces parcours et de l'installation.
