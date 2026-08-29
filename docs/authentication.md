# Authentification locale et sessions

La tranche d’authentification locale utilise les paramètres scrypt approuvés (`N=2^17`, `r=8`, `p=1`, `maxmem=256 MiB`) et stocke uniquement les hashes des mots de passe et des tokens de session.

## Frontière HTTP

Les routes sont enregistrées uniquement quand `buildApp` reçoit un `authService` :

- `POST /auth/login` reçoit un objet JSON strict `{email,password}`. Il renvoie le profil public et les métadonnées de session, mais jamais le token brut ni un hash.
- `POST /auth/logout` ne reçoit pas de body, révoque la session correspondant au cookie si celui-ci est exploitable, puis renvoie toujours `204` et efface le cookie.
- `GET /auth/session` renvoie les métadonnées publiques de la session courante ou une erreur `401` stable si le cookie est absent, invalide ou expiré.

Le cookie par défaut est `pulseboard_session`. Il contient le token opaque brut et est envoyé avec `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000` par défaut; `SESSION_MAX_AGE_SECONDS` (ou les alias supportés par `sessionCookieOptions`) permet de configurer sa durée, et `Secure` est ajouté en environnement `production`. Le navigateur ne peut donc pas le lire via JavaScript, et l’API ne l’inclut jamais dans une réponse JSON. La base ne reçoit que le hash SHA-256 du token.

### Origine et CSRF

Si `allowedOrigin` est configuré, les requêtes `POST /auth/login` et `POST /auth/logout` doivent présenter un header `Origin` présent et égal exactement à cette valeur. Un `Referer` seul n’est pas accepté. `SameSite=Lax` est une défense complémentaire, pas l’unique défense CSRF : la vérification stricte de `Origin` reste obligatoire lorsqu’une origine est configurée.

### Limites de la frontière

La validation HTTP limite l’email à 320 caractères, le mot de passe à 256 caractères et le body de login à 16 KiB par défaut. L’adresse utilisée pour le rate-limit est uniquement `request.ip`; aucun `X-Forwarded-For` n’est interprété par ces routes sans configuration de proxy de confiance au niveau de Fastify.

## Limiteur de connexion

Le limiteur actuel est **en mémoire et local au processus** : il suit séparément l’email normalisé et l’IP abstraite, sur une fenêtre de 60 secondes, avec cinq échecs avant cooldown. Il ne fournit donc ni coordination ni persistance entre plusieurs processus ou instances.

Avant un déploiement multi-instance, il faudra placer la limitation au niveau d’un reverse proxy et/ou utiliser Redis (ou un service équivalent partagé). Cette implémentation locale ne doit pas être présentée comme distribuée.

Le sémaphore scrypt est lui aussi local au processus et borne par défaut à quatre vérifications simultanées. Les erreurs d’authentification sont réduites à des enveloppes publiques génériques et ne doivent pas être journalisées avec des secrets.

## Intégration frontend du pilote

Le bouton **Accès pilote** est visible dans l’en-tête depuis la landing page et la démo. Le frontend vérifie la session au chargement, puis utilise les routes HTTP sans jamais conserver de token ou de mot de passe dans `localStorage`.

### URL de l’API

- Sans variable, les appels utilisent l’origine courante : `/auth/session`, `/auth/login` et `/auth/logout`.
- Pour un backend séparé, définir `VITE_API_BASE_URL` avant le build ou le démarrage Vite, par exemple `VITE_API_BASE_URL=https://api.example.test`.
- Les appels d’authentification utilisent `credentials: 'include'` afin que le cookie `HttpOnly` soit envoyé. Le backend séparé doit donc autoriser l’origine du frontend et les credentials selon sa configuration CORS/CSRF.

### Repli local honnête

Si l’API est absente, renvoie une erreur ou est injoignable, l’interface affiche **Démonstration locale**. Les idées, votes et roadmap continuent de fonctionner avec le schéma `pulseboard-store-v1` existant dans le navigateur. Cet état ne signifie pas que les données sont synchronisées ou publiées dans un SaaS.

Après une connexion réussie, l’interface affiche **Session pilote** et le profil public renvoyé par l’API. La déconnexion appelle `POST /auth/logout`, puis revient au mode local même si l’API ne répond plus.
