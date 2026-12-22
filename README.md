<div align="center">

# ValiDahDah

**Portail privé de relecture et de validation PDF**

[![Version](https://img.shields.io/badge/version-0.9.2-a1732c?style=flat-square)](https://github.com/Gegarf/ValiDahDah/releases/latest)
![Plateforme](https://img.shields.io/badge/Linux-amd64%20%7C%20arm64-020202?style=flat-square)
![Architecture](https://img.shields.io/badge/Go%20%2B%20SQLite-autonome-020202?style=flat-square)
![Docker](https://img.shields.io/badge/Docker-Compose-020202?style=flat-square)

[Installation](#installation) · [Maintenance](#maintenance) · [Dernière version stable](https://github.com/Gegarf/ValiDahDah/releases/latest) · [Changelog](CHANGELOG.md)

</div>

---

## Fonctionnement

ValiDahDah centralise les échanges entre un studio et ses clients, du partage des documents à la validation définitive.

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

Serveur Linux x86-64 ou ARM64. Le binaire autonome embarque l’interface et SQLite. Choisissez le mode de déploiement adapté au serveur. Un proxy inverse HTTPS est nécessaire pour l’accès client en production.

| Installation native | Docker Compose |
| --- | --- |
| Service systemd et binaire autonome. | Conteneur exécuté sans privilèges root. |
| Mise à jour depuis les paramètres du portail. | Mise à jour en récupérant la dernière image publiée. |
| Données dans `/var/lib/validahdah-go`. | Données dans un volume persistant Docker. |

### Installation native (systemd)

```bash
curl -fsSL https://github.com/Gegarf/ValiDahDah/releases/latest/download/validahdah-install.sh | bash
```

### Installation Docker Compose

Récupérez le fichier [compose.yaml](compose.yaml) ([télécharger depuis la dernière release stable](https://github.com/Gegarf/ValiDahDah/releases/latest/download/compose.yaml)). L'image `ghcr.io/gegarf/validahdah:latest` est disponible pour Linux amd64 et arm64.

Lancez directement le service depuis le dossier contenant `compose.yaml`.

```bash
docker compose up -d --wait
```

Vous pouvez également importer le fichier Compose dans une interface de gestion Docker compatible. L'image est téléchargée automatiquement. Ouvrez `http://<IP-ou-nom-du-serveur>:8088` pour initialiser le portail.

Les variables suivantes sont facultatives. Vous pouvez les renseigner dans un fichier `.env` ou dans votre interface de gestion Docker.

| Variable | Défaut | Usage |
| --- | --- | --- |
| `PORT` | `8088` | Port publié sur le serveur |
| `PUBLIC_URL` | Adresse visitée | Adresse publique HTTPS pour les liens clients et les envois d’e-mails |
| `BIND_ADDRESS` | `0.0.0.0` | Adresse d’écoute du port publié, par exemple `127.0.0.1` pour un proxy local |
| `IMAGE_TAG` | `latest` | Version stable à récupérer, par exemple `v0.9.2` |
| `ADMIN_PASSWORD` | Vide | Initialisation du mot de passe à la première visite |

Le volume `data` conserve SQLite, les PDF, les réglages SMTP et les clés de partage lors des mises à jour. Les journaux du conteneur sont limités à trois fichiers de 10 Mo. Lors de la première publication, rendez le paquet `validahdah` public dans les paramètres GitHub Packages pour permettre le téléchargement direct de l'image.

### Configurer le portail

| Paramètre | Valeur par défaut |
| --- | --- |
| Port local | `8088` |
| Adresse du service | `http://127.0.0.1:8088` |

1. Pour le partage client et les e-mails, configurez l’adresse publique HTTPS (`PUBLIC_URL` en Docker).
2. Configurez le proxy inverse vers le service. En Docker, l’administration est accessible directement en HTTP sur le réseau local dès le démarrage.
3. Ouvrez immédiatement le portail pour initialiser le mot de passe administrateur.
4. Configurez l’identité et le SMTP dans **Paramètres**.

> [!IMPORTANT]
> Le proxy doit autoriser les téléversements d’au moins 51 Mio et masquer les chemins privés `/r/` dans ses journaux.

Pour une première installation, utilisez un dossier de données neuf. La version 0.9.2 utilise le schéma SQLite 11. Les bases incompatibles sont refusées sans modification.

## Maintenance

### Installation native

Dans **Paramètres > Mises à jour**, recherchez une version stable et demandez son installation. Le superviseur vérifie les sommes de contrôle, réalise une copie technique et contrôle le démarrage du nouveau binaire.

Relancez l’installateur pour modifier le port, l’URL ou la rétention. Les paramètres avancés se trouvent dans `app.env`.

#### Copies techniques et restauration

Les copies techniques sont créées avant les mises à jour et contiennent SQLite et les PDF référencés. La configuration et les secrets sont conservés séparément. Le studio conserve ses exports avant de supprimer définitivement les documents ou projets du portail. Les copies techniques antérieures suivent leur durée de conservation.

Pour restaurer une copie vérifiée sur le serveur, utilisez la commande suivante.

```bash
sudo /usr/local/lib/validahdah-go/restore.sh
```

#### Emplacements et service

| Emplacement | Contenu |
| --- | --- |
| `/etc/validahdah-go/app.env` | Configuration serveur privée |
| `/var/lib/validahdah-go` | SQLite, PDF, SMTP et clé privée de partage |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques |

Consultez l’état du service à l’aide de la commande suivante.

```bash
sudo systemctl status validahdah-go
```

### Docker Compose

Depuis le dossier contenant `compose.yaml`, récupérez l'image de la version souhaitée et redéployez le service avec la commande suivante. Si `IMAGE_TAG` désigne une version précise, actualisez cette variable au préalable.

```bash
docker compose up -d --pull always --wait
```

Vous pouvez également redéployer la stack depuis votre interface de gestion Docker en demandant le téléchargement de l'image. Le volume de données est conservé.

### Publication des versions

Créez manuellement le tag `vX.Y.Z` et publiez la release stable correspondante sur GitHub. Le workflow vérifie les versions, exécute les tests, joint les binaires et leurs sommes de contrôle, puis publie les images Docker avec le tag de version et `latest`.

## Développement

Le backend Go se trouve dans `backend/`. Le dossier `web/` regroupe l’interface, ses ressources publiques et sa configuration de compilation. Les scripts d’installation se trouvent dans `deploy/` et les tests d’intégration dans `tests/`. PDF.js est installé par npm et ses ressources sont intégrées au binaire lors de la compilation.

```bash
npm ci
npm run build
npm start
```

La commande `npm run check` exécute la compilation et les tests.

---

<div align="center">

**DahDah Studio** · [Licences des dépendances](THIRD_PARTY_LICENSES/README.md)

</div>
