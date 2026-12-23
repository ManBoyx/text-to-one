import type { Option } from './liste';

/** Des polices présentes partout, ou remplacées par une jumelle de même largeur. */
const COURANTES: [string, string][] = [
  ['Arial', 'Arial, "Liberation Sans", Helvetica, sans-serif'],
  ['Calibri', 'Calibri, Carlito, sans-serif'],
  ['Cambria', 'Cambria, Caladea, serif'],
  ['Comic Sans MS', '"Comic Sans MS", "Comic Neue", cursive'],
  ['Courier New', '"Courier New", "Liberation Mono", Courier, monospace'],
  ['Georgia', 'Georgia, Gelasio, serif'],
  ['Impact', 'Impact, Anton, sans-serif'],
  ['Segoe UI', '"Segoe UI", "Selawik", sans-serif'],
  ['Tahoma', 'Tahoma, "DejaVu Sans Condensed", sans-serif'],
  ['Times New Roman', '"Times New Roman", "Liberation Serif", Times, serif'],
  ['Trebuchet MS', '"Trebuchet MS", "Fira Sans", sans-serif'],
  ['Verdana', 'Verdana, "DejaVu Sans", sans-serif'],
];

let installées: string[] = [];
let demandées: Promise<string[]> | null = null;

/** Le premier nom d'une famille CSS, sans guillemets : « "Times New Roman", serif » → « Times New Roman ». */
export const nomDePolice = (famille: string): string => famille.split(',')[0].replace(/["']/g, '').trim();

/** La famille CSS complète d'une police, avec ses remplaçantes si on les connaît. */
export function familleDe(nom: string): string {
  const connue = COURANTES.find(([n]) => n.toLowerCase() === nom.toLowerCase());
  return connue ? connue[1] : /^[\w-]+$/.test(nom) ? nom : `"${nom.replace(/["\\]/g, '')}"`;
}

/** Demande au système les polices installées (une seule fois) ; sans réponse, on garde la liste courante. */
export function chargerPolices(): Promise<string[]> {
  demandées ??= (async () => {
    const lire = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
    if (!lire) return [];
    try {
      installées = [...new Set((await lire.call(window)).map((p) => p.family))].sort((a, b) => a.localeCompare(b, 'fr'));
    } catch {
      installées = [];
    }
    return installées;
  })();
  return demandées;
}

/** Les options d'une liste de polices : chacune est écrite dans sa propre police. */
export function optionsDePolices(): Option[] {
  const option = (nom: string, groupe: string): Option => ({ valeur: nom, libellé: nom, groupe, style: { fontFamily: familleDe(nom) } });
  const noms = new Set(COURANTES.map(([n]) => n));
  return [...COURANTES.map(([n]) => option(n, 'Courantes')), ...installées.filter((n) => !noms.has(n)).map((n) => option(n, 'Installées sur cet ordinateur'))];
}

export const TAILLES_DE_TEXTE = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96];

/** Lit une taille tapée à la main (« 13 », « 10,5 ») ; null si elle n'a pas de sens. */
export function lireTaille(saisie: string): number | null {
  const n = Number(saisie.replace(',', '.').replace(/\s*(pt|px)$/i, ''));
  return Number.isFinite(n) && n >= 1 && n <= 400 ? Math.round(n * 10) / 10 : null;
}
