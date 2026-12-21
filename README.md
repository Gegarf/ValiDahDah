<div align="center">

<img src="public/assets/dahdahstudio_logo.png" alt="DahDah Studio" width="180">

# ValiDahDah

**Le portail privé de relecture et de validation PDF pour les studios.**

[![Version](https://img.shields.io/badge/version-0.8.6-a1732c)](https://github.com/Gegarf/ValiDahDah/releases/latest)
![Plateforme](https://img.shields.io/badge/Linux-amd64%20%7C%20arm64-020202)
![Architecture](https://img.shields.io/badge/Go%20%2B%20SQLite-autonome-a1732c)

[Installation](#installation) · [Maintenance](#maintenance) · [Notes de version](CHANGELOG.md)

</div>

---

## Une relecture en quatre étapes

| Étape | Fonctionnement |
| --- | --- |
| **1. Partager** | Le studio organise ses PDF par phase et transmet un lien privé révocable. |
| **2. Relire** | Le client place ses remarques directement sur les PDF et valide avec un avis global facultatif. |
| **3. Valider** | Le studio répond et verrouille définitivement les échanges. |
| **4. Exporter** | Le studio récupère les PDF annotés et le dossier ZIP avant de supprimer les données du portail. |

- **Documents** — PDF jusqu’à 50 Mo, repères natifs dans les exports, mémorisation de la page et du zoom.
- **Identité** — nom du portail, organisation et logo personnalisables.
- **E-mails** — modèles personnalisables, envois et relances à la demande via SMTP avec TLS, suivi des envois par document.
- **Accès** — espace administrateur privé et lien de consultation client réutilisable jusqu’à révocation.

## Installation

**Prérequis** — Linux x86-64 ou ARM64, systemd et un proxy inverse HTTPS. Le binaire autonome embarque l’interface et SQLite.

Installez la dernière version stable depuis GitHub.

```bash
curl -fsSL https://github.com/Gegarf/ValiDahDah/releases/latest/download/validahdah-install.sh | bash
```

1. Renseignez le port local (8088 par défaut), l’URL publique HTTPS et la durée de conservation des copies techniques (14 jours par défaut).
2. Configurez le proxy inverse vers `http://127.0.0.1:8088` ou le port choisi.
3. Ouvrez immédiatement le portail pour initialiser le mot de passe administrateur.
4. Personnalisez l’identité du portail et configurez le SMTP dans **Paramètres**.

> [!IMPORTANT]
> Le proxy doit autoriser les téléversements d’au moins 51 Mio et masquer les chemins privés `/r/` dans ses journaux.

## Maintenance

| Emplacement | Contenu |
| --- | --- |
| `/etc/validahdah-go/app.env` | Configuration serveur (privée) |
| `/var/lib/validahdah-go` | SQLite, PDF, SMTP et clé privée de partage |
| `/opt/validahdah-go/current` | Binaire actif |
| `/var/backups/validahdah-go` | Copies techniques |

### Mises à jour

Dans **Paramètres > Mises à jour**, recherchez une version stable et demandez son installation. Le superviseur vérifie les sommes de contrôle, réalise une copie technique et contrôle le démarrage du nouveau binaire.

Relancez l’installateur pour modifier le port, l’URL ou la rétention. Les paramètres avancés se trouvent dans `app.env`.

### Copies techniques et restauration

Créées avant les mises à jour, les copies techniques contiennent SQLite et les PDF référencés. La configuration et les secrets sont conservés séparément. Les copies antérieures suivent leur propre durée de conservation.

Pour restaurer une copie vérifiée sur le serveur, utilisez la commande suivante.

```bash
sudo /usr/local/lib/validahdah-go/restore.sh
```

**État du service** — `sudo systemctl status validahdah-go`

Pour une première installation, utilisez un dossier de données neuf. La version 0.8.6 utilise le schéma SQLite 11. Les bases incompatibles sont refusées sans modification.

---

<div align="center">

**DahDah Studio** · [Licences des dépendances](THIRD_PARTY_LICENSES/README.md)

</div>
