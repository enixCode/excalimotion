# excali-motion : architecture

Le schéma des services est dans [`services.svg`](../services.svg).

- **Écrit** : l'éditeur et sa barre d'étapes, les espaces et leur lien d'accès, le mot de passe, le lien de lecture, la synchronisation avec les fichiers, la connexion de Claude Code, la lecture animée, les vidéos, les GIF et YouTube.
- **Reste à écrire** : la lecture dans une iframe, le partage d'une scène en modification, l'export vidéo.

## Principe

- **Le navigateur dessine tout** : édition, animation, conversion des éléments, mesure du texte.
- **Le serveur garde les fichiers** : il fusionne les modifications, écrit `spaces/` et prévient les onglets ouverts.
- **Pas de compte** : un mot de passe ouvre l'app, puis un UUID ouvre un espace.
- **Un fichier `.excalidraw` par scène** : il reste lisible par excalidraw.com.

## Services

| Conteneur | Image | Rôle |
|---|---|---|
| `web` | `nginx:1.30.6-alpine` | Donne la page et les polices, relaie `/api` et `/mcp`. Seul port ouvert : `127.0.0.1:8095` |
| `server` | `node:26-slim` | Vérifie l'accès, lit, fusionne et écrit les scènes, prévient les onglets, répond à Claude Code |

Le dossier `spaces/` du projet est monté dans `server`.

## Fichiers

```
spaces/
  demo.excalidraw          copiée dans chaque nouvel espace
  shares.json              liens de lecture
  7f3a…/                   un dossier par utilisateur, nommé par sa clé
    demo.excalidraw
    llm.excalidraw
    media/                 vidéos et GIF de ses scènes
```

Seule `demo.excalidraw` est dans git. Le reste de `spaces/` est ignoré, car le nom d'un dossier est une clé d'accès.

## Accès

| Accès | Il ouvre | Où il est gardé |
|---|---|---|
| **Mot de passe** | L'app. Sans lui, aucune donnée ne sort, sauf par un lien de lecture | Variable `APP_PASSWORD` du conteneur `server`. Vide, l'app s'ouvre sans |
| **Clé d'espace** (UUID) | Toutes les scènes d'un utilisateur, en lecture et en modification | localStorage de son navigateur, réglage MCP de son Claude Code |
| **Lien de lecture** (UUID) | Une seule scène, sans mot de passe et sans rien pouvoir changer | `shares.json` |

- **Session** : un bon mot de passe pose un cookie signé avec lui (`HttpOnly`, `SameSite=Lax`), valable 30 jours. Changer le mot de passe ferme toutes les sessions.
- **Essais à la chaîne** : `web` accepte 6 essais d'affilée par adresse IP, puis 10 par minute.
- **Claude Code** n'a pas le mot de passe : sa clé d'espace suffit pour `/mcp`, et une adresse de `upload_url` pour un envoi.
- **Première visite** : le serveur crée l'espace et renvoie la clé. Le navigateur la garde.
- **Autre navigateur ou données effacées** : le lien `/open#<clé>` rend l'accès. L'éditeur propose de copier ce lien.
- **Lien de lecture** : `/view#<jeton>`. La réponse ne contient ni la clé de l'espace, ni les éléments supprimés, ni les fichiers des autres scènes.
- **Arrêter un partage** : le lien ne marche plus. Une page déjà ouverte garde ce qu'elle affiche. Un nouveau partage donne un autre lien.
- **Journaux** : la partie d'une adresse après `#` n'est jamais envoyée au serveur, et `web` n'écrit pas les adresses de `/api`.
- **Deviner une clé** : aucune route ne liste les espaces ni les liens, et un UUID aléatoire a 2^122 valeurs possibles.
- **Autre site ouvert dans le même navigateur** : `web` refuse tout domaine autre que `localhost`, et `server` refuse toute demande qui n'est pas du JSON. Un autre site ne peut donc ni lire ni écrire une scène.

`shares.json` contient une ligne par lien :

```json
{ "c41d…": { "space": "7f3a…", "scene": "llm" } }
```

Limites :

- Toute personne qui reçoit un lien ou une clé peut l'utiliser et le transmettre.
- Le port reste limité à ce PC, donc un lien de lecture aussi. Pour un accès depuis une autre machine, HTTPS est obligatoire, sinon le mot de passe et la clé se lisent sur le réseau.

## Une seule forme de modification

