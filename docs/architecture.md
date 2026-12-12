# excali-motion : architecture

Le schéma des services est dans [`services.svg`](../services.svg).

- **Écrit** : l'éditeur, les espaces et leur lien d'accès, la synchronisation avec les fichiers, la connexion de Claude Code, la grille numérotée.
- **Reste à écrire** : la lecture animée (`play/`), les liens de partage (`shares.json`), l'export vidéo.

## Principe

- **Le navigateur dessine tout** : édition, animation, conversion des éléments, mesure du texte.
- **Le serveur garde les fichiers** : il fusionne les modifications, écrit `spaces/` et prévient les onglets ouverts.
- **Un UUID ouvre l'accès** : ni compte, ni mot de passe.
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
  shares.json              liens de partage
  7f3a…/                   un dossier par utilisateur, nommé par sa clé
    demo.excalidraw
    llm.excalidraw
```

Seule `demo.excalidraw` est dans git. Le reste de `spaces/` est ignoré, car le nom d'un dossier est une clé d'accès.

## Accès

| UUID | Il ouvre | Où il est gardé |
|---|---|---|
| **Clé d'espace** | Toutes les scènes d'un utilisateur, en lecture et en modification | localStorage de son navigateur, réglage MCP de son Claude Code |
| **Lien de modification** | Une seule scène | `shares.json`, et le localStorage de la personne invitée |
| **Lien de lecture** | Une seule scène, en lecture animée | `shares.json`, et l'iframe qui l'affiche |

- **Première visite** : le serveur crée l'espace et renvoie la clé. Le navigateur la garde.
- **Autre navigateur ou données effacées** : le lien `/open#<clé>` rend l'accès. La partie après `#` n'est jamais envoyée au serveur. L'éditeur propose de copier ce lien.
- **Arrêter un partage** : supprimer le lien coupe l'accès tout de suite, y compris pour les onglets ouverts.
- **Deviner une clé** : aucune route ne liste les espaces ni les liens, et un UUID aléatoire a 2^122 valeurs possibles.
- **Autre site ouvert dans le même navigateur** : `web` refuse tout domaine autre que `localhost`, et `server` refuse toute demande qui n'est pas du JSON. Un autre site ne peut donc ni lire ni écrire une scène.

`shares.json` contient une ligne par lien. `access` vaut `read` ou `edit` :

```json
{ "c41d…": { "space": "7f3a…", "scene": "llm", "access": "edit" } }
```

Limites :

- Toute personne qui reçoit un lien ou une clé peut l'utiliser et le transmettre.
- Le port reste limité à ce PC. Pour un accès depuis une autre machine, HTTPS est obligatoire, sinon la clé se lit sur le réseau. Toute personne qui atteint l'adresse pourra aussi créer un espace.

## Une seule forme de modification

Chaque modification est une liste d'éléments avec leur numéro de version, quelle que soit son origine.

| Origine | Chemin |
|---|---|
| L'éditeur, chez le propriétaire ou une personne invitée | Onglet, puis `server` |
| Claude Code, par MCP | `server`, puis les onglets ouverts, qui calculent les éléments sans rien changer. La première réponse revient à `server` |
| Un outil qui modifie le fichier (VS Code, git) | Fichier, puis `server` |

Pour chaque modification, `server` fait toujours la même chose :

1. Garder la version la plus haute de chaque élément. C'est la règle de fusion d'Excalidraw (`reconcileElements`).
2. Écrire le fichier.
3. Prévenir tous les autres onglets ouverts sur la scène.

Conséquences :

- Deux personnes modifient une scène partagée sans s'écraser. Si elles modifient le même élément, la version la plus haute gagne.
- Un onglet ne recharge jamais sa propre sauvegarde.
- Ctrl+Z annule une modification de Claude, mais pas celle d'une autre personne.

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
    main.tsx           /edit, /play et /open
    space.ts           clé et liens dans localStorage
    Editor.tsx         l'éditeur Excalidraw, son menu, la liste des scènes
    Grid.tsx           numérote les cases des frames
    sync.ts            envoie et reçoit les modifications
    jobs.ts            exécute les demandes de Claude : modification, image
    edit.ts            transforme le format court de Claude en éléments Excalidraw
    arrow.ts           tracé d'une flèche entre deux éléments
    play/
      frames.ts        ordre, durée et courbe, correspondance des éléments
      compose.ts       interpolation, cascade, flèches, caméra
      Player.tsx       lecture et navigation
  server/
    main.ts            routes HTTP
    spaces.ts          espaces, liens de partage, droits
    names.ts           noms de scène permis
    scenes.ts          fichiers, fusion, surveillance
    mcp.ts             outils de Claude Code
    jobs.ts            demande un travail aux onglets ouverts
    short.ts           format court lu par Claude
    check.ts           défauts de placement signalés à Claude
    grid.ts            grille numérotée, partagée avec la page
  tests/
  spaces/
