// Le nom d'une scène devient un nom de fichier : ni point, ni barre oblique. Utilisé par le serveur et par la page.
export const validName = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,80}$/u.test(name);
export const NAME_RULE = "Un nom de scène contient des lettres, des chiffres, des espaces, - ou _.";
