# Provisioning initial PulseBoard workspace

Le provisioning est une opération locale et ponctuelle. Il utilise uniquement le
schéma déjà appliqué : il ne crée ni migration, ni table, ni extension.

Depuis `/home/ubuntu/pulseboard`, renseigner les valeurs dans le shell local (ou
un fichier `.env` ignoré par Git), puis exécuter exactement :

```sh
DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DATABASE' \
PULSEBOARD_BOOTSTRAP_EMAIL='admin@example.test' \
PULSEBOARD_BOOTSTRAP_DISPLAY_NAME='Admin' \
PULSEBOARD_BOOTSTRAP_PASSWORD='CHOOSE_LOCALLY' \
PULSEBOARD_BOOTSTRAP_WORKSPACE_SLUG='client' \
PULSEBOARD_BOOTSTRAP_WORKSPACE_NAME='Client Workspace' \
npm run db:provision
```

La commande vérifie les doublons d’adresse e-mail et de slug, crée le workspace,
l’utilisateur local et son membership `owner` actif dans une transaction, puis
affiche uniquement l’identifiant du workspace. Un échec annule la transaction
et n’affiche pas les secrets.

Ne pas exécuter cette commande via le chat et ne jamais copier `DATABASE_URL` ou
le mot de passe dans Git, les logs ou les tickets. Après réussite, utiliser
l’identifiant affiché pour `VITE_WORKSPACE_ID` dans l’environnement local du
frontend.