```

Le lecteur est une deuxième instance d'Excalidraw, en lecture seule, affichée par-dessus l'éditeur. Elle n'a pas accès à `sync.ts` : la lecture ne peut donc rien écrire, et l'éditeur garde sa scène et son historique.

## Pages

| Adresse | Rôle |
|---|---|
| `/edit/<scène>` et `/play/<scène>` | Une scène de son propre espace, avec la clé du localStorage |
| `/edit/<lien>` et `/play/<lien>` | Une scène partagée. `/play/<lien>` fonctionne dans une iframe, où la clé n'existe pas |
| `/open#<clé>` | Enregistre la clé dans ce navigateur |

## Routes

| Route | Rôle |
|---|---|
| `POST /api/spaces` | Crée un espace et renvoie sa clé |
| `GET /api/spaces/:key` | Liste les scènes de l'espace |
| `GET /api/spaces/:key/:scene/events` | Flux vers l'onglet : scène complète, puis modifications et demandes de Claude |
| `POST /api/spaces/:key/:scene/changes` | Modifications d'un onglet |
| `GET` et `POST /api/spaces/:key/:scene/shares` | Liste et crée les liens de partage de la scène |
| `DELETE /api/spaces/:key/:scene/shares/:share` | Supprime un lien |
| `GET /api/shares/:share/events` | Même flux, pour une scène partagée |
| `POST /api/shares/:share/changes` | Mêmes modifications. Refusé (403) avec un lien de lecture |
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
| `edit_scene` | Ajouter, modifier ou supprimer des boîtes, textes, flèches et frames, sans JSON Excalidraw. La réponse donne seulement les valeurs calculées par l'éditeur et les défauts de placement |
| `view_scene` | L'image PNG d'une frame ou de toute la scène. Réservée aux cas que le calcul ne voit pas : frame très chargée, photo, dessin à main levée |

Règles de `edit_scene` :

- Un identifiant connu modifie l'élément, et les champs absents gardent leur valeur. Un nouvel identifiant ajoute un élément.
- Une demande est appliquée en entier, ou pas du tout si une partie est fausse.
- Une flèche reliée (`from`, `to`) suit ses éléments. Le texte d'une boîte reste centré.
- La même `key` dans deux frames désigne le même objet pour l'animation.

Défauts signalés, sur les éléments changés seulement. Ce sont des avertissements : le dessin est toujours fait comme demandé.

| Signalé | Pas signalé, car souvent voulu |
|---|---|
| Un élément touche ou dépasse le bord de sa frame | Un fond qui remplit toute la frame |
| Deux textes se superposent | Des boîtes qui se chevauchent |
| Deux boîtes sont décalées de 1 à 5 px | Une flèche qui passe sur des boîtes |

## Grille numérotée

Quand la grille d'Excalidraw est active (menu, ou Ctrl+'), chaque frame affiche des colonnes A, B, C… et des lignes 1, 2, 3…, en cases de 40 px. `view_scene` dessine la même grille sur l'image d'une frame. L'utilisateur et Claude peuvent donc nommer la même case, comme C4.

## Limites de Claude Code

`edit_scene` et `view_scene` demandent un onglet ouvert. Sans onglet, l'outil répond par l'adresse à ouvrir.

## Dépendances

| Besoin | Choix | Alternatives | Raison |
|---|---|---|---|
| Serveur HTTP | Hono 4.13 et `@hono/node-server` 2.1 | Fastify 5.12, Express 5.3 | Aucune dépendance, flux inclus, déjà utilisé dans parpaing |
| MCP | `@modelcontextprotocol/server` 2.5 | `fastmcp` 4.30, `@modelcontextprotocol/sdk` 1.32 | SDK officiel actuel, se branche sur Hono sans adaptateur |
| Validation | `zod` 4.6 | Valibot, ArkType | Déjà apporté par le SDK MCP |
| Accès | `randomUUID` de Node | Authelia, oauth2-proxy, Better Auth | Aucun paquet, aucun mot de passe à protéger |
| Prévenir le navigateur | Server-Sent Events, inclus dans Hono | WebSocket (`ws`), Socket.IO | Aucun paquet, reconnexion automatique |
| Animation | Code de la démo de référence | GSAP, Motion | Environ 40 lignes ; il faut de toute façon écrire la correspondance des éléments |
| Tests | `node --test` | Vitest, Jest | Inclus dans Node |
| Version de Node | 26, maintenue jusqu'en avril 2029 | 24 (avril 2028), 22 (avril 2027) | Exécute TypeScript sans étape de construction |

Paquets fixés par le projet : `@excalidraw/excalidraw` 0.18.1 (version exacte), React 19, Vite 8 avec `@vitejs/plugin-react`, TypeScript 7 et les types `@types/node`, `@types/react`, `@types/react-dom`.

Tous les paquets s'installent dans les conteneurs. Les polices sont servies par `web`, donc l'éditeur fonctionne sans Internet.
