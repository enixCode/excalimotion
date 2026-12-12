# excali-motion

Dessine dans Excalidraw, ajoute des étapes, clique « Lire » : ton schéma s'anime. Pour un cours, une présentation ou une vidéo.

![Une question part de l'utilisateur, passe par l'agent, le LLM et l'outil, puis la réponse revient](docs/demo.gif)

- **L'éditeur Excalidraw complet**, en français, avec une barre d'étapes en bas.
- **Une animation sans réglage** : tu déplaces un objet à l'étape suivante, et il glisse jusqu'à sa nouvelle place.
- **Des flèches animées** : elles se dessinent, défilent en pointillés, ou un point les parcourt.
- **Des vidéos, des GIF et YouTube** dans le dessin, qui démarrent à leur étape.
- **Un lien de lecture** pour montrer une scène sans permettre de la changer.
- **Claude Code** peut dessiner et animer à ta place, pendant que tu regardes.
- **Tes dessins restent sur ton PC** : ni compte, ni service en ligne.

## Installer

Il faut [Docker](https://docs.docker.com/get-started/get-docker/) et Git.

```
git clone https://github.com/enixCode/excali-motion.git
cd excali-motion
docker compose up -d --build
```

Ouvre http://localhost:8095. Une scène d'exemple t'attend : clique « Lire ».

| Tu veux | Dans le dossier du projet |
|---|---|
| Arrêter l'app | `docker compose down` |
| La mettre à jour | `git pull`, puis `docker compose up -d --build` |
| Sauvegarder tes scènes | Copie le dossier `spaces/` |

## Ta première animation

1. Dessine une frame (touche F) et ce qu'elle contient. C'est l'étape 1.
2. Dans la barre du bas, clique « Ajouter une étape ». Elle garde tout ce qui est affiché.
3. Déplace, recolore, ajoute ou supprime ce que tu veux. L'étape 1 ne bouge pas.
4. Clique « Lire ». Les flèches du clavier avancent et reculent, Échap revient au dessin.

![L'éditeur à l'étape 2. En bas, les étapes. En orange, ce qui change](docs/editor.png)

L'orange montre ce qui change à l'étape affichée. Il n'apparaît pas à la lecture.

Formats, zoom, liens entre deux frames, vidéos : tout est dans le [guide](docs/guide.md).

## Partager

Menu, puis « Copier le lien de lecture ». La personne voit la présentation, puis le dessin, sans rien pouvoir changer. « Arrêter le partage » coupe le lien.

## Dessiner avec Claude Code

1. Menu, puis « Connecter Claude Code » : une commande est copiée.
2. Colle-la dans un terminal, puis relance Claude Code.
3. Garde la scène ouverte dans un onglet et demande, par exemple : « Dans la scène demo, ajoute une frame qui explique le RAG en 4 étapes. »

Ctrl+Z annule ce que Claude a fait.

## À savoir

- **L'app répond seulement sur ton PC**, et un lien de lecture aussi. Elle n'est pas prête pour une mise en ligne : il manque HTTPS.
- **Tes scènes et tes vidéos prennent 10 Go au plus**, une limite que tu peux [changer](docs/guide.md#changer-la-limite-de-place).
- **Plusieurs personnes sur ce PC** : mets un [mot de passe](docs/guide.md#mettre-un-mot-de-passe).
- **Ton lien d'accès** (menu, « Copier mon lien d'accès ») : garde-le, car lui seul rend tes scènes dans un autre navigateur.
- **Une scène reçue de quelqu'un** peut contenir un texte écrit pour tromper Claude. Regarde-la avant de le faire travailler dessus.

## En savoir plus

- [Guide](docs/guide.md) : tous les gestes, le mot de passe, le dépannage.
- [Architecture](docs/architecture.md) : le fonctionnement interne, les choix et les limites.

Projet indépendant, construit avec [Excalidraw](https://github.com/excalidraw/excalidraw) et sans lien avec son équipe.
