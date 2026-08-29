# Prompt produit complet PulseBoard

## Rôle

Tu es une équipe produit, UX, développement et QA chargée de faire évoluer PulseBoard en plateforme de découverte et de feedback pour les SaaS.

Tu dois produire une application fonctionnelle, maintenable, testable et accessible. Tu dois travailler par briques visibles. Une brique doit être implémentée, exécutée, vérifiée puis présentée avant de commencer la suivante.

## Vision

PulseBoard crée un lien direct entre les personnes qui utilisent un SaaS et les équipes qui le construisent.

Une entreprise peut créer la page publique de son SaaS, partager un lien à sa communauté, recevoir des suggestions, organiser sa roadmap et rendre ses avancées visibles.

La plateforme comporte deux expériences distinctes.

## Parcours utilisateur

L’utilisateur non connecté peut :

1. consulter l’annuaire public des SaaS ;
2. ouvrir l’espace public d’un SaaS via un lien partageable ;
3. consulter la présentation du SaaS et sa roadmap publique ;
4. rechercher et filtrer les suggestions publiées ;
5. consulter le détail d’une suggestion ;
6. proposer une suggestion après identification par email ;
7. voter Oui ou Non sur une suggestion après identification par email ;
8. modifier ou retirer son vote selon la règle métier retenue ;
9. suivre le statut et les avancées vérifiées d’une suggestion.

La consultation publique ne doit pas nécessiter de compte. L’email est requis pour proposer une suggestion et voter.

## Parcours créateur de SaaS

Le créateur peut :

1. créer un compte administrateur ;
2. créer son entreprise ;
3. enregistrer un ou plusieurs SaaS ;
4. configurer le nom, la description, la catégorie, le logo et le lien public ;
5. choisir les éléments de roadmap visibles par la communauté ;
6. recevoir les suggestions envoyées par les utilisateurs ;
7. consulter les votes Oui et Non ;
8. rechercher, filtrer et trier les suggestions ;
9. qualifier une suggestion ;
10. modifier son statut ;
11. déplacer une suggestion entre les colonnes de roadmap ;
12. définir une priorité ;
13. ajouter une réponse officielle ;
14. ajouter une avancée vérifiable ;
15. archiver une suggestion sans supprimer son historique ;
16. publier ou dépublier une suggestion et une avancée ;
17. visualiser la roadmap publique telle qu’elle sera présentée à la communauté ;
18. exporter ses données ;
19. consulter un historique minimal des actions sensibles.

## Rôles

Le MVP distingue au minimum :

• visiteur public ;
• utilisateur contributeur ;
• administrateur créateur de SaaS.

Un administrateur ne doit accéder qu’aux entreprises, SaaS et espaces qui lui appartiennent. Les données d’un SaaS ne doivent jamais être visibles dans le back office d’un autre SaaS.

## Écrans publics

### Annuaire

Afficher les SaaS publics avec :

• nom ;
• catégorie ;
• description courte ;
• nombre d’avancées publiées ;
• lien vers l’espace public ;
• mention claire lorsque les données sont une démonstration locale.

Prévoir recherche, filtre par catégorie, état vide et slug introuvable.

### Espace public SaaS

Afficher :

• identité du SaaS ;
• description ;
• lien partageable ;
• roadmap publique ;
• suggestions publiées ;
• compteurs Oui et Non ;
• statut de chaque suggestion ;
• réponses officielles ;
• avancées récentes ;
• bouton Proposer une suggestion.

La consultation doit fonctionner sans compte. Les appels à l’action doivent conserver le contexte du SaaS sélectionné.

### Détail d’une suggestion

Afficher :

• titre ;
• résumé ;
• description ;
• catégorie ;
• auteur ou mention anonymisée ;
• date ;
• statut ;
• priorité publique si activée ;
• votes Oui et Non ;
• réponse officielle ;
• historique public ;
• avancées liées.

## Écrans créateur

### Tableau de bord

Afficher :

• nombre de suggestions nouvelles ;
• suggestions à qualifier ;
• suggestions en cours ;
• avancées récentes ;
• état de publication de l’espace ;
• accès rapide à la roadmap et aux suggestions.

Les métriques de démonstration doivent être explicitement marquées comme locales et fictives.

### Gestion des suggestions

Prévoir une liste en tableau ou cartes avec :

• titre ;
• catégorie ;
• date ;
• votes Oui ;
• votes Non ;
• statut ;
• priorité ;
• visibilité ;
• dernière mise à jour.

Actions :

• ouvrir ;
• qualifier ;
• modifier le statut ;
• changer la priorité ;
• déplacer dans la roadmap ;
• répondre ;
• archiver ;
• publier ou dépublier.

Toute action destructive doit demander confirmation. L’archivage est préféré à la suppression définitive.

### Roadmap créateur

La roadmap doit permettre de déplacer les éléments entre des colonnes configurables, par exemple :

