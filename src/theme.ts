import { useSyncExternalStore } from "react";

const dark = matchMedia("(prefers-color-scheme: dark)");
const onChange = (notify: () => void) => {
  dark.addEventListener("change", notify);
  return () => dark.removeEventListener("change", notify);
};

/** Le thème de l'ordinateur. */
export const useTheme = () => useSyncExternalStore(onChange, () => (dark.matches ? "dark" : "light"));
