# excali-motion

L'éditeur Excalidraw sur ton PC, pour préparer les visuels animés de tes cours.

![L'éditeur avec la scène de démo et le menu ouvert](docs/editor.png)

## Lancer

Il faut seulement Docker.

```
docker compose up -d --build
```

Ouvre ensuite http://localhost:8095.

## Ce que tu peux faire

- **Dessiner** avec l'éditeur Excalidraw complet, en français, en thème clair ou sombre selon ton système.
- **Ne jamais enregistrer** : chaque modification est sauvegardée toute seule.
- **Avoir plusieurs scènes** : menu, puis « Nouvelle scène… ».
- **Garder tes scènes pour toi** : chaque navigateur a son propre espace, sans compte ni mot de passe.
- **Retrouver ton espace dans un autre navigateur** : menu, puis « Copier mon lien d'accès ». Garde ce lien, car lui seul rend l'accès à tes scènes.
- **Demander à Claude Code de dessiner** : menu, puis « Connecter Claude Code », et colle la commande dans un terminal. Garde la scène ouverte dans un onglet pendant que Claude travaille.
- **Montrer un endroit à Claude** : menu, puis « Grille numérotée ». Dis par exemple « mets une boîte en C4 de la frame 02 ».
- **Modifier une scène avec un autre outil** : l'éditeur ouvert se met à jour tout seul, et Ctrl+Z annule le changement.

Tes scènes sont dans le dossier `spaces/`. Copie ce dossier pour les sauvegarder.

Le fonctionnement interne est décrit dans [`docs/architecture.md`](docs/architecture.md).
