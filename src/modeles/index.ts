import type { AppKind } from '../shared/kinds';

/** Un point de départ tout prêt (lettre, budget, exposé…), montré à l'accueil et dans Fichier > Nouveau. */
export interface Modèle {
  /** Lettres minuscules, chiffres et tirets : il voyage dans la demande d'ouverture d'une fenêtre. */
  id: string;
  app: AppKind;
  titre: string;
  catégorie: string;
  /** Le document de départ, dans le format interne de l'application. */
  créer(): unknown;
  /** Une vignette du document, environ 168 pixels de large. */
  aperçu(): HTMLElement;
}

/**
 * Chaque application range ses modèles dans son propre fichier, chargé seulement quand on en a besoin.
 * Export par défaut obligatoire : à la construction, un export au nom accentué lu par `import()` est éliminé à tort.
 */
export async function modèlesDe(app: AppKind): Promise<Modèle[]> {
  if (app === 'text') return (await import('./texte')).default;
  if (app === 'sheet') return (await import('./tableur')).default;
  return (await import('./presentations')).default;
}

export async function trouverModèle(app: AppKind, id: string): Promise<Modèle | null> {
  return (await modèlesDe(app)).find((m) => m.id === id) ?? null;
}
