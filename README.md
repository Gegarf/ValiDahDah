<div align="center">

# Vali

**Portail privé de relecture et de validation PDF**

[![Version](https://img.shields.io/badge/version-1.0.0-a1732c?style=flat-square)](https://github.com/Gegarf/Vali/releases/latest)
![Plateforme](https://img.shields.io/badge/Linux-amd64%20%7C%20arm64-020202?style=flat-square)
![Architecture](https://img.shields.io/badge/Go%20%2B%20SQLite-autonome-020202?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-Compose-020202?style=flat-square)

[Installation](#installation) · [Maintenance](#maintenance) · [Dernière version stable](https://github.com/Gegarf/Vali/releases/latest) · [Changelog](CHANGELOG.md)

</div>

---

## Fonctionnement

Vali centralise les échanges entre un studio et ses clients, du partage des documents à la validation définitive.

| Studio | Client |
| --- | --- |
| Organise les PDF par projet et par phase. | Accède aux documents par un lien privé réutilisable. |
| Envoie les e-mails et les relances. | Ajoute des remarques directement sur les pages du PDF. |
| Répond après le retour client et verrouille la relecture. | Valide définitivement le document avec un avis global facultatif. |
| Exporte les PDF annotés et le projet au format ZIP. | Consulte et télécharge les PDF après validation. |

**Documents** — PDF jusqu’à 50 Mo, annotations natives dans les exports, reprise de la page et du zoom.

**Personnalisation** — nom du portail, organisation, logo et modèles d’e-mails.

**Accès et notifications** — liens clients révocables, envoi à la demande via SMTP avec TLS et suivi des e-mails par document.

## Installation

Serveur Linux x86-64 ou ARM64 avec Docker Compose. Un proxy inverse HTTPS est nécessaire pour l’accès client en production.

### Installation Docker Compose

Récupérez le fichier [compose.yaml](compose.yaml) ([télécharger depuis la dernière release stable](https://github.com/Gegarf/Vali/releases/latest/download/compose.yaml)). L'image `ghcr.io/gegarf/vali:latest` est disponible pour Linux amd64 et arm64.

Lancez directement le service depuis le dossier contenant `compose.yaml`.

```bash
docker compose up -d --wait
```

Vous pouvez également importer le fichier Compose dans une interface de gestion Docker compatible. L'image est téléchargée automatiquement. Ouvrez `http://127.0.0.1:8088` pour initialiser le portail.

Les variables suivantes sont facultatives. Vous pouvez les renseigner dans un fichier `.env` ou dans votre interface de gestion Docker.

| Variable | Défaut | Usage |
| --- | --- | --- |
| `PUBLIC_URL` | Adresse visitée | Adresse publique HTTPS pour les liens clients et les envois d’e-mails |
| `IMAGE_TAG` | `latest` | Version stable à récupérer, par exemple `v1.0.0` |
| `ADMIN_PASSWORD` | Vide | Initialisation du mot de passe à la première visite |

Le volume `data` conserve SQLite, les PDF, les réglages SMTP et les clés de partage lors des mises à jour. Les journaux du conteneur sont limités à trois fichiers de 10 Mo. Lors de la première publication, rendez le paquet `vali` public dans les paramètres GitHub Packages pour permettre le téléchargement direct de l'image.

### Configurer le portail

| Paramètre | Valeur par défaut |
| --- | --- |
| Port local | `8088` |
| Adresse du service | `http://127.0.0.1:8088` |

1. Pour le partage client et les e-mails, configurez l’adresse publique HTTPS (`PUBLIC_URL` en Docker).
2. Configurez le proxy inverse vers le service. Le port 8088 est publié uniquement sur la boucle locale du serveur.
3. Ouvrez immédiatement le portail pour initialiser le mot de passe administrateur.
4. Renseignez le nom du portail et le nom de votre organisation lors de la configuration initiale.
5. Configurez le SMTP et personnalisez éventuellement le logo dans **Paramètres**.

> [!IMPORTANT]
> Le proxy doit autoriser les téléversements d’au moins 51 Mio (davantage pour l’import d’une archive complète) et masquer les chemins privés `/r/` dans ses journaux.

Pour une première installation, utilisez un dossier de données neuf. La version 1.0.0 inaugure le schéma SQLite 1. Les bases et archives des prototypes précédents sont incompatibles et refusées sans modification. Les versions suivantes appliquent automatiquement les migrations numérotées, dans une transaction.

## Maintenance

### Données du portail

Dans **Paramètres > Données du portail**, exportez une archive complète au format `tar.gz` comprenant SQLite, les PDF originaux, la configuration SMTP et la clé de partage. Conservez cette archive dans un emplacement privé.

L'import remplace les données actives après vérification de l’intégrité de SQLite et des PDF. Les sessions sont révoquées et il faut se reconnecter avec le mot de passe administrateur de l’archive. Le volume Docker contient les données actives, dont le dossier peut changer lors d’un import.

### Docker Compose

Depuis le dossier contenant `compose.yaml`, récupérez l'image de la version souhaitée et redéployez le service avec la commande suivante. Si `IMAGE_TAG` désigne une version précise, actualisez cette variable au préalable.

```bash
docker compose up -d --pull always --wait
```

Vous pouvez également redéployer la stack depuis votre interface de gestion Docker en demandant le téléchargement de l'image. Le volume de données est conservé. La section **À propos de Vali**, dans les paramètres, indique la version installée et signale les nouvelles versions stables.

### Publication des versions

Créez manuellement le tag `vX.Y.Z` et publiez la release stable correspondante sur GitHub. Le workflow vérifie les versions, exécute les tests, joint les binaires et leurs sommes de contrôle, puis publie les images Docker avec le tag de version et `latest`.

## Développement

Le backend Go se trouve dans `backend/`. Le dossier `web/` regroupe l’interface, ses ressources publiques et sa configuration de compilation. Les tests d’intégration se trouvent dans `tests/`. PDF.js est installé par npm et ses ressources sont intégrées au binaire lors de la compilation.

```bash
npm ci
npm run build
npm start
```

La commande `npm run check` exécute la compilation et les tests.

Les migrations SQLite sont dans `backend/migrations/`. Le fichier `001_initial.sql` est immuable après la première mise en production. Ajouter les évolutions additives dans des fichiers successifs `002_description.sql`, `003_description.sql`, etc., sans transaction explicite ni modification du numéro de schéma dans le SQL. Le moteur applique les migrations manquantes au démarrage ou à l’import d’une archive compatible.

---

<div align="center">

**DahDah Studio** · [Licences des dépendances](THIRD_PARTY_LICENSES/README.md)

</div>
