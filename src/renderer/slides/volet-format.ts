import { ArrowDown, ArrowDownRight, ArrowRight, ImagePlus, Lock, LockOpen } from 'lucide';
import { avecOpacité, lireCouleur, type Couleur } from '../../formats/slides/couleurs';
import { fondDe, miseEnPage, origineDe } from '../../formats/slides/heritage';
import type { Dash, Fill, Gradient, LineEnd, SlideObject, Stroke, TextLayout } from '../../formats/slides/model';
import { estLigne } from '../../shared/formes';
import { choisirImage } from './images';
import { el, icône } from '../ui/dom';
import { créerVolet, type Volet } from '../ui/volet';
import type { Atelier } from './atelier';
import { pastille } from './couleur-theme';
import { redimensionner } from './reperes';

const enCm = (px: number): number => Math.round((px / 96) * 254) / 100;
const enPx = (cm: number): number => (cm / 2.54) * 96;

const TIRETS: [Dash, string][] = [['solid', 'Continu'], ['sysDot', 'Points serrés'], ['dot', 'Points'], ['sysDash', 'Tirets serrés'], ['dash', 'Tirets'], ['dashDot', 'Tiret, point'], ['lgDash', 'Longs tirets'], ['lgDashDot', 'Long tiret, point'], ['lgDashDotDot', 'Long tiret, deux points']];
export const NOMS_DE_TIRETS = TIRETS;
const BOUTS: [string, string][] = [['', 'Aucune'], ['triangle', 'Triangle'], ['arrow', 'Flèche ouverte'], ['stealth', 'Flèche pointue'], ['diamond', 'Losange'], ['oval', 'Rond']];

export interface VoletFormat extends Volet { actualiser(): void; montrerSection(id: string): void }

