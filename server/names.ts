// The name of a scene becomes a file name: no dot, no slash. Used by the server and by the page.
export const validName = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,80}$/u.test(name);
export const NAME_RULE = "A scene name contains letters, digits, spaces, - or _.";

/** The accepted files: type, then extension. No SVG: it can contain code. */
export const FILES = new Map([["video/mp4", "mp4"], ["video/webm", "webm"], ["image/gif", "gif"], ["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"]]);
/** The name of an uploaded file: the hash of its content. A plain Excalidraw image has no extension. */
export const isFile = (name?: string | null): name is string => /^[0-9a-f]{16}\.(mp4|webm|gif|png|jpg|webp)$/.test(name ?? "");
/** A file that moves. */
export const isFilm = (name?: string | null): name is string => isFile(name) && /(mp4|webm|gif)$/.test(name);
