# Workspaces privés et invitations

Les routes de workspace sont opt-in : `buildApp` ne les enregistre que lorsque `authService`, `workspaceRepository` et `invitationRepository` sont injectés. `server.ts` reste volontairement sans connexion PostgreSQL ; aucune base réelle n’est ouverte automatiquement au démarrage.

## Routes

- `GET /api/workspace/members?workspaceId=...` exige une session et une membership `active` dans le workspace demandé. Le résultat ne contient que `userId`, `role`, `status`, `joinedAt` et `createdAt`.
- `POST /api/workspace/invitations` exige une membership `active` avec le rôle `owner` ou `admin`. Le body est `{workspaceId,email,role,expiresAt}`.
- `POST /api/workspace/invitations/accept` exige une session et un body `{token}`. L’acceptation est atomique et une invitation déjà acceptée ne peut pas être réutilisée.

Les requêtes `POST` vérifient l’en-tête `Origin` par égalité exacte lorsque `allowedOrigin` est configuré. En production, `allowedOrigin` est obligatoire et doit être une origine HTTPS.

## Secret d’invitation et livraison

Le serveur génère un token opaque uniquement dans la frontière mémoire de la requête. Il calcule son hash SHA-256 et ne persiste que ce hash. Le token brut et le hash ne sont jamais renvoyés dans JSON ni journalisés ; la lecture et l’acceptation projettent uniquement les métadonnées publiques.

L’envoi d’e-mail n’est pas encore branché. La création réussie renvoie donc explicitement `delivery: "not_configured"` : cette réponse ne signifie pas que le destinataire a reçu une invitation.

## Avant staging

Une base PostgreSQL réelle, la migration initiale appliquée et une configuration d’envoi d’invitation doivent être provisionnées et vérifiées avant staging. Les repositories et les tests utilisent `pg-mem` ; cela ne remplace pas une vérification PostgreSQL réelle, et l’API ne doit pas créer les tables au démarrage.