Chaque modification est une liste d'éléments avec leur numéro de version, quelle que soit son origine.

| Origine | Chemin |
|---|---|
| L'éditeur | Onglet, puis `server` |
| Claude Code, par MCP | `server`, puis les onglets ouverts, qui calculent les éléments sans rien changer. La première réponse revient à `server` |
| Un outil qui modifie le fichier (VS Code, git) | Fichier, puis `server` |

Pour chaque modification, `server` fait toujours la même chose :

1. Garder la version la plus haute de chaque élément. C'est la règle de fusion d'Excalidraw (`reconcileElements`).
2. Écrire le fichier.
3. Prévenir tous les autres onglets ouverts sur la scène.

Conséquences :

- Deux onglets modifient une scène sans s'écraser. S'ils modifient le même élément, la version la plus haute gagne.
- Un onglet ne recharge jamais sa propre sauvegarde.
- Ctrl+Z annule une modification de Claude, mais pas celle d'un autre onglet.

Docker Desktop ne signale pas les changements d'un dossier placé sous `C:\`. `server` relit donc la date du fichier toutes les 300 ms.

Si un outil laisse un fichier illisible, `server` ne l'écrase pas. L'éditeur affiche le problème et garde les modifications jusqu'à la réparation ou la suppression du fichier.

## Modules

```
excali-motion/
  compose.yaml
  Dockerfile           page construite par Vite, image nginx, image node
  nginx.conf
  index.html
  src/                 dans le navigateur
    main.tsx           /edit, /view et /open
    space.ts           clé dans localStorage, liens, commande pour Claude Code
    theme.ts           clair ou sombre, selon l'ordinateur
    Login.tsx          demande le mot de passe
    View.tsx           page d'un lien de lecture
    Editor.tsx         l'éditeur Excalidraw, son menu, le panneau d'animation
    Timeline.tsx       barre des étapes et ses vignettes
    Traces.tsx         ce qui change à l'étape affichée, en orange sur le dessin
    doc.ts             la scène complète, l'étape affichée, annuler et rétablir
    steps.ts           règles des étapes, sans navigateur
    sync.ts            envoie et reçoit les modifications
    jobs.ts            exécute les demandes de Claude : modification, image
    edit.ts            transforme le format court de Claude en éléments Excalidraw
    arrow.ts           tracé d'une flèche entre deux éléments
    links.ts           lien, étapes et effet de chaque objet
    formats.ts         formats des frames et calcul de leur taille
    media.ts           ajoute une vidéo ou un GIF, extrait sa première image
    play/
      frames.ts        liste des étapes, pièces et cadrage de chacune
      stage.ts         dessin des pièces et passage d'une étape à l'autre
      Player.tsx       fenêtre de lecture, clavier et boutons
  server/
    main.ts            routes HTTP
    spaces.ts          espaces
    shares.ts          liens de lecture
    room.ts            limite de place sur le disque
    names.ts           noms de scène et de fichier permis
    media.ts           enregistre les fichiers, donne à Claude une adresse d'envoi
    scenes.ts          fichiers, fusion, surveillance
    mcp.ts             outils de Claude Code
    jobs.ts            demande un travail aux onglets ouverts
    short.ts           format court lu par Claude
    check.ts           défauts de placement signalés à Claude
  tests/
  spaces/
```

## Étapes, liens et effets

Tout est dans `customData`, le champ qu'Excalidraw réserve aux applications. Un fichier `.excalidraw` contient donc toutes les étapes.

| Champ | Sens | Sans ce champ |
|---|---|---|
| `key` | Deux objets de même clé sont le même objet, à deux moments | Pas de lien |
| `step` | L'étape de la frame où l'objet arrive | Étape 1 |
| `until` | La dernière étape où l'objet est là | Il reste jusqu'à la fin |
| `effect` | Pour une flèche : `draw`, `fade`, `flow` ou `dot` | `draw` |
| `steps` | Sur une frame : son nombre d'étapes, même si rien ne change à la dernière | La dernière étape où un objet change |

**Un objet qui change a deux versions** : deux éléments de même clé dans la même frame. À son étape, la seconde prend la place de la première. Rien n'est écrit pour un objet qui ne change pas.

`doc.ts` garde la scène complète. L'éditeur reçoit seulement ce qu'on voit à l'étape affichée, et ce qu'il change est reporté dans la scène à la fin de chaque geste :

