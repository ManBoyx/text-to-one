import { Classeur, estFormule, saitCalculer } from './classeur';
import { intersecter } from './formula';
import { parseAddress, type Contenu, type Range, type SheetDoc } from './model';

/** Une formule du fichier, avec le résultat qu'Excel lui avait trouvé. */
export interface FormuleLue {
  f: number;
  a: string;
  v: Contenu | undefined;
  matrice?: { zone: Range; valeurs: [string, Contenu][] };
  /** Écrite comme une formule de tableau : elle a le droit de s'étaler. */
  dynamique?: boolean;
  essayée?: boolean;
}

/**
 * Refait tous les calculs et les compare aux résultats écrits dans le fichier : là où Text to One donne une erreur et pas Excel,
 * le résultat d'Excel est gardé. Le classeur montre ainsi les mêmes valeurs qu'à l'origine.
 */
export function vérifierCalculs(doc: SheetDoc, formules: FormuleLue[]): void {
  if (!formules.length) return;
  // Les noms qui montrent un autre classeur ne se calculent pas ici.
  const ailleurs = (doc.noms ?? []).filter((n) => n.ref.includes('[')).map((n) => n.nom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const externes = ailleurs.length ? new RegExp(`(?<![\\wÀ-ÿ.])(${ailleurs.join('|')})(?![\\wÀ-ÿ.(!])`, 'i') : null;
  const figer = (x: FormuleLue) => {
    const f = doc.feuilles[x.f];
    (f.resultats ??= {})[x.a] = x.v ?? '';
    for (const [a, v] of x.matrice?.valeurs ?? []) if (a !== x.a) f.cellules[a] = typeof v === 'string' && v.startsWith('=') ? `'${v}` : v;
  };
  // Une formule ordinaire ne remplit que sa cellule : si la nôtre s'étale, elle prenait la cellule de sa ligne.
  const recouper = (x: FormuleLue, sûr = false): boolean => {
    const a = parseAddress(x.a)!;
    const f = intersecter(doc.feuilles[x.f].cellules[x.a] as string, a.r, a.c, sûr);
    if (f) doc.feuilles[x.f].cellules[x.a] = f;
    return !!f;
  };
  const reste = formules.filter((x) => {
    const t = doc.feuilles[x.f].cellules[x.a];
    if (!estFormule(t)) return false;
    if (saitCalculer(t) && !/'[^']*:[^']*'!|[\wÀ-ÿ]:[\wÀ-ÿ]+!/.test(t) && !(externes && externes.test(t))) {
      if (!x.dynamique) recouper(x, true);
      return true;
    }
    figer(x);
    return false;
  });
  // Une formule figée peut en débloquer d'autres : deux passages suffisent en pratique.
  for (let passage = 0; passage < 3; passage++) {
    const c = new Classeur(doc);
    let changé = false;
    for (const x of reste) {
      const f = doc.feuilles[x.f];
      if (f.resultats?.[x.a] !== undefined) continue;
      const { r, c: k } = parseAddress(x.a)!;
      const v = c.valeur(r, k, c.feuilles[x.f]);
      const erreur = typeof v === 'object' && v !== null;
      const f0 = c.feuilles[x.f];
      if (!x.matrice && !x.essayée && !x.dynamique && (erreur || c.étalement(r, k, f0))) { x.essayée = true; if (recouper(x)) { changé = true; continue; } }
      const attendue = typeof x.v === 'string' && /^#(N\/A|[A-ZÉ/0-9]+[!?])$/.test(x.v);
      if (erreur && (!attendue || v.error === '#ERROR!') && x.v !== undefined) { figer(x); changé = true; continue; }
      if (x.matrice && !erreur) {
        const z = c.étalement(r, k, c.feuilles[x.f]);
        const m = x.matrice.zone;
        if (!z || z.r2 !== m.r2 || z.c2 !== m.c2) { figer(x); changé = true; }
      }
    }
    if (!changé) break;
  }
}
