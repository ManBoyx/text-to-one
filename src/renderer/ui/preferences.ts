/** Les réglages de l'interface, gardés d'une session à l'autre (jamais dans les documents). */
export interface Préférences {
  /** Le ruban sur une seule ligne d'icônes, comme la barre de Google Docs. */
  rubanCompact: boolean;
  /** Enregistre tout seul dans le fichier du document, toutes les 30 secondes. */
  enregistrementAuto: boolean;
  /** Le nom qui signe les commentaires et les suggestions. */
  auteur: string;
  /** Le vérificateur d'orthographe souligne les fautes. */
  orthographe: boolean;
  /** Corrige pendant la frappe : guillemets français, points de suspension, flèches, fractions. */
  typographie: boolean;
  /** La règle au-dessus de la page. */
  regle: boolean;
}

const CLÉ = 'tto.preferences';
const DÉFAUTS: Préférences = { rubanCompact: false, enregistrementAuto: false, auteur: 'Moi', orthographe: true, typographie: true, regle: true };
const abonnés = new Set<(p: Préférences) => void>();
let courantes: Préférences | null = null;

function lire(): Préférences {
  const p = { ...DÉFAUTS };
  try {
    const brut = JSON.parse(localStorage.getItem(CLÉ) ?? '{}') as Record<string, unknown>;
    if (typeof brut.rubanCompact === 'boolean') p.rubanCompact = brut.rubanCompact;
    if (typeof brut.typographie === 'boolean') p.typographie = brut.typographie;
    if (typeof brut.regle === 'boolean') p.regle = brut.regle;
    if (typeof brut.enregistrementAuto === 'boolean') p.enregistrementAuto = brut.enregistrementAuto;
    if (typeof brut.orthographe === 'boolean') p.orthographe = brut.orthographe;
    if (typeof brut.auteur === 'string' && brut.auteur.trim()) p.auteur = brut.auteur.trim().slice(0, 80);
  } catch {
    // Réglages illisibles : on repart de ceux par défaut.
  }
  return p;
}

export function préférences(): Préférences {
  return (courantes ??= lire());
}

export function changerPréférences(patch: Partial<Préférences>): void {
  courantes = { ...préférences(), ...patch };
  try {
    localStorage.setItem(CLÉ, JSON.stringify(courantes));
  } catch {
    // Sans stockage, le choix ne vaut que pour cette session.
  }
  for (const f of abonnés) f(courantes);
}

/** Prévient à chaque changement ; renvoie de quoi se désabonner. */
export function surPréférences(f: (p: Préférences) => void): () => void {
  abonnés.add(f);
  return () => abonnés.delete(f);
}
