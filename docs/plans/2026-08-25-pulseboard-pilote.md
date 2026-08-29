# PulseBoard pilote SaaS

> Plan de cadrage avant implémentation. Aucun code du produit n’est modifié par ce document.

## Objectif

Transformer la démo locale PulseBoard en première brique publique : annuaire de 3 à 5 SaaS, espaces accessibles par lien, consultation sans compte, et administration protégée avec une boucle de roadmap vérifiable.

## Constat vérifié

1. Le produit actuel est un frontend React, TypeScript et Vite.
2. Les données vivent uniquement dans `localStorage`.
3. Le parcours actuel couvre la landing, les suggestions, la recherche, les filtres, le vote local, la proposition d’idée et la roadmap.
4. Il n’existe ni backend, ni authentification, ni espace entreprise, ni administration, ni tests automatisés.
5. Le build `npm run build` passe.
6. `npm audit --omit=dev` ne signale aucune vulnérabilité connue dans l’état actuel.
7. Les chiffres de démonstration et le compteur de membres ne doivent pas être présentés comme des données réelles.

## Positionnement pilote proposé

PulseBoard transforme les retours clients dispersés en priorisation visible et en décisions de roadmap compréhensibles, sans ajouter une suite lourde de product management.

Cible initiale proposée : SaaS B2B francophone de 10 à 50 employés, avec un responsable produit ou Customer Success accessible et des retours actuellement dispersés entre email, Slack et outils de notes.

Offre proposée : pilote design partner de quatre semaines, limité à un produit ou module, un espace, un interlocuteur décisionnaire, 10 à 20 idées initiales et une revue hebdomadaire.

## Périmètre fonctionnel du pilote

### Parcours administrateur

1. Créer une entreprise et un SaaS publiable.
2. Configurer l’espace public partageable.
3. Importer ou saisir les premières idées.
4. Modérer, dédoublonner, fusionner ou archiver.
5. Répondre officiellement à une idée.
6. Changer le statut, la priorité et l’échéance.
7. Saisir et vérifier les avancées réelles.
8. Publier une roadmap lisible et classable.
9. Consulter l’historique des décisions et l’audit minimal.
10. Exporter les données du pilote.

### Parcours utilisateur

1. Découvrir un SaaS dans l’annuaire public ou via son lien.
2. Consulter, rechercher et filtrer les idées publiées.
3. Demander et vérifier son email pour proposer une idée ou voter.
4. Proposer une idée, puis voter une seule fois selon la règle métier.
5. Consulter le détail, les avancées vérifiées et l’historique public.
6. Lire la réponse officielle et le statut.

## Hors périmètre initial

1. Facturation et abonnement self service.
2. SSO et RBAC avancé.
3. Intégrations Slack, email, Teams et CRM.
4. Application mobile, temps réel et notifications avancées.
5. IA de regroupement ou de résumé.
6. Pièces jointes et stockage objet.
7. Analytics avancés et benchmarking entre clients.
8. Microservices et moteur de recherche dédié.

## Architecture cible proposée

1. Monolithe modulaire TypeScript dans un dépôt unique.
2. Frontend React et Vite découpé par fonctionnalités.
3. API Node.js et Fastify en REST versionné sous `/api/v1`.
4. Contrats OpenAPI et schémas partagés entre frontend et backend.
5. PostgreSQL comme source de vérité.
6. Drizzle ou outil de migration SQL équivalent, avec migrations versionnées.
7. Cookies de session HttpOnly, Secure et SameSite en production.
8. Adaptateur d’identité permettant un mode local de développement et un fournisseur OIDC ultérieur.
9. Observabilité minimale avec logs JSON, request id, healthchecks, métriques d’erreur et journal des actions sensibles.
10. Déploiement same origin en staging avant toute ouverture pilote.

## Modèle de données minimal

1. `companies`, `users`, `company_memberships`
2. `saas_products`, `public_spaces`
3. `ideas`, `votes`, `advancement_updates`
4. `email_identities`, `sessions`, `audit_events`

Les données d’administration sont rattachées à `company_id`, les contenus à `saas_id`, et les lectures publiques passent par une projection publiée séparée. Toute écriture vérifie l’appartenance et le rôle côté serveur. Rôles proposés : `owner`, `admin`.

## Règles de sécurité obligatoires

1. Aucune confiance dans les compteurs ou identifiants envoyés par le navigateur.
2. Validation serveur de toutes les entrées.
3. Vote idempotent avec contrainte unique par utilisateur et idée.
4. Limitation de débit sur votes, créations et authentification.
5. Tests négatifs d’isolation entre deux espaces.
6. Journalisation des changements de statut, modérations et permissions.
7. Sauvegarde PostgreSQL et test de restauration.
8. HTTPS, CSP, protection anti clickjacking, Referrer Policy et Permissions Policy.
9. Export, suppression et durée de conservation documentés avant données client réelles.
10. Aucun secret dans le dépôt, le navigateur, les logs ou le Kanban.

## Plan d’implémentation proposé

### Phase 0 : décisions et préparation