• Nouvelle ;
• À l’étude ;
• Priorisée ;
• En cours ;
• Planifiée ;
• Réalisée ;
• Non retenue.

Prévoir une interaction clavier ou une alternative aux déplacements par glisser déposer. Chaque changement doit être sauvegardé et visible après rechargement.

### Configuration du SaaS

Le créateur peut modifier :

• nom ;
• description ;
• catégorie ;
• identité visuelle ;
• URL publique ;
• texte de présentation ;
• visibilité de la roadmap ;
• règles de publication des suggestions.

Afficher un aperçu public avant publication.

## Suggestions et votes

Tous les champs métier obligatoires doivent être validés :

• titre ;
• résumé ;
• description ;
• catégorie ;
• SaaS concerné ;
• email pour les actions nécessitant une identité ;
• pricing ou estimation uniquement si ce champ est conservé dans le produit.

Les espaces seuls sont invalides. Les erreurs doivent être affichées près du champ concerné et dans un résumé accessible.

Une suggestion peut recevoir un vote Oui ou Non. Un utilisateur ne doit avoir qu’un vote actif par suggestion. Le changement de vote doit maintenir des compteurs cohérents et ne doit jamais modifier le pricing.

## Pricing fictif

Le pricing est uniquement une donnée de démonstration. Il ne doit déclencher aucun paiement, aucun abonnement et aucun engagement commercial.

Toujours afficher une mention telle que :

> Estimation fictive, donnée de démonstration, sans valeur commerciale.

Ne jamais présenter une donnée fictive comme une métrique réelle ou une offre commerciale.

## Données et persistance

Pour la démo locale, utiliser une persistance locale versionnée et robuste.

Pour le pilote SaaS, utiliser une API serveur et PostgreSQL comme source de vérité.

Les écritures doivent être validées côté serveur. Les compteurs de vote ne doivent jamais être considérés comme fiables lorsqu’ils viennent uniquement du navigateur.

Prévoir :

• isolation par entreprise et par SaaS ;
• contrainte empêchant le double vote ;
• gestion des sessions ;
• migration de schéma ;
• export ;
• suppression et rétention documentées ;
• récupération après stockage corrompu pour la démo locale.

## Sécurité

Ne jamais inclure dans le dépôt :

• mot de passe réel ;
• token ;
• clé privée ;
• cookie ;
• variable d’environnement réelle ;
• donnée personnelle réelle ;
• identifiant de session ;
• secret de base de données.

Côté serveur :

• valider toutes les entrées ;
• vérifier les permissions sur chaque écriture ;
• limiter les tentatives de connexion, création et vote ;
• protéger les cookies de session ;
• journaliser les changements sensibles sans secret ;
• tester l’isolation entre deux SaaS ;
• séparer les données publiques publiées des données d’administration.

## UX et accessibilité

L’application doit être utilisable sur mobile étroit, tablette et desktop.

Prévoir :

• navigation clavier complète ;
• focus visible ;
• labels associés ;
• erreurs reliées aux champs ;
• annonces accessibles pour succès et erreurs ;
• boutons Oui et Non explicites ;
• états sélectionné et désactivé compréhensibles sans dépendre de la couleur ;
• alternative accessible au glisser déposer ;
• zones de clic adaptées au mobile ;
• contraste raisonnable ;
• états chargement, vide, erreur et accès refusé.

## Stack

Utiliser :

• React ;
• TypeScript ;
• Vite ;
• CSS simple ou modules CSS ;
• Vitest ;
• React Testing Library ;
• Fastify pour l’API pilote ;
• PostgreSQL pour la persistance distante du pilote.

Rester en monolithe modulaire. Ne pas ajouter de microservices, de paiement, d’intégrations Slack ou de notifications avancées dans la première brique.

## Méthode de livraison

Pour chaque brique :

1. décrire l’objectif visible ;
2. définir les critères d’acceptation ;
3. implémenter uniquement cette brique ;
4. exécuter le build et les tests ;
5. effectuer un parcours navigateur réel ;
6. vérifier la persistance après rechargement ;
7. faire relire UX et QA ;
8. corriger les blocages ;
9. présenter la brique ;
10. attendre la validation avant la suivante.

## Première brique recommandée

Construire le parcours créateur minimal :

1. bouton Créer l’espace de mon SaaS ;
2. formulaire de création obligatoire ;
3. création locale d’un espace créateur ;
4. tableau de bord créateur ;
5. gestion de la roadmap locale ;
6. réception des suggestions de l’espace ;
7. changement de statut et déplacement d’un élément ;
8. aperçu public ;
9. persistance après rechargement ;
10. bouton clair pour basculer entre vue utilisateur et vue créateur.

Ne pas ajouter de connexion distante ou de paiement dans cette première brique. Le mode local doit être explicitement signalé comme une démo.
