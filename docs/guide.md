# Guide

## Les étapes

Une frame contient une ou plusieurs étapes. La lecture montre toutes les étapes d'une frame, puis passe à la frame suivante. Elle ne modifie jamais ton dessin.

| Tu veux | Tu fais |
|---|---|
| Voir ou changer une étape | Clique sa vignette dans la barre du bas |
| Voir ce qui change | Regarde l'orange : ancienne place en pointillé, contour pour ce qui arrive, barre pour ce qui part |
| Corriger un objet à toutes les étapes | Change-le à l'étape 1. Les étapes suivantes suivent, sauf pour ce qu'elles changent déjà |
| Remettre un objet comme à l'étape d'avant | Choisis-le, puis « Annuler le changement » en haut à droite |
| Faire arriver un objet à une autre étape | Choisis-le, puis change « Arrive à l'étape » |
| Animer une flèche | Choisis-la, puis « Effet » : se dessine, fondu, pointillés qui défilent, point qui parcourt |
| Zoomer sur une partie | Dessine un rectangle qui contient le texte « caméra » : il est caché, et la vue se cadre sur lui |
| Gagner de la place | Clique « Étapes » pour replier la barre |

## Les frames

Les frames se lisent dans l'ordre de leurs noms : 01, 02, 03.

| Tu veux | Tu fais |
|---|---|
| Changer toute la vue | Choisis la frame et duplique-la avec Ctrl+D, puis change la copie |
| Choisir un format : ordinateur, téléphone, carré, projecteur | Clique le bord de la frame, puis change « Format » en haut à droite. Le dessin ne bouge pas : replace ce qui dépasse |
| Donner à une frame la taille d'une autre | Choisis la frame, puis « Même taille que » |
| Taper une taille exacte | Choisis la frame, puis Alt+/ : change W (largeur) et H (hauteur) |

Une frame dupliquée est une copie de l'étape affichée : un changement fait ensuite dans l'une ne passe pas dans l'autre.

**D'une frame à l'autre**, un objet lié glisse, change de taille et de couleur. Un objet sans lien apparaît ou disparaît en fondu.

- Dupliquer une frame crée les liens. Dupliquer un objet seul donne un nouvel objet, sans lien.
- **Voir un lien** : choisis un objet, ses copies liées sont entourées.
- **Lier à la main** : choisis un objet, puis Maj+clic sur un autre, dans une autre frame, et clique « Lier ».
- **Retirer un lien** : choisis l'objet et clique « Délier ».

## Les vidéos et les GIF

| Tu veux | Tu fais |
|---|---|
| Montrer une vidéo ou un GIF | Glisse le fichier MP4, WebM ou GIF dans la frame. Le dessin montre sa première image, et il démarre quand son étape arrive |
| Montrer une vidéo YouTube | Copie son adresse et colle-la dans le dessin avec Ctrl+V. Elle démarre aussi quand son étape arrive |

Un fichier fait 500 Mo au plus. YouTube demande Internet, le reste non.

## Les scènes

- **Rien à enregistrer** : chaque modification est sauvegardée toute seule.
- **Avoir plusieurs scènes** : menu, puis « Nouvelle scène… ». La croix à côté d'un nom supprime la scène pour toujours.
- **Garder une copie** : Ctrl+S télécharge la scène avec toutes ses étapes. « Ouvrir » la remet à la place du dessin.
- **Garder tes scènes pour toi** : chaque navigateur a son propre espace, sans compte.
- **Retrouver ton espace dans un autre navigateur** : menu, puis « Copier mon lien d'accès ». Ne donne ce lien à personne, car il permet de tout changer.
- **Modifier une scène avec un autre outil** : l'éditeur ouvert se met à jour tout seul, et Ctrl+Z annule le changement.

## Le lien de lecture

- La personne qui l'ouvre n'a pas besoin de mot de passe. Elle voit tes changements quand elle recharge la page.
- Toute personne qui reçoit le lien voit la scène, même si quelqu'un d'autre le lui a transmis.
- « Arrêter le partage », dans le menu, coupe le lien pour tous. Un nouveau partage donne un autre lien.
- L'app répond seulement sur ce PC : le lien ne marche pas encore sur une autre machine.

## Claude Code

- Garde la scène ouverte dans un onglet pendant que Claude travaille : c'est l'éditeur qui dessine.
- Pour ajouter un média, donne à Claude le chemin d'une image, d'un GIF ou d'une vidéo, ou une adresse YouTube.
- La commande de connexion contient la clé de ton espace : ne la partage pas.

## Mettre un mot de passe

1. Dans le dossier du projet, crée un fichier `.env` avec cette ligne :

	```
	APP_PASSWORD='ton mot de passe'
	```

2. Relance `docker compose up -d`.

Chaque navigateur le demande une fois, puis tous les 30 jours. Changer le mot de passe ferme tous les navigateurs ouverts. Les liens de lecture et Claude Code marchent sans lui.

## Changer la limite de place

Toutes les scènes et les vidéos réunies prennent 10 Go au plus. Pour changer cette limite, ajoute une ligne au même fichier `.env`, en Go, puis relance `docker compose up -d` :

```
MAX_DISK_GB=50
```

Supprimer une scène libère la place de ses vidéos, sauf si une autre scène les montre aussi. Retirer une vidéo du dessin ne libère rien, car Ctrl+Z peut la remettre.

## Dépannage

| Problème | Solution |
|---|---|
| « Plus de place » | Supprime une scène, ou change la limite de place |
| Le port 8095 est déjà pris | Remplace `8095` dans `compose.yaml`, puis relance `docker compose up -d` |
| Sous Linux, « Le serveur ne peut pas créer ton espace » | Le serveur écrit avec l'utilisateur 1000 : `sudo chown -R 1000:1000 spaces` |
| « Ton espace n'existe plus sur le serveur » | Le dossier `spaces/` a été vidé ou déplacé. Remets ta sauvegarde, ou crée un nouvel espace |
| Claude demande d'ouvrir un onglet | Ouvre la scène dans ton navigateur, puis redemande |
