/** Les trois applications de la suite. */
export type AppKind = 'text' | 'sheet' | 'slides';

/** Tous les types de fichiers que la suite sait écrire (le PDF passe par l'impression : voir `exportPdf`). */
export type SaveKind =
  | 'tto' | 'docx' | 'odt' | 'rtf' | 'html' | 'txt' | 'md' | 'epub'
  | 'tts' | 'xlsx' | 'ods' | 'xls' | 'csv' | 'tsv'
  | 'ttp' | 'pptx' | 'odp' | 'png' | 'zip';

/**
 * Ce qu'un format sait garder d'un document : « propre » (tout), « complète » (l'essentiel, on l'enregistre en place),
 * « partielle » (la mise en forme se perd : on prévient avant d'enregistrer en place), « sortie » (export seulement).
 */
export type Fidélité = 'propre' | 'complète' | 'partielle' | 'sortie';

export const KIND_INFO: Record<SaveKind, { label: string; extension: string; fidélité: Fidélité; détail: string }> = {
  tto: { label: 'Document Text to One', extension: 'tto', fidélité: 'propre', détail: 'Garde absolument tout' },
  docx: { label: 'Document Word', extension: 'docx', fidélité: 'complète', détail: 'Microsoft Word, Google Docs' },
  odt: { label: 'Texte OpenDocument', extension: 'odt', fidélité: 'complète', détail: 'LibreOffice Writer' },
  rtf: { label: 'Texte enrichi', extension: 'rtf', fidélité: 'complète', détail: 'Presque tous les logiciels' },
  html: { label: 'Page web', extension: 'html', fidélité: 'partielle', détail: 'Se lit dans un navigateur' },
  txt: { label: 'Texte brut', extension: 'txt', fidélité: 'partielle', détail: 'Le texte seul, sans mise en forme' },
  md: { label: 'Markdown', extension: 'md', fidélité: 'partielle', détail: 'Texte balisé' },
  epub: { label: 'Livre numérique', extension: 'epub', fidélité: 'sortie', détail: 'Liseuses et téléphones' },
  tts: { label: 'Classeur Text to One', extension: 'tts', fidélité: 'propre', détail: 'Garde absolument tout' },
  xlsx: { label: 'Classeur Excel', extension: 'xlsx', fidélité: 'complète', détail: 'Microsoft Excel, Google Sheets' },
  ods: { label: 'Classeur OpenDocument', extension: 'ods', fidélité: 'complète', détail: 'LibreOffice Calc' },
  xls: { label: 'Classeur Excel 97-2003', extension: 'xls', fidélité: 'partielle', détail: 'Anciennes versions d’Excel' },
  csv: { label: 'Tableau CSV', extension: 'csv', fidélité: 'partielle', détail: 'La feuille affichée, sans mise en forme' },
  tsv: { label: 'Tableau à tabulations', extension: 'tsv', fidélité: 'partielle', détail: 'La feuille affichée, sans mise en forme' },
  ttp: { label: 'Présentation Text to One', extension: 'ttp', fidélité: 'propre', détail: 'Garde absolument tout' },
  pptx: { label: 'Présentation PowerPoint', extension: 'pptx', fidélité: 'complète', détail: 'Microsoft PowerPoint, Google Slides' },
  odp: { label: 'Présentation OpenDocument', extension: 'odp', fidélité: 'complète', détail: 'LibreOffice Impress' },
  png: { label: 'Image PNG', extension: 'png', fidélité: 'sortie', détail: 'La diapositive affichée' },
  zip: { label: 'Images PNG (.zip)', extension: 'zip', fidélité: 'sortie', détail: 'Une image par diapositive' },
};

/** Le format propre de chaque application : celui qui garde tout, et celui des brouillons de secours. */
export const NATIVE_KIND: Record<AppKind, SaveKind> = { text: 'tto', sheet: 'tts', slides: 'ttp' };

/** Les formats proposés par « Enregistrer sous », le format propre en premier. */
export const SAVE_KINDS: Record<AppKind, SaveKind[]> = {
  text: ['tto', 'docx', 'odt', 'rtf', 'html', 'md', 'txt'],
  sheet: ['tts', 'xlsx', 'ods', 'xls', 'csv', 'tsv', 'html'],
  slides: ['ttp', 'pptx', 'odp'],
};

