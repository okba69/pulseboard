# ADR 001 : Architecture de la première brique publique PulseBoard

Date : 2026-08-27
Statut : recommandée pour implémentation de la V1
Périmètre : annuaire public de SaaS et espace public partageable, pilote de 3 à 5 SaaS

## Décisions produit prises

1. La première brique visible est un annuaire public de SaaS B2B.
2. Chaque SaaS possède un espace public accessible par un lien partageable.
3. La consultation ne requiert pas de compte.
4. Une adresse email vérifiée est requise pour proposer une idée ou voter.
5. Le pilote est limité à 3 à 5 SaaS, avec une seule brique visible développée et validée à la fois.
6. Le classement repose sur des avancées réelles et vérifiées, jamais sur des chiffres de démonstration.
7. Slack, les intégrations email et la facturation self-service sont hors V1.

Le board privé sur invitation n’est pas réintroduit : l’administration est protégée, mais la consultation publique ne l’est pas.

## Décision d’architecture

Adopter un monolithe modulaire TypeScript dans un dépôt unique :

1. Frontend React et Vite.
2. API Node.js et Fastify.
3. PostgreSQL comme source de vérité.
4. Contrats REST versionnés sous `/api/v1`.
5. Schémas partagés et contrat OpenAPI.
6. Domaine métier séparé des handlers HTTP et des repositories SQL.
7. Déploiement same origin du frontend et de l’API pour le pilote.

Les microservices sont écartés pour éviter une complexité opérationnelle inutile. Le localStorage est conservé uniquement pour la démo locale et une éventuelle migration explicitement contrôlée, jamais comme persistance du pilote.

## Structure cible

```text
pulseboard/
  apps/web
  apps/api
  packages/contracts
  packages/domain
  packages/db
  tests/integration
  tests/e2e
  tests/security
  infrastructure/staging
  infrastructure/pilot
  docs/adr
```

Les repositories imposent systématiquement le `company_id` ou le `saas_id` selon le contexte. Les composants React ne parlent jamais directement à PostgreSQL. Les règles métier restent hors des handlers HTTP.

## Modèle SaaS et séparation des projections

Le modèle distingue l’entreprise qui administre un produit, le SaaS présenté et son espace public :

1. `companies` : organisation propriétaire et paramètres d’administration.
2. `users` : identités administratrices (email vérifié, état et nom d’affichage).
3. `company_memberships` : rôle et appartenance à une entreprise.
4. `saas_products` : nom, slug public, description, URL et état de publication.
5. `public_spaces` : lien public d’un SaaS et paramètres de visibilité.
6. `ideas` : suggestions rattachées à un SaaS, avec état de modération et statut de roadmap.
7. `advancement_updates` : mises à jour réelles, preuve interne et état `pending|verified|rejected`.
8. `email_identities` : email normalisé, hash pour les contraintes, vérification et rétention.
9. `votes` : vote actif ou révoqué, lié à une idée et à une identité email vérifiée.
10. `audit_events` : actions d’administration et transitions de vérification.

Les objets d’administration portent `company_id` et les objets de contenu `saas_id`. Les repositories d’administration vérifient le rôle ; les repositories publics ne retournent que la projection publiée et ne prennent jamais un `company_id` fourni par le navigateur. Emails, preuves non publiées, notes internes et audit ne sont jamais exposés.

Chaque donnée d’administration est rattachée à une entreprise et chaque donnée de contenu à un `saas_id`. L’isolation sera vérifiée par des tests négatifs entre deux entreprises et entre deux SaaS. Rôles V1 : `owner` et `admin`.

## API principale

```text
GET    /api/v1/directory/saas
GET    /api/v1/public/saas/:slug
GET    /api/v1/public/saas/:slug/ideas
POST   /api/v1/public/saas/:slug/ideas
POST   /api/v1/public/saas/:slug/ideas/:ideaId/vote
DELETE /api/v1/public/saas/:slug/ideas/:ideaId/vote
POST   /api/v1/auth/email/request-verification
POST   /api/v1/auth/email/verify
POST   /api/v1/auth/session/logout
POST   /api/v1/admin/saas
PATCH  /api/v1/admin/saas/:saasId
GET    /api/v1/admin/saas/:saasId/ideas
PATCH  /api/v1/admin/ideas/:ideaId
POST   /api/v1/admin/ideas/:ideaId/advancements
POST   /api/v1/admin/advancements/:advancementId/verify
GET    /api/v1/admin/audit-events
```

