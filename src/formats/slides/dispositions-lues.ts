import { nouvelId, sansVide, type Fill, type Place, type SlideLayout, type SlideObject } from './model';
import { DISPOSITIONS, estPied, fabriquerDispositions } from './themes';

/** Les .odp et les .ppt n'ont que des pages maîtresses : les dispositions sont retrouvées d'après ce que porte chaque diapositive. */

export interface MaîtreLu {
  clé: string;
  /** Vide pour un nom qui ne dit rien (« Standard »). */
  nom: string;
  fond: NonNullable<Fill>;
  décor: SlideObject[];
  places: Place[];
  pieds: Place[];
}

export const INVITES: Record<string, string> = { title: 'Titre', ctrTitle: 'Titre de la présentation', subTitle: 'Sous-titre', pic: 'Image', dt: 'Date', ftr: 'Pied de page', sldNum: 'N°' };
const NOMS = Object.fromEntries(DISPOSITIONS);

const signatureDe = (places: Pick<Place, 'ph'>[]): string => places.map(({ ph }) => (/itle$/.test(ph.type) ? (ph.type === 'subTitle' ? 'subTitle' : 'title') : 'obj')).sort().join(' ');
const genreDe = (s: string): string => ({ 'subTitle title': 'title', title: 'titleOnly', '': 'blank', 'obj obj title': 'twoObj' })[s] ?? 'obj';

export class DispositionsLues {
  private readonly liste: { l: SlideLayout; maître: string; signature: string }[] = [];
  constructor(private readonly plusieurs: boolean, private readonly fond: Fill) {}

  private ajouter(m: MaîtreLu, places: Place[], native: boolean): SlideLayout {
    const signature = signatureDe(places);
    const kind = genreDe(signature);
    const simple = NOMS[kind] ?? 'Contenu';
    let name = native && m.nom ? m.nom : this.plusieurs && m.nom ? `${m.nom} – ${simple}` : simple;
    for (let i = 2; this.liste.some((d) => d.l.name === name); i++) name = `${name.replace(/ \d+$/, '')} ${i}`;
    const copie = places.map((p) => ({ ...structuredClone(p), ph: kind === 'title' && p.ph.type === 'title' ? { type: 'ctrTitle' } : { ...p.ph } }));
    const l = sansVide<SlideLayout>({ id: `d${this.liste.length + 1}`, name, kind, background: JSON.stringify(m.fond) === JSON.stringify(this.fond) ? undefined : m.fond, objects: structuredClone(m.décor).map((o) => ({ ...o, id: nouvelId() })), places: [...copie, ...structuredClone(m.pieds)] });
    this.liste.push({ l, maître: m.clé, signature });
    return l;
  }

  /** La disposition d'une diapositive qui porte ces emplacements ; elle est créée si la page maîtresse ne l'a pas encore. */
  pour(m: MaîtreLu, demandées: Place[]): SlideLayout {
    const s = signatureDe(demandées);
    const connue = this.liste.find((d) => d.maître === m.clé && d.signature === s);
    if (connue) return connue.l;
    return signatureDe(m.places) === s ? this.ajouter(m, m.places, !this.liste.some((d) => d.maître === m.clé)) : this.ajouter(m, demandées, false);
  }
  /** Garde une page maîtresse qu'aucune diapositive n'emploie. */
  garder(m: MaîtreLu): void { if (!this.liste.some((d) => d.maître === m.clé)) this.ajouter(m, m.places, true); }

  /** Ajoute les dispositions courantes qui manquent, dans le style de cette page maîtresse. */
  compléter(m: MaîtreLu, w: number, h: number): void {
    const usuelles = fabriquerDispositions('simple', w, h);
    for (const genre of ['title', 'obj', 'twoObj', 'titleOnly', 'blank']) {
      if (this.liste.some((d) => d.l.kind === genre)) continue;
      const places = usuelles.find((l) => l.id === genre)!.places.filter((p) => !estPied(p.ph.type)).map((p): Place => {
        const titre = /itle$/.test(p.ph.type) && p.ph.type !== 'subTitle';
        const modèle = m.places.find((x) => (titre ? x.ph.type === 'title' : x.ph.type === 'obj'));
        const mêmePlace = modèle && genre !== 'title' && (titre || genre === 'obj');
        const levels = modèle?.text.levels && (p.ph.type === 'subTitle' ? [{ ...modèle.text.levels[0], bullet: undefined, margin: 0, indent: 0, align: 'center' as const }] : modèle.text.levels);
        const hauteur = titre || !modèle || genre !== 'twoObj' ? {} : { y: modèle.y, h: modèle.h };
        return { ...p, ph: { ...p.ph, ...(titre ? { type: 'title' } : {}) }, ...(mêmePlace ? { x: modèle.x, y: modèle.y, w: modèle.w, h: modèle.h } : hauteur), text: { ...(modèle?.text ?? p.text), ...(levels ? { levels: structuredClone(levels) } : {}) } };
      });
      this.ajouter(m, places, false);
    }
  }
  get toutes(): SlideLayout[] { return this.liste.map((d) => d.l); }
}

/** L'emplacement libre du même genre le plus proche d'un objet ; il est retiré de la liste. */
export function prendrePlace(libres: Place[], type: string, x: number, y: number): Place | undefined {
  const titre = (t: string): string => (t === 'subTitle' ? t : /itle$/.test(t) ? 'title' : 'obj');
  const choix = libres.filter((p) => titre(p.ph.type) === titre(type)).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0];
  return choix && libres.splice(libres.indexOf(choix), 1)[0];
}
