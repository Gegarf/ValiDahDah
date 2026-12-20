# Historique

## 0.4.1 — Mot de passe initial
- Mot de passe administrateur initial intégré (ValiDahDah!!), surcharge facultative via ADMIN_PASSWORD.
- Les mots de passe existants sont conservés au redémarrage et à la mise à jour.
- Écoute locale par défaut pour éviter une exposition réseau accidentelle du mot de passe initial connu.

## 0.4.0 — Go autonome
- Backend Go complet, SQLite pur Go, PDF Go, SMTP TLS, interface TypeScript/Vite embarquée.
- Distribution Linux amd64 et ARM64, aucune configuration Docker.
- Port par défaut 8088, installation systemd isolée.
- GitHub Releases stables avec binaires autonomes, vérification SHA-256, bascule atomique, rollback de l'exécutable.
- Sauvegardes complètes quotidiennes, avant mise à jour et manuelles; téléchargement protégé, restauration hors ligne documentée.
- Changement du mot de passe administrateur depuis les paramètres avec ancien mot de passe, confirmation, révocation de toutes les sessions admin seulement; récupération hors ligne.
- Tous les flux de projets, annotations, décisions et réinitialisations clients conservés. Charte visuelle inchangée.
- Base indépendante, aucune migration destructrice des versions précédentes.
