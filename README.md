# excali-motion

L'éditeur Excalidraw sur ton PC, avec une animation étape par étape, pour les visuels de tes cours.

![L'éditeur à l'étape 2. En bas, les étapes. En orange, ce qui change](docs/editor.png)

## Lancer

Il faut seulement Docker.

```
docker compose up -d --build
```

Ouvre ensuite http://localhost:8095.

## Animer

Une frame contient une ou plusieurs étapes. La lecture montre toutes les étapes d'une frame, puis passe à la frame suivante.

1. Dessine une frame (touche F) et ce qu'elle contient. C'est l'étape 1.
2. Dans la barre du bas, clique « Ajouter une étape ». Elle garde tout ce qui est affiché.
3. Déplace, recolore, ajoute ou supprime ce que tu veux. Les étapes d'avant ne bougent pas.
4. Clique « Lire ». Flèches du clavier pour avancer et reculer, Échap pour revenir au dessin.

![La lecture, à l'étape 4](docs/play.png)

| Tu veux | Tu fais |
|---|---|
| Voir ou changer une étape | Clique sa vignette dans la barre du bas |
| Voir ce qui change | Regarde l'orange : ancienne place en pointillé, contour pour ce qui arrive, barre pour ce qui part |
| Corriger un objet à toutes les étapes | Change-le à l'étape 1. Les étapes suivantes suivent, sauf pour ce qu'elles changent déjà |
| Remettre un objet comme à l'étape d'avant | Choisis-le, puis « Annuler le changement » en haut à droite |
| Faire arriver un objet à une autre étape | Choisis-le, puis change « Arrive à l'étape » |
| Animer une flèche | Choisis-la, puis « Effet » : se dessine, fondu, pointillés qui défilent, point qui parcourt |
| Montrer une vidéo ou un GIF | Glisse le fichier MP4, WebM ou GIF dans la frame. Le dessin montre sa première image, et il démarre quand son étape arrive |
| Montrer une vidéo YouTube | Copie son adresse et colle-la dans le dessin avec Ctrl+V. Elle démarre aussi quand son étape arrive |
| Zoomer sur une partie | Dessine un rectangle qui contient le texte « caméra » : il est caché, et la vue se cadre sur lui |
| Choisir un format : ordinateur, téléphone, carré, projecteur | Clique le bord de la frame, puis change « Format » en haut à droite. Le dessin ne bouge pas : replace ce qui dépasse |
| Donner à une frame la taille d'une autre | Choisis la frame, puis « Même taille que » |
| Taper une taille exacte | Choisis la frame, puis Alt+/ : change W (largeur) et H (hauteur) |
| Changer toute la vue | Choisis la frame et duplique-la avec Ctrl+D, puis change la copie |
| Gagner de la place | Clique « Étapes » pour replier la barre |

Les frames se lisent dans l'ordre de leurs noms : 01, 02, 03. Une frame dupliquée est une copie de l'étape affichée : un changement fait ensuite dans l'une ne passe pas dans l'autre.

**D'une frame à l'autre** :

- Un objet lié glisse, change de taille et de couleur. Un objet sans lien apparaît ou disparaît en fondu.
- Dupliquer une frame crée les liens. Dupliquer un objet seul donne un nouvel objet, sans lien.
- **Voir un lien** : choisis un objet, ses copies liées sont entourées.
- **Lier à la main** : choisis un objet, puis Maj+clic sur un autre, dans une autre frame, et clique « Lier ».
- **Retirer un lien** : choisis l'objet et clique « Délier ».

La lecture ne modifie jamais ton dessin.

## Partager

Menu, puis « Copier le lien de lecture ». La personne qui l'ouvre voit la présentation, puis le dessin. Elle ne peut rien changer et n'a pas besoin de mot de passe.

- Elle voit tes changements quand elle recharge la page.
- « Arrêter le partage », dans le même menu, coupe le lien.
- L'app répond seulement sur ce PC : le lien ne marche pas encore sur une autre machine.

## Mettre un mot de passe

1. Dans le dossier du projet, crée un fichier `.env` avec cette ligne :

	```
	APP_PASSWORD='ton mot de passe'
	```

2. Relance `docker compose up -d`.

Chaque navigateur le demande une fois, puis tous les 30 jours. Changer le mot de passe ferme tous les navigateurs ouverts. Les liens de lecture et Claude Code marchent sans lui.

## Ce que tu peux faire

- **Dessiner** avec l'éditeur Excalidraw complet, en français, en thème clair ou sombre selon ton système.
- **Ne jamais enregistrer** : chaque modification est sauvegardée toute seule.
- **Garder une copie** : Ctrl+S télécharge la scène avec toutes ses étapes. « Ouvrir » la remet à la place du dessin.
- **Avoir plusieurs scènes** : menu, puis « Nouvelle scène… ». La croix à côté d'un nom supprime la scène pour toujours.
- **Garder tes scènes pour toi** : chaque navigateur a son propre espace, sans compte.
- **Retrouver ton espace dans un autre navigateur** : menu, puis « Copier mon lien d'accès ». Garde ce lien, car lui seul rend l'accès à tes scènes.
- **Demander à Claude Code de dessiner et d'animer** : menu, puis « Connecter Claude Code », et colle la commande dans un terminal. Garde la scène ouverte dans un onglet pendant que Claude travaille.
- **Lui faire ajouter des médias** : donne-lui le chemin d'une image, d'un GIF ou d'une vidéo, ou une adresse YouTube.
- **Modifier une scène avec un autre outil** : l'éditeur ouvert se met à jour tout seul, et Ctrl+Z annule le changement.

Tes scènes sont dans le dossier `spaces/`. Copie ce dossier pour les sauvegarder.

**Scène reçue de quelqu'un** : elle peut contenir des textes écrits pour tromper Claude. Regarde-la avant de lui demander de travailler dessus.

Le fonctionnement interne est décrit dans [`docs/architecture.md`](docs/architecture.md).
