// Tema do DS: claro é o padrão da marca; escuro é escolha do usuário, lembrada neste navegador.
export type Theme = "light" | "dark";
const KEY = "prospecta-theme";

export function readTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* modo privado: o tema vale só nesta aba */
  }
}