| L'utilisateur | La scène |
|---|---|
| Change un objet à l'étape n | L'état d'avant devient une version à part, pour les étapes 1 à n - 1 |
| Change un objet à une étape où il a déjà changé | Cette version est modifiée |
| Change un objet qui change encore plus loin | Les versions suivantes prennent la correction, sauf pour ce qu'elles changent elles-mêmes |
| Supprime un objet à l'étape n | Il reçoit `until` = n - 1 |
| Ajoute un objet à l'étape n | Il reçoit `step` = n |
| Déplace une frame | Tous ses objets la suivent, à toutes les étapes |
| Ajoute ou supprime une étape | Les étapes suivantes sont décalées et gardent leur dessin |

- **Flèches** : une flèche d'une étape cachée suit aussi la boîte déplacée. Une flèche coudée cachée garde son tracé.
- **Annuler et rétablir** : `doc.ts` a son propre historique, car celui d'Excalidraw ne connaît pas les étapes cachées. Les boutons et les raccourcis sont ceux d'Excalidraw, et l'éditeur revient à l'étape du changement.
- **Enregistrer et ouvrir** : Ctrl+S est remplacé, car Excalidraw n'enregistrerait que l'étape affichée. Un fichier ouvert remplace toute la scène.

Un lien entre deux frames n'est jamais deviné, ni par le texte ni par la position.

| Action | Effet sur la clé |
|---|---|
| Dupliquer une frame (Ctrl+D, Alt+glisser, copier et coller) | La copie contient l'étape affichée, en une seule étape. Chaque objet et sa copie ont la même clé |
| Dupliquer un objet seul | La copie n'a pas de clé |
| « Lier » | Les objets choisis prennent la même clé. Dans une frame et à une étape, une clé désigne un seul objet : l'ancien la perd |
| « Délier » | L'objet choisi n'est plus lié aux autres frames. Ses propres versions restent liées |
| `key` dans `edit_scene` | Claude pose la clé, ou la retire avec un texte vide |

## Lecture animée

1. Excalidraw dessine chaque objet en SVG (`exportToSvg`), une seule fois. Le texte d'une boîte est une pièce à part, pour ne pas se déformer.
2. Le navigateur passe d'une étape à l'autre avec Web Animations, en 0,7 s.
3. L'étape suivante est dessinée d'avance.

| Pièce | Passage |
|---|---|
| Liée, même forme | Le tracé, les couleurs, la place et la taille passent de l'une à l'autre |
| Liée, autre forme (hachures, autre texte) | Fondu de l'une à l'autre, en se déplaçant |
| Nouvelle | Entre en fondu, de haut en bas puis de gauche à droite. Une flèche entre en dernier, avec son effet |
| Retirée | Sort en fondu |

| Effet d'une flèche | Moyen |
|---|---|
| `draw` | Un masque suit le tracé et découvre le trait |
| `fade` | Opacité |
| `flow` | Trait pointillé, `stroke-dashoffset` en boucle |
| `dot` | Un rond suit le tracé (`offset-path`), en boucle |

- **Même tremblé partout** : Excalidraw change le trait à main levée à chaque duplication. La lecture garde celui de la première frame lue, donc un objet qui n'a pas changé reste immobile.
- **Rien n'est écrit** : le lecteur reçoit les éléments et n'a pas accès à `sync.ts`. Il retient aussi le clavier, que l'éditeur écoute dans toute la page.
- **Fluidité mesurée** en 1920 × 1080 sur un Intel Iris Xe, avec 30 objets en mouvement : 60 images par seconde tant que 10 objets au plus changent de forme en même temps, environ 30 au-delà.
- **Navigateur sans la propriété CSS `d`** : un objet qui change de taille passe en fondu au lieu de se transformer.

## Vidéos, GIF et YouTube

1. Une vidéo déposée est envoyée au serveur, qui l'écrit dans `media/` sous l'empreinte de son contenu : `<empreinte>.mp4`.
2. Excalidraw reçoit une image ordinaire, la première du film, avec ce nom comme identifiant de fichier (`generateIdForFile`).
3. À la lecture, une image dont l'identifiant finit par `.mp4`, `.webm` ou `.gif` est remplacée par le vrai fichier.

