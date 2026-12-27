// What pdf-view.js expects from Folio, cut down to what this app uses.
export const settings = { pdfFlow: 'scrolled', pdfCrop: false, pdfTheme: true, turn: 'slide' };
export const findAll = () => [];
export const COLORS = {};

// The same page colors as Folio.
export const THEMES = {
  white: { name: 'White', bg: '#ffffff', fg: '#000000' },
  paper: { name: 'Paper', bg: '#f1f1ec', fg: '#262825' },
  sepia: { name: 'Sepia', bg: '#f3e6cc', fg: '#4a3925' },
  sage: { name: 'Sage', bg: '#dbe6d8', fg: '#22301f' },
  grey: { name: 'Grey', bg: '#c9ccd0', fg: '#1f2226' },
  slate: { name: 'Slate', bg: '#3b4148', fg: '#dcdfe2', dark: true },
  night: { name: 'Night', bg: '#15191b', fg: '#b9bfbf', dark: true },
  black: { name: 'Black', bg: '#000000', fg: '#a3a5a6', dark: true }
};
// Light and dark mode each remember their own color.
export const systemDark = matchMedia('(prefers-color-scheme: dark)');
const key = () => systemDark.matches ? 'homework-page-dark' : 'homework-page-light';
const chosen = {}; // still works for this visit if the browser refuses to save
export function themeId() {
  let id = chosen[key()];
  try { id ??= localStorage.getItem(key()); } catch {}
  return THEMES[id] ? id : 'white';
}
export function setTheme(id) {
  chosen[key()] = id;
  try { localStorage.setItem(key(), id); } catch {}
}
export const currentTheme = () => THEMES[themeId()];
