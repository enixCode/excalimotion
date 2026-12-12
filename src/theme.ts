import { useSyncExternalStore } from "react";

const dark = matchMedia("(prefers-color-scheme: dark)");
const onChange = (notify: () => void) => {
  dark.addEventListener("change", notify);
  return () => dark.removeEventListener("change", notify);
};

/** The theme of the computer. */
export const useTheme = () => useSyncExternalStore(onChange, () => (dark.matches ? "dark" : "light"));