/** Le volet « Format » : tous les réglages de l'objet choisi, ou du fond de la diapositive si rien ne l'est. */
export function créerVoletFormat(a: Atelier): VoletFormat {
  const volet = créerVolet({ titre: 'Format', classe: 'volet-format', surOuverture: () => actualiser(true), surFermeture: () => a.scène.element.focus() });
  const ouvertes = new Set(['remplissage', 'contour', 'taille', 'texte', 'image', 'fond']);
  let signature = '';
  let garderProportions = false;

  const scène = a.scène;
  const thème = () => a.doc.theme;
  /** Pendant qu'on tire un curseur, on montre ; au lâcher, on garde. */
  const appliquer = (f: (o: SlideObject) => void, fini = true): void => {
    if (fini) scène.modifierFeuilles(f);
    else { const descendre = (o: SlideObject): void => (o.type === 'group' ? o.children.forEach(descendre) : f(o)); scène.sélection().forEach(descendre); scène.dessiner(); }
  };

  // ---------- Briques
  const ligne = (libellé: string, ...e: (HTMLElement | null)[]): HTMLElement => {
    const l = el('div', 'fmt-ligne');
    l.append(el('span', 'fmt-libellé', libellé), ...e.filter((x): x is HTMLElement => !!x));
    return l;
  };
  const nombre = (titre: string, valeur: number, o: { min?: number; max?: number; pas?: number; unité?: string }, changer: (n: number) => void): HTMLElement => {
    const g = el('span', 'champ-nombre-groupe');
    const e = Object.assign(el('input', 'dialog-input fmt-nombre'), { type: 'number', value: String(valeur), step: String(o.pas ?? 0.1) });
    e.setAttribute('aria-label', titre);
    if (o.min !== undefined) e.min = String(o.min);
    if (o.max !== undefined) e.max = String(o.max);
    e.addEventListener('change', () => { if (Number.isFinite(e.valueAsNumber)) changer(Math.max(o.min ?? -1e6, Math.min(o.max ?? 1e6, e.valueAsNumber))); });
    e.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Enter') e.blur(); });
    g.append(e);
    if (o.unité) g.append(el('span', 'champ-unité', o.unité));
    return g;
  };
  const choix = (titre: string, valeur: string, options: [string, string][], changer: (v: string) => void): HTMLSelectElement => {
    const s = el('select', 'dialog-input fmt-choix');
    s.setAttribute('aria-label', titre);
    for (const [v, t] of options) s.append(Object.assign(el('option', undefined, t), { value: v }));
    s.value = valeur;
    s.addEventListener('change', () => changer(s.value));
    return s;
  };
  const curseur = (titre: string, valeur: number, min: number, max: number, unité: string, changer: (n: number, fini: boolean) => void): HTMLElement => {
    const g = el('span', 'fmt-curseur');
    const e = Object.assign(el('input'), { type: 'range', min: String(min), max: String(max), step: '1', value: String(valeur) });
    e.setAttribute('aria-label', titre);
    const v = el('span', 'fmt-valeur', `${valeur}${unité}`);
    e.addEventListener('input', () => { v.textContent = `${e.value}${unité}`; changer(Number(e.value), false); });
    e.addEventListener('change', () => changer(Number(e.value), true));
    g.append(e, v);
    return g;
  };
  const case_ = (libellé: string, cochée: boolean, changer: (v: boolean) => void): HTMLElement => {
    const l = el('label', 'fmt-case');
    const e = Object.assign(el('input'), { type: 'checkbox', checked: cochée });
    e.addEventListener('change', () => changer(e.checked));
    l.append(e, el('span', undefined, libellé));
    return l;
  };
  const bouton = (libellé: string, faire: () => void, image?: Parameters<typeof icône>[0]): HTMLButtonElement => {
    const b = el('button', 'btn fmt-bouton');
    b.type = 'button';
    if (image) b.append(icône(image, 15));
    b.append(el('span', undefined, libellé));
    b.addEventListener('click', faire);
    return b;
  };
  const section = (id: string, titre: string, ...contenu: (HTMLElement | null)[]): HTMLElement => {
    const d = el('details', 'fmt-section');
    d.dataset.section = id;
    d.open = ouvertes.has(id);
    d.append(el('summary', undefined, titre), ...contenu.filter((x): x is HTMLElement => !!x));
    d.addEventListener('toggle', () => { if (d.open) ouvertes.add(id); else ouvertes.delete(id); });
    return d;
  };

  /** Les réglages d'un fond : aucun, couleur, dégradé, image. */
  const remplissage = (fond: Fill | undefined, changer: (f: Fill | undefined, fini: boolean) => void, aucun = true, duStyle = ''): HTMLElement[] => {
    const genre = fond === undefined && duStyle ? 'style' : !fond ? 'aucun' : typeof fond === 'string' ? 'uni' : fond.type === 'gradient' ? 'degrade' : 'image';
    const base: Couleur = typeof fond === 'string' ? fond : fond?.type === 'gradient' ? fond.stops[0].color : 'accent1';
    const image = async (): Promise<void> => { const src = await choisirImage(a.notifier); if (src) changer({ type: 'picture', src }, true); };
    const lignes: HTMLElement[] = [ligne('Type', choix('Type de remplissage', genre, [...(duStyle ? ([['style', duStyle]] as [string, string][]) : []), ...(aucun ? ([['aucun', 'Aucun']] as [string, string][]) : []), ['uni', 'Couleur unie'], ['degrade', 'Dégradé'], ['image', 'Image']], (v) => {
      if (v === 'image') { void image(); return actualiser(true); }
      changer(v === 'style' ? undefined : v === 'aucun' ? null : v === 'uni' ? base : { type: 'gradient', angle: 90, stops: [{ pos: 0, color: base }, { pos: 100, color: lireCouleur(base).base.startsWith('#') ? '#ffffff' : `${lireCouleur(base).base}:60` }] }, true);
    }))];
    if (typeof fond === 'string') {
      const op = lireCouleur(fond).opacité;
      lignes.push(ligne('Couleur', pastille({ titre: 'Couleur du remplissage', aucune: null, thème, courante: () => fond, appliquer: (c) => c && changer(op < 100 ? avecOpacité(c, op) : c, true) })), ligne('Transparence', curseur('Transparence', 100 - op, 0, 100, ' %', (n, fini) => changer(avecOpacité(fond, 100 - n), fini))));
    } else if (fond?.type === 'gradient') {
      const maj = (f: (g: Gradient) => void, fini = true): void => { const g = structuredClone(fond); f(g); changer(g, fini); };
      lignes.push(ligne('Forme', choix('Forme du dégradé', fond.radial ? 'radial' : 'lineaire', [['lineaire', 'Linéaire'], ['radial', 'Circulaire']], (v) => maj((g) => { if (v === 'radial') g.radial = true; else delete g.radial; }))));
      if (!fond.radial) {
        const sens = el('span', 'fmt-boutons');
        for (const [angle, titre, i] of [[0, 'Vers la droite', ArrowRight], [90, 'Vers le bas', ArrowDown], [45, 'En diagonale', ArrowDownRight]] as const) {
          const b = el('button', `tb-btn${fond.angle === angle ? ' is-active' : ''}`);
          b.type = 'button';
          b.title = titre;
          b.setAttribute('aria-label', titre);
          b.append(icône(i, 16));
          b.addEventListener('click', () => maj((g) => { g.angle = angle; }));
          sens.append(b);
        }
        lignes.push(ligne('Direction', sens, nombre('Angle', Math.round(fond.angle), { min: 0, max: 359, pas: 1, unité: '°' }, (n) => maj((g) => { g.angle = n; }))));
      }
      fond.stops.forEach((s, i) => {
        const retirer = fond.stops.length > 2 ? bouton('Retirer', () => maj((g) => g.stops.splice(i, 1))) : null;
        lignes.push(ligne(`Couleur ${i + 1}`, pastille({ titre: `Couleur ${i + 1}`, aucune: null, thème, transparence: true, courante: () => s.color, appliquer: (c) => c && maj((g) => { g.stops[i].color = c; }) }), nombre('Position', Math.round(s.pos), { min: 0, max: 100, pas: 1, unité: '%' }, (n) => maj((g) => { g.stops[i].pos = n; })), retirer));
      });
      if (fond.stops.length < 8) lignes.push(bouton('Ajouter une couleur', () => maj((g) => { const [x, y] = [g.stops[g.stops.length - 2], g.stops[g.stops.length - 1]]; g.stops.splice(-1, 0, { pos: Math.round((x.pos + y.pos) / 2), color: x.color }); })));
    } else if (fond?.type === 'picture') {
      lignes.push(ligne('Image', bouton('Changer…', () => void image(), ImagePlus)), ligne('Transparence', curseur('Transparence', Math.round(100 - (fond.opacity ?? 1) * 100), 0, 100, ' %', (n, fini) => changer({ ...fond, opacity: 1 - n / 100 }, fini))), case_("Répéter l'image", !!fond.tile, (v) => { const { tile: _t, ...reste } = fond; changer(v ? { ...reste, tile: true } : reste, true); }));
    }
    return lignes;
  };

  const contour = (o: SlideObject & { stroke?: Stroke | null }, bouts: boolean): HTMLElement[] => {
    const s = o.stroke && o.stroke.width > 0 ? o.stroke : null;
    const maj = (f: (s: Stroke) => void): void => appliquer((x) => { if (x.type !== 'shape' && x.type !== 'image') return; const t: Stroke = x.stroke ? { ...x.stroke } : { color: 'tx1', width: 1.33 }; f(t); x.stroke = t; });
    const lignes = [ligne('Couleur', pastille({ titre: 'Couleur du contour', aucune: 'Aucun contour', thème, transparence: true, courante: () => s?.color ?? null, appliquer: (c) => (c ? maj((t) => { t.color = c; if (!t.width) t.width = 1.33; }) : appliquer((x) => { if (x.type === 'shape' || x.type === 'image') x.stroke = null; })) }))];
    if (!s) return lignes;
    lignes.push(ligne('Épaisseur', nombre('Épaisseur', Math.round(s.width * 0.75 * 100) / 100, { min: 0.25, max: 100, pas: 0.25, unité: 'pt' }, (n) => maj((t) => { t.width = n / 0.75; }))), ligne('Trait', choix('Style du trait', s.dash ?? 'solid', TIRETS, (v) => maj((t) => { if (v === 'solid') delete t.dash; else t.dash = v as Dash; }))));
    if (bouts) for (const [k, nom] of [['head', 'Début'], ['tail', 'Fin']] as const) {
      const b = s[k];
      lignes.push(ligne(nom, choix(`Flèche : ${nom.toLowerCase()}`, b?.type ?? '', BOUTS, (v) => maj((t) => { if (v) t[k] = { ...t[k], type: v as LineEnd['type'] }; else delete t[k]; })), b ? choix(`Taille de la flèche : ${nom.toLowerCase()}`, b.size ?? 'med', [['sm', 'Petite'], ['med', 'Moyenne'], ['lg', 'Grande']], (v) => maj((t) => { if (t[k]) t[k] = { ...t[k], size: v as 'sm' }; })) : null));
    }
    return lignes;
  };

  const effets = (o: SlideObject): HTMLElement[] => {
    const om = o.shadow;
    const lignes = [
      ligne('Opacité', curseur('Opacité', Math.round((o.opacity ?? 1) * 100), 0, 100, ' %', (n, fini) => appliquer((x) => { if (n >= 100) delete x.opacity; else x.opacity = n / 100; }, fini))),
      case_('Ombre', !!om, (v) => appliquer((x) => { if (v) x.shadow = { color: '#000000/40', blur: 8, distance: 4, angle: 45 }; else delete x.shadow; })),
    ];
    if (om) lignes.push(
      ligne('Couleur', pastille({ titre: "Couleur de l'ombre", aucune: null, thème, transparence: true, courante: () => om.color, appliquer: (c) => c && appliquer((x) => { if (x.shadow) x.shadow.color = c; }) })),
      ligne('Flou', curseur('Flou', Math.round(om.blur), 0, 60, ' px', (n, fini) => appliquer((x) => { if (x.shadow) x.shadow.blur = n; }, fini))),
      ligne('Distance', curseur('Distance', Math.round(om.distance), 0, 60, ' px', (n, fini) => appliquer((x) => { if (x.shadow) x.shadow.distance = n; }, fini))),
      ligne('Angle', curseur('Angle', Math.round(om.angle), 0, 359, '°', (n, fini) => appliquer((x) => { if (x.shadow) x.shadow.angle = n; }, fini))),
    );
    lignes.push(case_('Halo', !!o.glow, (v) => appliquer((x) => { if (v) x.glow = { color: 'accent1/60', size: 10 }; else delete x.glow; })));
    if (o.glow) { const g = o.glow; lignes.push(ligne('Halo', pastille({ titre: 'Couleur du halo', aucune: null, thème, transparence: true, courante: () => g.color, appliquer: (c) => c && appliquer((x) => { if (x.glow) x.glow.color = c; }) }), curseur('Taille du halo', Math.round(g.size), 1, 60, ' px', (n, fini) => appliquer((x) => { if (x.glow) x.glow.size = n; }, fini)))); }
    lignes.push(case_('Reflet', !!o.reflection, (v) => appliquer((x) => { if (v) x.reflection = true; else delete x.reflection; })));
    return lignes;
  };

  const géométrie = (o: SlideObject): HTMLElement[] => {
    const verrou = el('button', `tb-btn fmt-verrou${garderProportions ? ' is-active' : ''}`);
    verrou.type = 'button';
    verrou.title = 'Garder les proportions';
    verrou.setAttribute('aria-label', verrou.title);
    verrou.setAttribute('aria-pressed', String(garderProportions));
    verrou.append(icône(garderProportions ? Lock : LockOpen, 15));
    verrou.addEventListener('click', () => { garderProportions = !garderProportions; actualiser(true); });
    const taille = (w: number, h: number): void => scène.modifier((x) => redimensionner(x, garderProportions && w === o.w ? (x.w * h) / x.h : w, garderProportions && h === o.h ? (x.h * w) / x.w : h), true);
    return [
      ligne('Largeur', nombre('Largeur', enCm(o.w), { min: 0, max: 500, unité: 'cm' }, (n) => taille(enPx(n), o.h)), verrou),
      ligne('Hauteur', nombre('Hauteur', enCm(o.h), { min: 0, max: 500, unité: 'cm' }, (n) => taille(o.w, enPx(n)))),
      ligne('Horizontal', nombre('Position horizontale', enCm(o.x), { min: -500, max: 500, unité: 'cm' }, (n) => scène.modifier((x) => { x.x = enPx(n); }))),
      ligne('Vertical', nombre('Position verticale', enCm(o.y), { min: -500, max: 500, unité: 'cm' }, (n) => scène.modifier((x) => { x.y = enPx(n); }))),
      ligne('Rotation', nombre('Rotation', Math.round((o.rot ?? 0) * 10) / 10, { min: -360, max: 360, pas: 1, unité: '°' }, (n) => scène.modifier((x) => { const r = ((n % 360) + 360) % 360; if (r) x.rot = r; else delete x.rot; }))),
      case_('Verrouiller à cette place', !!o.locked, (v) => scène.modifier((x) => { if (v) x.locked = true; else delete x.locked; })),
    ];
  };

  const texte = (o: SlideObject): HTMLElement[] => {
    if (o.type !== 'shape' || !o.text) return [];
    const m = miseEnPage(o.text, origineDe(a.doc, a.diapo, o));
    const marge = (i: number, nom: string): HTMLElement => ligne(nom, nombre(`Marge : ${nom.toLowerCase()}`, enCm(m.inset[i]), { min: 0, max: 20, unité: 'cm' }, (n) => { const inset = [...m.inset] as [number, number, number, number]; inset[i] = enPx(n); scène.disposerTexte({ inset }); }));
    return [
      ligne('Ancrage', choix('Ancrage du texte', m.anchor, [['top', 'En haut'], ['middle', 'Au milieu'], ['bottom', 'En bas']], (v) => scène.disposerTexte({ anchor: v as TextLayout['anchor'] }))),
      ligne('Ajustement', choix('Ajustement automatique', m.fit, [['none', 'Aucun'], ['shrink', 'Réduire le texte'], ['grow', 'Agrandir la forme']], (v) => scène.disposerTexte({ fit: v as TextLayout['fit'] }))),
      ligne('Sens', choix('Sens du texte', m.vert ?? '', [['', 'Horizontal'], ['vert', 'Pivoté à droite'], ['vert270', 'Pivoté à gauche']], (v) => scène.disposerTexte({ vert: (v || undefined) as TextLayout['vert'] }))),
      ligne('Colonnes', nombre('Nombre de colonnes', m.columns ?? 1, { min: 1, max: 8, pas: 1 }, (n) => scène.disposerTexte({ columns: n > 1 ? Math.round(n) : undefined }))),
      marge(0, 'Marge gauche'), marge(2, 'Marge droite'), marge(1, 'Marge haute'), marge(3, 'Marge basse'),
      case_('Aller à la ligne au bord de la forme', m.wrap, (v) => scène.disposerTexte({ wrap: v })),
    ];
  };

  const construire = (): HTMLElement[] => {
    const s = scène.sélection();
    if (!s.length) {
      const fond = fondDe(a.doc, a.diapo);
      const poser = (f: Fill | undefined, fini: boolean): void => {
        const f2 = f ?? 'bg1';
        if (!fini) { a.diapo.background = f2; scène.dessiner(); return; }
        a.changer(() => { for (const i of a.choisies()) a.doc.slides[i].background = structuredClone(f2); }, 'tout');
      };
      return [
        section('fond', 'Arrière-plan de la diapositive', ...remplissage(fond, poser, false), case_('Masquer le décor du thème', !!a.diapo.noDecor, (v) => a.changer(() => { for (const i of a.choisies()) { const d = a.doc.slides[i]; if (v) d.noDecor = true; else delete d.noDecor; } }, 'tout'))),
        ligne('', bouton('Appliquer à toutes', () => a.changer(() => { const f = a.diapo.background; for (const d of a.doc.slides) { if (f === undefined) delete d.background; else d.background = structuredClone(f); } }, 'tout')), bouton('Remettre celui du thème', () => a.changer(() => { for (const i of a.choisies()) delete a.doc.slides[i].background; }, 'tout'))),
      ];
    }
    const o = s[0];
    const uneLigne = o.type === 'shape' && (estLigne(o.shape) || (!!o.path && o.fill === null));
    const sections: (HTMLElement | null)[] = [];
    if (o.type === 'shape' && !uneLigne) sections.push(section('remplissage', 'Remplissage', ...remplissage(o.fill, (f, fini) => appliquer((x) => { if (x.type === 'shape' && !estLigne(x.shape)) x.fill = structuredClone(f ?? null); }, fini))));
    if (o.type === 'table') sections.push(section('remplissage', 'Remplissage des cellules', ...remplissage(scène.cellulesChoisies(o)[0]?.fill, (f, fini) => { const poser = (x: SlideObject): void => { if (x.type === 'table') for (const c of scène.cellulesChoisies(x)) { if (f === undefined) delete c.fill; else c.fill = structuredClone(f); } }; if (fini) scène.modifier(poser); else { scène.sélection().forEach(poser); scène.dessiner(); } }, true, 'Celui du style')));
    if (o.type === 'image') sections.push(section('image', 'Image',
      ligne('Luminosité', curseur('Luminosité', Math.round(o.brightness ?? 0), -100, 100, '', (n, fini) => appliquer((x) => { if (x.type === 'image') { if (n) x.brightness = n; else delete x.brightness; } }, fini))),
      ligne('Contraste', curseur('Contraste', Math.round(o.contrast ?? 0), -100, 100, '', (n, fini) => appliquer((x) => { if (x.type === 'image') { if (n) x.contrast = n; else delete x.contrast; } }, fini))),
      case_('Niveaux de gris', !!o.gray, (v) => appliquer((x) => { if (x.type === 'image') { if (v) x.gray = true; else delete x.gray; } })),
      bouton(scène.rogne ? 'Terminer le rognage' : 'Rogner', () => scène.rogner()),
    ));
    if (o.type === 'media') sections.push(section('image', 'Lecture',
      case_('Lire automatiquement', !!o.autoplay, (v) => scène.modifier((x) => { if (x.type === 'media') { if (v) x.autoplay = true; else delete x.autoplay; } })),
      case_('Recommencer à la fin', !!o.loop, (v) => scène.modifier((x) => { if (x.type === 'media') { if (v) x.loop = true; else delete x.loop; } })),
    ));
    if (o.type === 'shape' || o.type === 'image') sections.push(section('contour', uneLigne ? 'Trait' : 'Contour', ...contour(o, uneLigne)));
    if (o.type !== 'table') sections.push(section('effets', 'Effets', ...effets(o)));
    if (o.type === 'shape' && !uneLigne) sections.push(section('texte', 'Texte', ...texte(o)));
    if (s.length === 1) sections.push(section('taille', 'Taille et position', ...géométrie(o)));
    return sections.filter((x): x is HTMLElement => !!x);
  };

  const actualiser = (forcer = false): void => {
    if (!volet.ouvert) return;
    const neuve = [a.courante, ...scène.sélection().map((o) => o.id)].join();
    // On ne reconstruit pas sous les doigts : un curseur qu'on tire, un champ où l'on tape.
    const actif = document.activeElement as HTMLInputElement | null;
    if (!forcer && neuve === signature && actif && volet.corps.contains(actif) && (actif.type === 'range' || actif.type === 'number') && actif.matches(':active')) return;
    signature = neuve;
    const y = volet.corps.scrollTop;
    const repère = actif && volet.corps.contains(actif) ? actif.getAttribute('aria-label') : null;
    volet.corps.replaceChildren(...construire());
    volet.corps.scrollTop = y;
    if (repère) [...volet.corps.querySelectorAll<HTMLElement>('[aria-label]')].find((e) => e.getAttribute('aria-label') === repère)?.focus();
  };
  volet.element.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); scène.element.focus(); } });
  return Object.assign(volet, { actualiser: () => actualiser(), montrerSection: (id: string) => { ouvertes.add(id); volet.ouvrir(); actualiser(true); volet.corps.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: 'start' }); } });
}