- Dans l'éditeur, c'est donc une image : calques, taille, rotation, étapes et liens marchent sans code de plus.
- **YouTube** : Excalidraw garde l'adresse dans un élément `embeddable`. La lecture reprend la page que son export fabrique, et seulement si elle vient de `https://www.youtube.com/embed/`. Un autre site reste un simple lien.
- **Claude** envoie ses fichiers avec `curl` à l'adresse donnée par `upload_url`. L'onglet ouvert extrait la première image, puis `edit_scene` ajoute l'élément.
- Le film d'un objet lié est le même à chaque étape : il continue pendant que l'objet se déplace (`moveBefore` pour YouTube, sinon la vidéo recommencerait).
- Une vidéo démarre quand elle arrive, avec le son, une seule fois. Elle s'arrête quand elle sort. Un GIF tourne en boucle.
- 500 Mo au plus par fichier. Le serveur l'écrit au fur et à mesure, sans le garder en mémoire.
- **Limites** : Ctrl+Z ne retire pas une image ou une vidéo déposée (comportement d'Excalidraw 0.18, Suppr la retire), un recadrage est ignoré à la lecture, et un fichier retiré d'une scène reste dans `media/` jusqu'à la suppression de la scène. YouTube demande Internet, et recommence à chaque déplacement dans un navigateur sans `moveBefore`.

## Sécurité des fichiers

| Risque | Protection |
|---|---|
| Fichier piégé qui attaque un programme de conversion | Le serveur n'ouvre jamais un fichier : seul le navigateur le lit, dans son bac à sable |
| Page web ou script déguisé en vidéo | Six types permis, SVG refusé, type imposé par l'extension et `nosniff` |
| Nom de fichier qui sort du dossier | Le nom est l'empreinte du contenu, jamais celui donné par l'utilisateur |
| Serveur utilisé pour atteindre le réseau local | Le serveur ne télécharge rien : Claude télécharge lui-même, puis envoie |
| Clé de l'espace vue par Claude pendant un envoi | Adresse d'envoi à part, valable 10 minutes, qui ne permet de rien lire |
| Site web qui appelle le serveur local | Port limité à ce PC, nom de domaine vérifié, aucun droit donné aux autres sites |
| Adresse piégée dans une scène reçue | Seul YouTube est ouvert à la lecture, dans une fenêtre isolée (`sandbox`) |
| Disque rempli par une personne | `spaces/` est limité à `MAX_DISK_GB` (10 Go par défaut), tous espaces réunis. Une fois plein, un dessin qui diminue est encore enregistré |

Avant une mise en ligne : HTTPS et un mot de passe, sinon un inconnu peut créer des espaces et prendre toute cette place.

## Pages

| Adresse | Rôle |
|---|---|
| `/edit/<scène>` | L'éditeur, sur une scène de son propre espace, avec la clé du localStorage |
| `/view#<jeton>` | Une scène partagée : la présentation, puis le dessin en lecture seule |
| `/open#<clé>` | Enregistre la clé dans ce navigateur |

## Routes

Sans mot de passe : `login`, `uploads`, `shares` et `/mcp`. Toutes les autres répondent 401 sans session.

| Route | Rôle |
|---|---|
| `POST /api/login` | Vérifie le mot de passe et ouvre une session |
| `POST /api/spaces` | Crée un espace et renvoie sa clé |
| `GET /api/spaces/:key` | Les scènes de l'espace, et celles qui sont partagées |
| `POST /api/spaces/:key/media` | Enregistre un fichier et renvoie son nom |
| `PUT /api/uploads/:id/:name` | Même chose pour Claude, avec une adresse valable 10 minutes |
| `GET /api/spaces/:key/media/:name` | Le fichier, entier ou en partie (`Range`) |
| `GET /api/spaces/:key/:scene/events` | Flux vers l'onglet : scène complète, puis modifications, demandes de Claude et suppression |
| `POST /api/spaces/:key/:scene/changes` | Modifications d'un onglet |
| `DELETE /api/spaces/:key/:scene` | Supprime la scène, son lien de lecture et les fichiers qu'elle est seule à montrer. Ses onglets ouverts passent à une autre scène |
| `POST` et `DELETE /api/spaces/:key/:scene/share` | Donne le jeton de lecture de la scène, ou arrête son partage |
| `GET /api/shares/:token` | La scène partagée |
| `GET /api/shares/:token/media/:name` | Un fichier, seulement s'il est dans cette scène |
| `POST /api/jobs/:id` | Réponse d'un onglet à une demande de Claude. `:id` est un UUID à usage unique |
| `/mcp` | Connexion de Claude Code, avec la clé d'espace dans l'en-tête `Authorization` |

## Connexion de Claude Code

Le menu de l'éditeur, « Connecter Claude Code », copie cette commande avec la clé de l'espace :

```
claude mcp add --scope user --transport http excali-motion http://localhost:8095/mcp --header "Authorization: Bearer <clé>"
```

| Outil | Ce que Claude obtient |
|---|---|
| `list_scenes` | Les scènes de l'espace et leurs frames |
| `read_scene` | Les éléments d'une frame, un par ligne : identifiant, type, texte, position dans la frame, taille, style. Sans frame précisée : les textes de chaque frame |
| `upload_url` | Une adresse pour envoyer une image, un GIF ou une vidéo de ce PC |
| `edit_scene` | Ajouter, modifier ou supprimer des boîtes, textes, flèches, images, vidéos et frames, sans JSON Excalidraw. La réponse donne seulement les valeurs calculées par l'éditeur et les défauts de placement |
| `view_scene` | L'image PNG d'une frame ou de toute la scène. Réservée aux cas que le calcul ne voit pas : frame très chargée, photo, dessin à main levée |

Règles de `edit_scene` :

- Un identifiant connu modifie l'élément, et les champs absents gardent leur valeur. Un nouvel identifiant ajoute un élément.
- Une demande est appliquée en entier, ou pas du tout si une partie est fausse.
- Une flèche reliée (`from`, `to`) suit ses éléments. Le texte d'une boîte reste centré.
- `key`, `step`, `until` et `effect` règlent l'animation. La même `key` désigne le même objet, dans deux frames ou à deux étapes.
- `view_scene` montre la dernière étape, ou celle du paramètre `step`.

Défauts signalés, sur les éléments changés seulement. Ce sont des avertissements : le dessin est toujours fait comme demandé.

| Signalé | Pas signalé, car souvent voulu |
|---|---|
| Un élément touche ou dépasse le bord de sa frame | Un fond qui remplit toute la frame |
| Deux textes se superposent | Des boîtes qui se chevauchent |
| Deux boîtes sont décalées de 1 à 5 px | Une flèche qui passe sur des boîtes |

## Limites de Claude Code

`edit_scene` et `view_scene` demandent un onglet ouvert. Sans onglet, l'outil répond par l'adresse à ouvrir.

## Dépendances

| Besoin | Choix | Alternatives | Raison |
|---|---|---|---|
| Serveur HTTP | Hono 4.13 et `@hono/node-server` 2.1 | Fastify 5.12, Express 5.3 | Aucune dépendance, flux inclus |
| MCP | `@modelcontextprotocol/server` 2.5 | `fastmcp` 4.30, `@modelcontextprotocol/sdk` 1.32 | SDK officiel actuel, se branche sur Hono sans adaptateur |
| Validation | `zod` 4.6 | Valibot, ArkType | Déjà apporté par le SDK MCP |
| Dessin pendant la lecture | `exportToSvg` d'Excalidraw | `excalidraw-animate` 0.7, deuxième éditeur en lecture seule | Mêmes traits que l'éditeur. `excalidraw-animate` dessine une scène trait par trait, sans passage entre frames |
| Accès | Cookie signé et comparaison à temps constant, inclus dans Hono | Authelia, oauth2-proxy, `auth_basic` de nginx | Aucun paquet. `auth_basic` bloquerait Claude Code et les liens de lecture |
| Prévenir le navigateur | Server-Sent Events, inclus dans Hono | WebSocket (`ws`), Socket.IO | Aucun paquet, reconnexion automatique |
| Animation | Web Animations, inclus dans le navigateur | anime.js 5, GSAP 3.15, Motion 15 | Aucun paquet. Ces bibliothèques ne font ni les liens entre objets ni l'ordre des calques, et GSAP n'est pas sous licence libre |
| Tests | `node --test` | Vitest, Jest | Inclus dans Node |
| Version de Node | 26, maintenue jusqu'en avril 2029 | 24 (avril 2028), 22 (avril 2027) | Exécute TypeScript sans étape de construction |

Paquets fixés par le projet : `@excalidraw/excalidraw` 0.18.1 (version exacte), React 19, Vite 8 avec `@vitejs/plugin-react`, TypeScript 7 et les types `@types/node`, `@types/react`, `@types/react-dom`.

Tous les paquets s'installent dans les conteneurs. Les polices sont servies par `web`, donc l'éditeur fonctionne sans Internet.
