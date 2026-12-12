// Le nom d'une scène devient un nom de fichier : ni point, ni barre oblique. Utilisé par le serveur et par la page.
export const validName = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,80}$/u.test(name);
export const NAME_RULE = "Un nom de scène contient des lettres, des chiffres, des espaces, - ou _.";

/** Les fichiers acceptés : type, puis extension. Pas de SVG : il peut contenir du code. */
export const FILES = new Map([["video/mp4", "mp4"], ["video/webm", "webm"], ["image/gif", "gif"], ["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
/** Le nom d'un fichier envoyé : l'empreinte de son contenu. Une image ordinaire d'Excalidraw n'a pas d'extension. */
export const isFile = (name?: string | null): name is string => /^[0-9a-f]{16}\.(mp4|webm|gif|png|jpg|webp)$/.test(name ?? "");
/** Un fichier qui bouge. */
export const isFilm = (name?: string | null): name is string => isFile(name) && /(mp4|webm|gif)$/.test(name);