/** Les formats de sortie seulement, proposés dans « Exporter » (avec le PDF). */
export const EXPORT_KINDS: Record<AppKind, SaveKind[]> = { text: ['epub'], sheet: [], slides: ['png', 'zip'] };

/** Les fichiers que chaque application sait ouvrir ; le format propre en premier. */
export const APP_EXTENSIONS: Record<AppKind, string[]> = {
  text: ['tto', 'docx', 'docm', 'dotx', 'dotm', 'doc', 'dot', 'odt', 'ott', 'fodt', 'rtf', 'html', 'htm', 'xhtml', 'md', 'markdown', 'txt', 'text', 'log', 'epub', 'pdf'],
  sheet: ['tts', 'xlsx', 'xlsm', 'xltx', 'xltm', 'xls', 'xlt', 'xlsb', 'ods', 'ots', 'fods', 'csv', 'tsv', 'tab', 'numbers', 'dbf', 'slk', 'dif'],
  slides: ['ttp', 'pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm', 'ppt', 'pps', 'pot', 'odp', 'otp', 'fodp'],
};

export const OPENABLE_EXTENSIONS = Object.values(APP_EXTENSIONS).flat();

/** Les formats propres, reconnus par leur extension. */
export const NATIVE_EXTENSION_PATTERN = /\.(tto|tts|ttp)$/i;

/** Extensions retirées du nom d'un document pour en faire son titre. */
export const KNOWN_EXTENSIONS = [...new Set([...Object.values(KIND_INFO).map((k) => k.extension), ...OPENABLE_EXTENSIONS, 'pdf'])];

export function isSaveKind(value: unknown): value is SaveKind {
  return typeof value === 'string' && Object.hasOwn(KIND_INFO, value);
}

export function isAppKind(value: unknown): value is AppKind {
  return value === 'text' || value === 'sheet' || value === 'slides';
}

export function extensionDe(nom: string): string {
  return /\.([A-Za-z0-9]+)$/.exec(nom)?.[1]?.toLowerCase() ?? '';
}

/** L'application qui ouvre ce fichier, d'après son extension ; null si aucune ne le sait. */
export function appForFileName(nom: string): AppKind | null {
  const extension = extensionDe(nom);
  if (!extension) return null;
  for (const app of ['text', 'sheet', 'slides'] as const) if (APP_EXTENSIONS[app].includes(extension)) return app;
  return null;
}

const SYNONYMES: Record<string, SaveKind> = { htm: 'html', markdown: 'md', text: 'txt', tab: 'tsv' };

/**
 * Le type dans lequel « Enregistrer » peut réécrire ce fichier à sa place ; null si le format ne s'écrit pas (.doc, .pdf…)
 * ou s'il peut contenir des macros qu'on effacerait (.docm, .xlsm).
 */
export function kindForFileName(nom: string, app: AppKind | null = appForFileName(nom)): SaveKind | null {
  if (!app) return null;
  const extension = extensionDe(nom);
  const kind = SYNONYMES[extension] ?? extension;
  return isSaveKind(kind) && SAVE_KINDS[app].includes(kind) ? kind : null;
}

/** Des fichiers courants qu'on ne sait pas ouvrir, avec ce qu'il faut faire à la place. */
export const CONSEILS_D_OUVERTURE: Record<string, string> = {
  gdoc: 'Ce fichier est seulement un lien vers Google Docs. Dans Google Docs, choisis Fichier > Télécharger > Microsoft Word, puis ouvre le fichier obtenu.',
  gsheet: 'Ce fichier est seulement un lien vers Google Sheets. Dans Google Sheets, choisis Fichier > Télécharger > Microsoft Excel, puis ouvre le fichier obtenu.',
  gslides: 'Ce fichier est seulement un lien vers Google Slides. Dans Google Slides, choisis Fichier > Télécharger > Microsoft PowerPoint, puis ouvre le fichier obtenu.',
  pages: 'Les fichiers Pages d’Apple ne se lisent que chez Apple. Dans Pages, choisis Fichier > Exporter vers > Word, puis ouvre le fichier obtenu.',
  key: 'Les fichiers Keynote d’Apple ne se lisent que chez Apple. Dans Keynote, choisis Fichier > Exporter vers > PowerPoint, puis ouvre le fichier obtenu.',
};