1. Valider la cible, le mode d’accès du board et la règle de vote.
2. Retirer ou marquer les chiffres de démo.
3. Épingler les versions de dépendances.
4. Ajouter les scripts de test, lint et vérification d’environnement.
5. Créer les contrats métier et API.

### Phase 1 : fondations serveur

1. Créer l’API et le healthcheck.
2. Ajouter la configuration validée et le gestionnaire d’erreurs.
3. Créer les migrations PostgreSQL.
4. Ajouter companies, users, memberships, SaaS et espaces publics.
5. Ajouter authentification admin, vérification email et politiques d’autorisation.
6. Ajouter les tests d’isolation entre espaces.

### Phase 2 : collecte et vote

1. Ajouter la lecture paginée des idées.
2. Ajouter la création validée côté serveur.
3. Ajouter le vote idempotent.
4. Remplacer progressivement le repository local du frontend par le client API.
5. Ajouter les états loading, erreur, retry, session expirée et accès refusé.

### Phase 3 : administration et roadmap

1. Ajouter modération et dédoublonnage.
2. Ajouter fusion, archivage, réponse officielle et historique.
3. Ajouter transitions de statut, priorité et échéance.
4. Ajouter la roadmap publique ou privée selon la décision retenue.
5. Ajouter export et sauvegarde opérationnelle.

### Phase 4 : validation pilote

1. Déployer un staging production like.
2. Exécuter les tests unitaires, intégration, E2E, permissions, sécurité et accessibilité.
3. Tester sauvegarde et restauration.
4. Configurer 3 à 5 SaaS pilotes avec données non fictives et consenties.
5. Réaliser la revue hebdomadaire avec le champion client.
6. Mesurer activation, participation, décisions et satisfaction.
7. Décider continuer, pivoter ou arrêter après quatre semaines.

## Critères de sortie du pilote

1. Deux entreprises et deux SaaS restent totalement isolés.
2. L’administrateur peut créer/publier un SaaS, modérer, répondre et changer un statut.
3. Le visiteur consulte sans compte ; l’email vérifié permet de proposer et voter.
4. Les votes sont cohérents après rechargement et depuis plusieurs appareils.
5. Les erreurs, accès refusés, sessions expirées et sauvegardes impossibles sont visibles.
6. Les données sont persistantes, exportables et restaurables.
7. Les tests d’autorisation et d’isolation passent.
8. Le build, lint, tests, audit dépendances et contrôles d’accessibilité passent.
9. Les données de démonstration sont séparées des données pilote.
10. Aucun secret ou contenu privé ne fuit dans les logs ou le frontend.

## Décisions validées par Okba

La validation explicite reçue le 27 août 2026 remplace les hypothèses antérieures qui
prévoyaient un board privé sur invitation. Le produit pilote est désormais une
plateforme de découverte et de feedback dédiée aux SaaS.

1. Cible : annuaire public de SaaS B2B ; le pilote initial réunira 3 à 5 SaaS.
2. Espace entreprise : chaque entreprise crée et gère son SaaS depuis un compte administrateur.
3. Accès communautaire : chaque SaaS dispose d’un espace public accessible par lien partageable.
4. Identité : l’email est requis pour proposer une idée et voter ; la consultation publique ne requiert pas de compte.
5. Pilotage : la roadmap Kanban et les avancées visibles sont au cœur de la proposition ; le classement repose sur des avancées réelles et vérifiées, pas sur des métriques de démonstration.
6. Format : pilote accompagné de quatre semaines, avec un nombre limité de SaaS et une revue hebdomadaire.
7. Priorisation d’exécution : une seule brique fonctionnelle visible est développée et validée à la fois.
8. Les intégrations Slack et email, la facturation self-service et les fonctionnalités non nécessaires à cette boucle restent hors périmètre V1.

## Décisions encore ouvertes

1. Choisir le fournisseur d’hébergement et confirmer la région du PostgreSQL managé recommandé.
2. Arrêter le prestataire et le mécanisme exact de collecte/vérification email, ainsi que la règle de retrait/modification d’un vote.
3. Définir les critères de vérification d’une avancée et les règles du classement public.
4. Définir les données minimales, la rétention et le parcours de suppression avant toute donnée client réelle.

## Arbitrages techniques de la phase architecture

1. Comparer PostgreSQL managé et auto-hébergé selon sauvegarde, restauration, coût et simplicité opérationnelle.
2. Comparer une authentification locale de pilote avec un adaptateur OIDC sans câbler de fournisseur dans le domaine.
3. Choisir la règle exacte de retrait ou de modification d’un vote avant de figer l’API.
4. Définir les données minimales, la rétention et le parcours de suppression avant toute donnée client réelle.

## Besoin éventuel de nouveaux bots

Les cinq bots actuels couvrent le cadrage produit, UX, architecture, QA et marketing. Aucun nouveau bot n’est indispensable pour la première phase.

Un bot spécialisé DevSecOps ou conformité pourra être ajouté uniquement si le pilote vise rapidement des secteurs réglementés, du SSO, un audit de sécurité formel ou des exigences de conservation avancées.
