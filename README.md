# PulseBoard

PulseBoard est une plateforme de découverte et de feedback pour les SaaS.

## Vision

PulseBoard rapproche les équipes qui créent un SaaS et les personnes qui l’utilisent.

Le produit distingue deux parcours :

### Utilisateur

L’utilisateur peut découvrir un SaaS, consulter son espace public et sa roadmap, déposer une suggestion et voter sur les idées disponibles.

### Créateur de SaaS

Le créateur peut créer son espace SaaS, gérer sa présentation, recevoir les suggestions de sa communauté, qualifier les idées, les déplacer dans la roadmap, modifier leur statut et publier les avancées.

## État actuel

Le dépôt contient une démo locale fonctionnelle avec :

• annuaire de SaaS ;
• espaces publics accessibles par slug ;
• suggestions et votes locaux ;
• recherche et filtres ;
• roadmap de démonstration ;
• compte démo local ;
• création locale d’un espace SaaS créateur avec champs obligatoires ;
• tableau de bord créateur ;
• gestion locale des suggestions, statuts, priorités et colonnes de roadmap ;
• réponses officielles, avancées, publication locale et aperçu public ;
• export JSON et historique local ;
• fondations API et authentification pour le pilote.

Le mode créateur est explicitement local : les données restent dans le navigateur et ne constituent pas encore une persistance serveur multi-tenant. L’API Fastify et PostgreSQL restent la cible du pilote.

## Démarrage local

```bash
npm install
npm run dev
```

## Vérifications

```bash
npm run build
npm run api:test
```

## Stack

React, TypeScript, Vite, Fastify, PostgreSQL pour la cible pilote et CSS simple.

## Sécurité

Ne jamais committer de fichier `.env` réel, mot de passe, token, clé privée ou donnée personnelle. Utiliser `.env.example` comme référence de configuration.
