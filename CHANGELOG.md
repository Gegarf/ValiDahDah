# Historique

## 1.0.0 — Première version stable

- Schéma SQLite initial 1 et migrations numérotées transactionnelles. Les bases prototypes sont refusées.
- Configuration obligatoire du nom du portail et de l’organisation après initialisation du mot de passe, avec logo Vali neutre.

## 0.9.3 — Déploiement Docker et gestion des données

- Déploiement exclusivement via Docker Compose, port local 127.0.0.1:8088.
- Paramètres réorganisés, section À propos et vérification des versions stables.
- Export et import complets des données du portail.

## 0.9.2 — Organisation du projet et mise à jour PDF.js

- Regroupement du backend Go dans `backend/` et gestion de PDF.js par npm, avec intégration de ses ressources à la compilation.
- Regroupement de l’interface, des ressources publiques et de la configuration Vite et TypeScript dans `web/`.
- Mise à jour de PDF.js vers la version 6.2.108 pour corriger la [CVE-2026-16633](https://github.com/advisories/GHSA-hq66-cqwq-w95j).

## 0.9.1 — Installation Docker simplifiée

- Accès direct au portail Docker par l’adresse IP ou le nom du serveur, avec détection automatique de l’adresse visitée et port configurable.
- Rotation des journaux Docker limitée à trois fichiers de 10 Mo et attente du démarrage avec `--wait` dans les commandes d’installation et de mise à jour.
- Guide Docker Compose générique et tests de l’adresse automatique, des paramètres Docker et des liens de partage.

## 0.9.0 — Déploiement simplifié et paramètres mobiles

- Publication des images Docker Linux amd64 et arm64 sur GitHub Container Registry lors des releases stables manuelles (tags versionnés et `latest`).
- Déploiement direct dans Dockhand avec un fichier Compose autonome, port configurable et volume de données persistant. Suppression de la procédure Docker de copie technique et restauration.
- Tests Docker réactivés dans GitHub Actions et paramètres adaptés aux écrans tactiles.

## 0.8.7 — Déploiement Docker

- Installation supplémentaire avec Docker Compose, image autonome et volumes persistants pour les données et les copies techniques.
- Mise à jour Docker par reconstruction de l’image depuis une release stable, avec sauvegarde vérifiée et restauration sur le serveur.
- Guide d’installation commun aux déploiements Docker et systemd.

## 0.8.6 — Relecture client et suivi des e-mails

- Statut « À valider » et historique des e-mails harmonisés.
- Bouton E-mail orange après un envoi réussi pour le document.
- Remarques client exclusivement associées à des repères sur le PDF et avis global facultatif lors de la validation définitive.

## 0.8.5 — Chronologie et actions de relecture

- Envois d’e-mails désactivés pour les PDF dont la relecture est terminée, avec annulation des envois encore en attente.
- Bouton de validation du studio déplacé dans le bloc Relecture, avec le même style que côté client.
- Commentaire général client intégré à la chronologie de la discussion selon sa date de dernière modification ou de création.

## 0.8.4 — Reprise de la lecture

- Mémorisation locale de la dernière page consultée et du niveau de zoom pour chaque PDF, côté studio et client.

## 0.8.3 — Validation définitive

- Suppression du déverrouillage des documents. Les commentaires restent verrouillés après validation client puis administrateur.
- Requêtes de projet regroupées, calcul des empreintes PDF pendant la lecture et aperçu d’e-mail chargé en une seule requête.

## 0.8.2 — Verrouillage et actualisation

- Accès client confirmé dans des fenêtres intégrées et création de projet simplifiée.
- Commentaires verrouillés pour les deux parties après validation administrateur, réouverture depuis les paramètres du document.
- Actualisation automatique des projets, de la discussion, des notifications et des mises à jour.

## 0.8.1 — Ergonomie de la relecture

- Validation du retour client unique, contrôlée côté serveur.
- Déplacement libre du repère avant envoi du commentaire.
- Actions des PDF simplifiées et formulaire d’identité unifié.

## 0.8.0 — Identité et validation définitive

- Identité personnalisable (organisation et logo).
- Projets sans phases initiales, client identifié par son e-mail.
- PDF individuels de 50 Mo, titre obligatoire, suppression définitive et simplification des documents.
- Validation client irréversible et verrouillage des commentaires.
- Partage réutilisable, relance automatique du modèle après un envoi et historique des e-mails.
- Nouveau schéma SQLite 11, sans reprise des prototypes.

## 0.7.0 — Installation, relecture et fiabilité
- Installation en une commande depuis la dernière GitHub Release stable (SHA-256), configuration serveur interactive et unifiée, réédition des paramètres à chaque relance.
- Initialisation unique du mot de passe administrateur depuis le navigateur et restauration serveur vérifiée.
- Filtres de projets, dépôt multiple de PDF avec progression, aperçu client en lecture seule et export ZIP organisé par phase et document.
- Prévisualisation des e-mails et test SMTP depuis l’administration.
- Nettoyage des fichiers PDF orphelins et vérifications automatiques avant publication.
- Chargement différé du lecteur PDF et organisation du frontend par fonctionnalité.

## 0.6.1 — Première connexion et gestion des accès
- Initialisation unique du mot de passe administrateur depuis le navigateur, y compris à l'adresse HTTPS publique, sans tunnel SSH.
- Suppression des anciens mécanismes de configuration du compte et schéma SQLite initial 9. Les bases des versions précédentes sont refusées sans modification.
- Avertissement avec confirmation avant de couper l’accès client et d’invalider ses liens et sessions.

## 0.6.0 — Installation et relecture simplifiées
- Schéma initial allégé et suppression des chemins de compatibilité des prototypes : liens sans expiration, notifications manuelles et confirmation unique. SMTP configuré uniquement dans le portail.
- Modèles d’e-mails Nouveau document et Relance, envoyés uniquement sur demande.
- Commentaire général client unique par révision, épinglé en haut de la discussion.
- Liens clients sans expiration, révocation manuelle et confirmation avant régénération.
- Recherche et installation des mises à jour sur demande, installation serveur simplifiée.

## 0.5.0 — Révisions, validation et confort de lecture
- Choix des phases standard à la création du projet, ajout par sélection de leur nom et suppression définitive des phases.
- Accès client par lien privé réutilisable pendant 30 jours, avec révocation ou régénération depuis le projet.
- Nom du portail personnalisable depuis les paramètres administrateur, appliqué aux interfaces et notifications.
- Téléchargement des PDF annotés avec repères natifs et note contenant la discussion et les décisions, y compris dans le ZIP du projet.
- Suppression définitive confirmée d'un document avec toutes ses révisions ou d'un projet complet ; nettoyage des fichiers, données et accès associés, reprise après interruption et identifiants SQLite auto-incrémentés.
- Discussion directe par commentaires généraux ou repères sur le PDF, avec modification et suppression de ses propres remarques jusqu’au verrouillage. Retour client modifiable après annulation tant que le studio n’a pas verrouillé le PDF, et retour global du studio avec notification et verrouillage en une seule action.
- Notification visuelle des retours clients dans l’espace administrateur, avec compteur permanent et accès direct aux documents en attente de réponse.
- Schéma initial unique avec révisions successives, empreinte SHA-256 obligatoire dès le dépôt et archivage de la révision précédente. Les bases des prototypes sont refusées sans modification.
- Export ZIP du projet avec PDF, annotations et échanges.
- Largeur de la colonne des commentaires ajustable à la souris et mémorisée dans le navigateur.
- Installateur relançable, vérification du port et test SMTP explicite en ligne de commande.
- SMTP configurable depuis les paramètres. Copie technique vérifiée uniquement avant mise à jour.

## 0.4.0 — Go autonome
- Backend Go complet, SQLite pur Go, PDF Go, SMTP TLS, interface TypeScript/Vite embarquée.
- Distribution Linux amd64 et ARM64, aucune configuration Docker.
- Port par défaut 8088, installation systemd isolée.
- GitHub Releases stables avec binaires autonomes, vérification SHA-256, bascule atomique, rollback de l'exécutable.
- Sauvegardes complètes quotidiennes, avant mise à jour et manuelles; téléchargement protégé, restauration hors ligne documentée.
- Changement du mot de passe administrateur depuis les paramètres avec ancien mot de passe, confirmation, révocation de toutes les sessions admin seulement; récupération hors ligne.
- Tous les flux de projets, annotations, décisions et réinitialisations clients conservés. Charte visuelle inchangée.
- Base indépendante, aucune migration destructrice des versions précédentes.