Les routes `/directory` et `/public` sont lisibles sans session. Leurs mutations exigent un email vérifié ; les routes `/admin` exigent une session et un rôle. Toutes les entrées sont validées côté serveur, les listes sont paginées, les erreurs normalisées et les actions sensibles journalisées avec un `request_id`.

## Authentification

Pour l’administration du pilote : authentification locale par email et mot de passe, derrière une abstraction compatible OIDC ultérieure. Pour proposer/voter : parcours email vérifié par lien à durée courte, sans compte communautaire permanent.

1. Hash Argon2id ou scrypt.
2. Email vérifié obligatoire avant toute proposition ou vote.
3. Sessions serveur opaques.
4. Cookie `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, sans `Domain`.
5. Hash du token de session uniquement en base.
6. Rotation, expiration, révocation au logout et révocation lors de la désactivation.
7. Protection CSRF sur les requêtes mutantes.
8. Limitation de débit sur la connexion, les demandes de lien email, les propositions et les votes.

OIDC et SSO sont écartés de la première version car ils ne sont pas nécessaires au premier pilote.

## Propositions et votes

1. Une identité email vérifiée dispose d’un seul vote actif par idée et par SaaS.
2. Le créateur peut voter pour sa propre idée.
3. `POST` (activation) et `DELETE` (retrait) sont idempotents ; la modification directe reste ouverte.
4. Une contrainte unique sur le vote actif et une transaction empêchent les doublons concurrents.
5. Les compteurs sont calculés côté serveur à partir des votes actifs ; aucun compteur client n’est accepté.
6. Une proposition est créée en `pending` et n’apparaît publiquement qu’après modération minimale.

## Avancées vérifiées et classement

Une avancée publiée possède un titre, une description factuelle, une date et une preuve conservée côté administration (URL, référence de release ou validation manuelle). Elle passe par `pending`, puis `verified` par un owner/admin ; une avancée rejetée ou non vérifiée reste invisible publiquement. Les preuves et commentaires internes ne sont jamais exposés.

Le score public V1 est déterministe et documenté : nombre d’avancées `verified` récentes, avec fenêtre et pondération fixées avant import des données. Les votes peuvent être affichés séparément mais ne remplacent pas la preuve d’avancement. Aucun classement ne doit utiliser de données seed/demo.

## PostgreSQL et migrations

Recommander un PostgreSQL managé pour le pilote, avec sauvegardes automatiques, restauration vérifiable, chiffrement, métriques et export standard. Le fournisseur d’hébergement applicatif reste à choisir ; cible recommandée : artefact Node/React same-origin sur un PaaS avec PostgreSQL dans la même région, plutôt qu’un serveur auto-hébergé.

Les migrations sont versionnées et auditées, via Drizzle ou un outil SQL équivalent. Aucun démarrage de l’API ne crée automatiquement des tables. Les migrations sont appliquées d’abord en staging, puis dans le pilote, avec une stratégie expand/contract.

## Invariants de persistance et limites de la migration

La migration cible PostgreSQL 13+ et utilise `gen_random_uuid()`. L’environnement PostgreSQL doit avoir l’extension `pgcrypto` activée avant l’application de la migration (`CREATE EXTENSION IF NOT EXISTS pgcrypto`). Les tests locaux utilisent pg-mem avec une fonction enregistrée, mais pg-mem ne remplace pas PostgreSQL réel.

Les clés étrangères et contraintes doivent garantir qu’un contenu appartient au SaaS demandé et qu’un administrateur appartient à l’entreprise correspondante. Elles ne garantissent pas que l’adhésion est active : l’API doit vérifier `company_memberships.status = 'active'` dans chaque autorisation d’écriture.

Pour vérifier un email, le handler consomme atomiquement un lien à usage unique avec une condition équivalente à `used_at IS NULL AND expires_at > now()`, puis marque le jeton consommé. Le jeton brut n’est jamais persisté, renvoyé en JSON ou journalisé.

Les lignes de votes révoquées constituent l’historique et ne doivent pas être supprimées par l’API. Le retrait d’un vote met à jour `revoked_at`; la conservation et l’export de cet historique restent la boundary de persistance.

Les tests pg-mem couvrent les contraintes et les cas négatifs principaux, mais ses écarts de compatibilité (notamment certaines comparaisons `timestamp`/`timestamptz`, fonctions et comportements PostgreSQL) peuvent masquer une divergence. Un smoke test sur PostgreSQL 13+ réel est obligatoire avant staging. Aucun serveur PostgreSQL externe n’est disponible dans cet environnement local.

## Environnements

Staging et pilote ont des bases, secrets et données distincts. Le même artefact est promu de staging vers le pilote après :

1. Typecheck, build, lint et tests.
2. Tests de permissions et d’isolation.
3. Tests E2E et accessibilité.
4. Smoke tests staging.
5. Test de sauvegarde et restauration.
6. Approbation manuelle.

## Sauvegardes et exploitation

Objectifs initiaux : RPO maximal de 24 heures et RTO maximal de 4 heures.

1. Snapshots quotidiens.
2. Point in time recovery si disponible.
3. Conservation minimale de 30 jours pendant le pilote.
4. Restauration testée dans une base isolée avant ouverture.
5. Logs JSON structurés avec timestamp, version, route, code HTTP, durée, request id et entreprise/SaaS pseudonymisé.
6. Aucun mot de passe, token, cookie, secret ou contenu complet d’idée dans les logs.
7. Healthchecks `/health/live` et `/health/ready`.
8. Métriques d’erreur, latence, auth, votes, emails, migrations, base et sauvegardes.

## Sécurité HTTP minimale

HTTPS, HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, protection anti clickjacking, CSRF, rate limiting, validation serveur, requêtes SQL paramétrées et contrôle des secrets.

## Critères bloquants avant pilote

1. Deux entreprises et deux SaaS sont strictement isolés.
2. La lecture publique ne révèle aucune donnée d’administration.
3. La vérification email et l’expiration des liens sont testées.
4. Les propositions et votes sont idempotents et cohérents entre appareils.
5. Les transitions de roadmap et de vérification produisent un audit transactionnel.
6. La sauvegarde a été restaurée avec succès.
7. Sessions, erreurs, accès refusés et expirations sont testés.
8. Les contrôles build, tests, sécurité et accessibilité passent.
9. Aucun secret, email brut ou chiffre de démonstration ne fuit dans le pilote.

## Alternatives écartées

1. Microservices : trop complexes pour quatre semaines.
2. localStorage : non partagé et non fiable.
3. PostgreSQL auto hébergé : charge d’exploitation disproportionnée.
4. OIDC dès la première version : SSO hors périmètre.
5. JWT dans localStorage : révocation et exposition XSS moins favorables.
6. Votes anonymes sans email : incompatibles avec l’anti-abus et l’idempotence.
7. Base séparée par SaaS : coût inutile à ce stade.
8. GraphQL et moteur de recherche dédié : aucun besoin démontré.

## Découpage technique proposé

1. Contrats et migrations : entreprises, SaaS, espace public, email identities et idées.
2. Lecture publique : annuaire, page SaaS, projection des idées et avancées vérifiées.
3. Email : lien à usage unique, hash en base, expiration et vérification atomique.
4. Mutations communautaires : proposition modérée et votes idempotents avec rate limiting.
5. Administration : création/édition SaaS, modération, vérification des avancées et audit.
6. Classement : service pur calculant uniquement à partir d’avancées vérifiées, avec tests.

## Points ouverts avant implémentation

1. Nom du PaaS et région d’hébergement ; PostgreSQL managé est recommandé, mais le fournisseur doit être choisi.
2. Prestataire d’envoi, durée d’expiration et politique de rétention/suppression des emails.
3. Possibilité et délai de retrait/modification d’un vote.
4. Fenêtre, pondération et seuils exacts du classement ; validation produit avant import.
5. Format minimal de preuve d’avancée et personnes autorisées à la vérifier.

Les décisions publiques (annuaire, lien partageable, lecture sans compte, email requis, pilote de 3 à 5 SaaS) autorisent l’implémentation de la lecture publique et des contrats. Les mutations et le classement restent conditionnés par les arbitrages listés ci-dessus.