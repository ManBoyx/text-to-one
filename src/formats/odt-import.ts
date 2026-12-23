import type { JSONContent } from '@tiptap/core';
import { dessinDImage } from '../shared/blocs-texte';
import { nettoyerGraphique } from '../shared/graphiques';
import { nomDAncre } from '../shared/renvois';
import { formuleValide } from '../shared/math';
import { bandeVide, nettoyerPage, pageParDéfaut, type Bande, type Commentaire, type MiseEnPage } from '../shared/mise-en-page';
import { miseEnForme, type MiseEnFormeDeStyle, type StylesDuDocument } from '../shared/styles-texte';
import { FormatError } from './errors';
import { adresseSûre, enDocument, formeDePuce, fusionnerTextes, imagesIgnorées } from './listes';
import { mathMLEnLatex } from './mathml';
import { lireGraphiqueOdf } from './odf/graphique';
import { enPixels, enPoints, ouvrirOdf, type DocumentOdf } from './odf/paquet';
import { attr, attrNombre, descendants, enfants, premier } from './xml';

type Noeud = JSONContent;
type Marque = NonNullable<Noeud['marks']>[number];

const INVALIDE = "Ce fichier n'est pas un document OpenDocument valide.";
const arrondir = (v: number): number => Math.round(v * 10) / 10;
const enMm = (l: string | null | undefined): number | undefined => { const px = enPixels(l); return px === undefined ? undefined : arrondir((px / 96) * 25.4); };
const mmPrécis = (l: string | null | undefined): number | undefined => { const px = enPixels(l); return px === undefined ? undefined : (px / 96) * 25.4; };
const enPt = (l: string | null | undefined): number | undefined => { const p = enPoints(l); return p === undefined ? undefined : arrondir(p); };
const hex = (c: string | null | undefined): string | undefined => (/^#[0-9a-f]{6}$/i.test(c ?? '') ? c!.toLowerCase() : undefined);

interface Style { nom: string; affiché: string; famille: string; parent: string | null; élément: Element }
const ÉQUIVALENTS: Record<string, string> = { title: 'titre', subtitle: 'soustitre', caption: 'legende', 'sans interligne': 'sansinterligne' };

export function importerOdt(octets: Uint8Array): { doc: Noeud; warnings: string[] } {
  const odf = ouvrirOdf(octets, INVALIDE);
  const corps = premier(odf.contenu, 'body', 'text');
  if (!corps) throw new FormatError(INVALIDE);
  return new Lecture(odf, corps).lire();
}

class Lecture {
  private readonly styles = new Map<string, Style>();
  private readonly listes = new Map<string, Element>();
  private readonly polices = new Map<string, string>();
  private readonly retenus = new Map<string, { id: string; nom: string }>();
  private normal: MiseEnFormeDeStyle;
  private readonly commentaires: Record<string, Commentaire> = {};
  private readonly ouverts: string[] = [];
  private readonly insertions: Marque[] = [];
  private readonly révisions = new Map<string, { type: 'insertion' | 'suppression'; auteur: string; date: string; région: Element }>();
  private readonly avertissements = new Set<string>();
  private readonly comptes = new Map<string, number>();
  private images = 0;
  private largeurUtile = 605;

  /** Les repères auxquels mènent des liens du document. */
  private readonly ancres: Set<string>;
  constructor(private readonly odf: DocumentOdf, private readonly corps: Element) {
    this.ancres = new Set([
      ...descendants(corps, 'a').map((x) => (attr(x, 'href') ?? '').replace(/^#(.*?)(\|\w+)?$/, '#$1')).filter((h) => h.startsWith('#')).map((h) => h.slice(1)),
      ...['bookmark-ref', 'sequence-ref'].flatMap((n) => descendants(corps, n)).map((x) => attr(x, 'ref-name') ?? ''),
    ].filter(Boolean));
    for (const racine of new Set([odf.styles, odf.contenu])) {
      for (const f of descendants(premier(racine, 'font-face-decls'), 'font-face')) this.polices.set(attr(f, 'name') ?? '', (attr(f, 'font-family') ?? '').replace(/['"]/g, ''));
      for (const groupe of [premier(racine, 'styles'), premier(racine, 'automatic-styles')]) {
        for (const s of enfants(groupe)) {
          const nom = attr(s, 'name') ?? '';
          if (s.localName === 'style') this.styles.set(`${attr(s, 'family')}|${nom}`, { nom, affiché: (attr(s, 'display-name') ?? nom).toLowerCase(), famille: attr(s, 'family') ?? '', parent: attr(s, 'parent-style-name'), élément: s });
          else if (s.localName === 'default-style') this.styles.set(`${attr(s, 'family')}|`, { nom: '', affiché: '', famille: attr(s, 'family') ?? '', parent: null, élément: s });
          else if (s.localName === 'list-style') this.listes.set(nom, s);
        }
      }
    }
    this.normal = { police: 'Liberation Serif', taille: 12, interligne: 1, avant: 0, apres: 0, ...this.mise('paragraph', '') , ...this.mise('paragraph', 'Standard') };
    for (const région of enfants(premier(corps, 'tracked-changes'), 'changed-region')) {
      const genre = enfants(région)[0];
      if (!genre) continue;
      const infos = premier(genre, 'change-info');
      this.révisions.set(attr(région, 'id') ?? '', { type: genre.localName === 'deletion' ? 'suppression' : 'insertion', auteur: premier(infos, 'creator')?.textContent ?? '', date: premier(infos, 'date')?.textContent ?? '', région: genre });
    }
  }

  // ---------- Styles ----------

  private lignée(famille: string, nom: string | null): Style[] {
    const chaîne: Style[] = [];
    let s = nom === null ? undefined : this.styles.get(`${famille}|${nom}`);
    while (s && chaîne.length < 12 && !chaîne.includes(s)) {
      chaîne.unshift(s);
      s = s.parent ? this.styles.get(`${famille}|${s.parent}`) : undefined;
    }
    return chaîne;
  }
  private propriété(famille: string, nom: string | null, groupe: string, clé: string): string | null {
    for (const s of this.lignée(famille, nom).reverse()) {
      const v = attr(premier(s.élément, groupe), clé);
      if (v !== null) return v;
    }
    return null;
  }
  private uneMise(e: Element): MiseEnFormeDeStyle {
    const p = premier(e, 'paragraph-properties');
    const t = premier(e, 'text-properties');
    const f: MiseEnFormeDeStyle = {};
    const police = attr(t, 'font-name') ? (this.polices.get(attr(t, 'font-name')!) ?? attr(t, 'font-name')!) : (attr(t, 'font-family') ?? '').replace(/['"]/g, '');
    if (police) f.police = police.split(',')[0].trim();
    const taille = attr(t, 'font-size');
    if (taille && !taille.endsWith('%')) f.taille = enPt(taille);
    if (attr(t, 'use-window-font-color') === 'true') f.couleur = '#000000';
    if (hex(attr(t, 'color'))) f.couleur = hex(attr(t, 'color'));
    const [gras, italique, souligne, casse] = [attr(t, 'font-weight'), attr(t, 'font-style'), attr(t, 'text-underline-style'), attr(t, 'text-transform')];
    if (gras) f.gras = gras === 'bold' || Number(gras) >= 600;
    if (italique) f.italique = italique !== 'normal';
    if (souligne) f.souligne = souligne !== 'none';
    if (casse) f.majuscules = casse === 'uppercase';
    const alignement = { center: 'center', end: 'right', right: 'right', justify: 'justify', start: 'left', left: 'left' }[attr(p, 'text-align') ?? ''];
    if (alignement) f.alignement = alignement as MiseEnFormeDeStyle['alignement'];
    const interligne = attr(p, 'line-height');
    if (interligne?.endsWith('%')) f.interligne = Math.round(parseFloat(interligne)) / 100;
    else if (interligne === 'normal') f.interligne = 1;
    const marge = attr(p, 'margin');
    const [avant, apres, retrait, premiere] = [enPt(attr(p, 'margin-top') ?? marge), enPt(attr(p, 'margin-bottom') ?? marge), enMm(attr(p, 'margin-left') ?? marge), enMm(attr(p, 'text-indent'))];
    if (avant !== undefined) f.avant = Math.max(0, avant);
    if (apres !== undefined) f.apres = Math.max(0, apres);
    if (retrait !== undefined) f.retrait = Math.max(0, retrait);
    if (premiere !== undefined) f.premiere = premiere;
    return f;
  }
  private mise(famille: string, nom: string | null): MiseEnFormeDeStyle {
    return Object.assign({}, ...this.lignée(famille, nom).map((s) => this.uneMise(s.élément)));
  }
  /** Le style commun d'un paragraphe : le premier de sa lignée qui n'est pas un style automatique. */
  private commun(nom: string | null): Style | null {
    const communs = premier(this.odf.styles, 'styles');
    return this.lignée('paragraph', nom).reverse().find((s) => s.élément.parentElement === communs || (this.odf.styles === this.odf.contenu && s.élément.parentElement?.localName === 'styles')) ?? null;
  }
  private niveauDeTitre(e: Element): number | null {
    if (e.localName === 'h') return Math.min(6, Math.max(1, attrNombre(e, 'outline-level') ?? 1));
    for (const s of this.lignée('paragraph', attr(e, 'style-name')).reverse()) {
      const n = /^heading ([1-6])$/.exec(s.affiché)?.[1];
      if (n) return Number(n);
    }
    return null;
  }

  // ---------- Texte ----------

  private marques(nom: string | null, base: MiseEnFormeDeStyle, dansLien: boolean): Marque[] {
    const chaîne = this.lignée('text', nom);
    if (!chaîne.length) return [];
    const f = this.mise('text', nom);
    const lire = (clé: string) => this.propriété('text', nom, 'text-properties', clé);
    const m: Marque[] = [];
    if (f.gras && !base.gras) m.push({ type: 'bold' });
    if (f.italique && !base.italique) m.push({ type: 'italic' });
    if (f.souligne && !dansLien && !base.souligne) {
      const forme = lire('text-underline-type') === 'double' ? 'double' : { dotted: 'dotted', dash: 'dashed', 'long-dash': 'dashed', wave: 'wavy' }[lire('text-underline-style') ?? ''];
      m.push(forme ? { type: 'underline', attrs: { forme } } : { type: 'underline' });
    }
    if (!['none', null].includes(lire('text-line-through-style'))) m.push({ type: 'strike' });
    const position = lire('text-position') ?? '';
    const décalage = position.startsWith('super') ? 1 : position.startsWith('sub') ? -1 : parseFloat(position) || 0;
    if (décalage) m.push({ type: décalage > 0 ? 'superscript' : 'subscript' });
    const fond = hex(lire('background-color'));
    if (fond && fond !== '#ffffff') m.push({ type: 'highlight', attrs: { color: fond } });
    const attrs: Record<string, unknown> = {};
    if (f.couleur && !dansLien && f.couleur !== (base.couleur ?? '#000000')) attrs.color = f.couleur;
    if (f.police && f.police !== base.police) attrs.fontFamily = f.police;
    if (f.taille && f.taille !== base.taille && !décalage) attrs.fontSize = `${f.taille}pt`;
    if (f.majuscules && !base.majuscules) attrs.casse = 'majuscules';
    else if (lire('font-variant') === 'small-caps') attrs.casse = 'petites-capitales';
    const espacement = enPt(lire('letter-spacing'));
    if (espacement) attrs.espacement = espacement;
    if (Object.keys(attrs).length) m.push({ type: 'textStyle', attrs });
    return m;
  }

  private réunir(a: Marque[], b: Marque[]): Marque[] {
    const clé = (m: Marque) => (m.type === 'commentaire' ? `c${m.attrs?.id}` : m.type);
    const nouvelles = new Set(b.map(clé));
    return [...a.filter((m) => !nouvelles.has(clé(m))), ...b]; // le style le plus proche du texte l'emporte
  }

  /** Lit le contenu d'un paragraphe. Les encadrés qu'il porte sont rendus à part : ils se placent avant lui. */
  private enLigne(parent: Element, marques: Marque[], base: MiseEnFormeDeStyle, encadrés: Noeud[]): Noeud[] {
    const sortie: Noeud[] = [];
    const texte = (t: string) => {
      const toutes = this.réunir(marques, [...this.insertions, ...this.ouverts.map((id) => ({ type: 'commentaire', attrs: { id } }))]);
      if (t) sortie.push({ type: 'text', text: t, ...(toutes.length ? { marks: toutes } : {}) });
    };
    for (const n of Array.from(parent.childNodes)) {
      if (n.nodeType === 3) {
        // OpenDocument compte une suite de blancs pour un seul espace ; ceux du bord d'un paragraphe ne comptent pas.
        let t = (n.nodeValue ?? '').replace(/[ \t\r\n]+/g, ' ');
        const dernier = sortie[sortie.length - 1];
        if (t.startsWith(' ') && ((!sortie.length && (parent.localName === 'p' || parent.localName === 'h')) || dernier?.text?.endsWith(' '))) t = t.slice(1);
        texte(t);
        continue;
      }
      if (n.nodeType !== 1) continue;
      const e = n as Element;
      switch (e.localName) {
        case 's': texte(' '.repeat(Math.min(500, attrNombre(e, 'c') ?? 1))); break;
        case 'tab': texte('\t'); break;
        case 'line-break': sortie.push({ type: 'hardBreak' }); break;
        case 'soft-hyphen': texte('\u00ad'); break;
        case 'span': sortie.push(...this.enLigne(e, this.réunir(marques, this.marques(attr(e, 'style-name'), base, marques.some((m) => m.type === 'link'))), base, encadrés)); break;
        case 'a': {
          const href = (attr(e, 'href') ?? '').replace(/\|(outline|region|table|frame|graphic|ole)$/, ''); // LibreOffice dit ce que vise le lien
          sortie.push(...this.enLigne(e, adresseSûre(href) ? this.réunir(marques, [{ type: 'link', attrs: { href } }]) : marques, base, encadrés));
          break;
        }
        case 'note': {
          const contenu = enfants(premier(e, 'note-body')).map((p) => p.textContent ?? '').join('\n').trim();
          sortie.push({ type: 'note', attrs: { texte: contenu } });
          break;
        }
        case 'annotation': this.annotation(e, sortie); break;
        case 'annotation-end': {
          const i = this.ouverts.indexOf(this.idDeCommentaire(attr(e, 'name') ?? ''));
          if (i >= 0) this.ouverts.splice(i, 1);
          break;
        }
        case 'change-start': case 'change': case 'change-end': this.révision(e, sortie, marques, base, encadrés); break;
        case 'frame': case 'custom-shape': case 'g': case 'rect': case 'ellipse': case 'line': sortie.push(...this.cadre(e, encadrés)); break;
        case 'bookmark-ref': case 'sequence-ref': case 'reference-ref': {
          const nom = `#${attr(e, 'ref-name') ?? ''}`;
          sortie.push(...this.enLigne(e, adresseSûre(nom) ? this.réunir(marques, [{ type: 'link', attrs: { href: nom } }]) : marques, base, encadrés));
          break;
        }
        case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'reference-mark': case 'soft-page-break': case 'tracked-changes': break;
        default: sortie.push(...this.enLigne(e, marques, base, encadrés)); // champs, repères, traits d'union… : leur texte
      }
    }
    return sortie;
  }

  private idDeCommentaire = (nom: string): string => `c${nom.replace(/^c_c?/, '').replace(/[^\w-]/g, '').slice(0, 50)}`;

  private annotation(e: Element, sortie: Noeud[]): void {
    const nom = attr(e, 'name') ?? '';
    const c: Commentaire = { auteur: premier(e, 'creator')?.textContent ?? '', date: (premier(e, 'date')?.textContent ?? '').replace(/\.\d+$/, ''), texte: descendants(e, 'p').map((p) => p.textContent ?? '').join('\n').trim() };
    if (attr(e, 'resolved') === 'true') c.resolu = true;
    const parent = attr(e, 'parent-name');
    const notre = /^r_(.+)_\d+$/.exec(nom)?.[1];
    const cible = parent ? this.commentaires[this.idDeCommentaire(parent)] : notre ? this.commentaires[this.idDeCommentaire(`c_${notre}`)] : undefined;
    if (cible) {
      (cible.reponses ??= []).push({ auteur: c.auteur, date: c.date, texte: c.texte });
      return;
    }
    const id = nom ? this.idDeCommentaire(nom) : `c${Object.keys(this.commentaires).length}`;
    this.commentaires[id] = c;
    if (nom && descendants(this.corps, 'annotation-end').some((f) => attr(f, 'name') === nom)) this.ouverts.push(id);
    else {
      // Un commentaire posé sur un point : on l'accroche au texte qui précède.
      const avant = [...sortie].reverse().find((n) => n.type === 'text');
      if (avant) avant.marks = [...(avant.marks ?? []), { type: 'commentaire', attrs: { id } }];
      else delete this.commentaires[id];
    }
  }

  private révision(e: Element, sortie: Noeud[], marques: Marque[], base: MiseEnFormeDeStyle, encadrés: Noeud[]): void {
    const r = this.révisions.get(attr(e, 'change-id') ?? '');
    if (!r) return;
    const marque: Marque = { type: r.type, attrs: { auteur: r.auteur, date: r.date } };
    if (e.localName === 'change-start' && r.type === 'insertion') this.insertions.push(marque);
    else if (e.localName === 'change-end') this.insertions.pop();
    else if (e.localName === 'change') {
      const paragraphes = enfants(r.région).filter((x) => x.localName === 'p' || x.localName === 'h');
      paragraphes.forEach((p, i) => {
        if (i) sortie.push({ type: 'hardBreak' });
        sortie.push(...this.enLigne(p, [...marques, marque], base, encadrés));
      });
    }
  }

  private cadre(e: Element, encadrés: Noeud[]): Noeud[] {
    const nom = attr(e, 'style-name');
    const lire = (clé: string) => this.propriété('graphic', nom, 'graphic-properties', clé);
    const largeur = Math.round(enPixels(attr(e, 'width')) ?? 0);
    const hauteur = Math.round(enPixels(attr(e, 'height')) ?? 0);
    const position = lire('horizontal-pos');
    const enTexte = attr(e, 'anchor-type') === 'as-char';
    const x = enPixels(attr(e, 'x'));
    const tournure = lire('wrap');
    const habillage = enTexte ? null : tournure === 'none' ? 'centre' : position === 'left' ? 'gauche' : position === 'right' ? 'droite' : position === 'center' ? 'centre' : x !== undefined ? (x + largeur / 2 > this.largeurUtile / 2 ? 'droite' : 'gauche') : null;
    const objet = premier(e, 'object');
    if (objet) {
      const racine = enfants(objet)[0] ?? this.odf.partie(`${(attr(objet, 'href') ?? '').replace(/^\.\//, '')}/content.xml`);
      const formule = racine ? (racine.localName === 'math' ? racine : descendants(racine, 'math')[0]) : undefined;
      if (formule) {
        const nôtre = premier(e, 'desc')?.textContent ?? '';
        const latex = nôtre && formuleValide(nôtre) ? nôtre : mathMLEnLatex(formule);
        return formuleValide(latex) ? [{ type: 'mathInline', attrs: { latex } }] : [{ type: 'text', text: formule.textContent ?? '' }].filter((t) => t.text);
      }
      const graphique = nettoyerGraphique(lireGraphiqueOdf(racine ?? null)?.graphique);
      if (graphique?.séries.length) {
        const [width, height] = [largeur || 480, hauteur || 288];
        return [{ type: 'image', attrs: { src: dessinDImage({ graphique, width, height }), alt: premier(e, 'desc')?.textContent || graphique.titre || '', width, height, ...(habillage ? { habillage } : {}), graphique } }];
      }
    }
    const zone = premier(e, 'text-box') ?? (e.localName !== 'frame' && descendants(e, 'p').some((p) => p.textContent?.trim()) ? e : undefined);
    if (zone) {
      // Une image avec sa légende est rangée dans un cadre : l'image d'abord, puis la légende.
      const contenu = this.blocs(enfants(zone).filter((c) => !c.localName.startsWith('enhanced')));
      const largeurDeZone = largeur || Math.round(enPixels(attr(zone, 'min-width')) ?? 0);
      const bord = /(#[0-9a-f]{6})/i.exec(lire('border') ?? lire('border-top') ?? '')?.[1];
      encadrés.push({ type: 'zoneTexte', attrs: { habillage, largeur: largeurDeZone ? Math.min(100, Math.max(10, Math.round((largeurDeZone / this.largeurUtile) * 100))) : null, fond: hex(lire('background-color')) ?? hex(lire('fill-color')) ?? null, bordure: bord ?? null }, content: contenu });
      return [];
    }
    const image = enfants(e, 'image').map((i) => this.odf.image(i)).find((i) => i && /^data:image\/(png|jpeg|gif|webp|bmp|svg)/.test(i));
    if (image) return [{ type: 'image', attrs: { src: image, alt: premier(e, 'desc')?.textContent ?? premier(e, 'title')?.textContent ?? '', ...(largeur ? { width: largeur } : {}), ...(hauteur ? { height: hauteur } : {}), ...(habillage ? { habillage } : {}) } }];
    if (premier(e, 'image')) this.images++;
    else if (e.localName !== 'frame' || objet) this.avertissements.add('Les dessins et graphiques ne sont pas repris.');
    return [];
  }

  // ---------- Blocs ----------

  private paragraphe(e: Element, enListe: boolean, enCellule: boolean): Noeud[] {
    const nom = attr(e, 'style-name');
    const niveau = this.niveauDeTitre(e);
    const commun = this.commun(nom);
    const affiché = commun?.affiché ?? '';
    const citation = affiché === 'quotations' || affiché === 'citation';
    const duStyle = { ...this.normal, ...(commun ? this.mise('paragraph', commun.nom) : {}) };
    const complet = { ...this.normal, ...this.mise('paragraph', nom) };
    const équivalent = ÉQUIVALENTS[affiché];
    const personnel = !niveau && commun && affiché.length > 0 && (équivalent || /^TTO_5f_/.test(commun.nom));
    if (personnel) this.retenus.set(commun.nom, { id: équivalent ?? commun.nom.replace(/^TTO_5f_/, ''), nom: attr(commun.élément, 'display-name') ?? commun.nom });
    const référence = niveau || personnel || citation ? duStyle : this.normal;

    const attrs: Record<string, unknown> = {};
    if (personnel) attrs.style = this.retenus.get(commun.nom)!.id;
    if (complet.alignement && complet.alignement !== (référence.alignement ?? 'left')) attrs.textAlign = complet.alignement;
    if (complet.interligne && Math.abs(complet.interligne - (référence.interligne ?? 1)) > 0.01) attrs.lineHeight = String(complet.interligne);
    const [avant, apres] = enCellule ? [0, 0] : [référence.avant ?? 0, référence.apres ?? 0];
    if ((complet.avant ?? 0) !== avant) attrs.avant = complet.avant;
    if ((complet.apres ?? 0) !== apres) attrs.apres = complet.apres;
    if (!enListe && !citation) {
      if ((complet.retrait ?? 0) !== (référence.retrait ?? 0)) attrs.retrait = complet.retrait;
      if ((complet.premiere ?? 0) !== (référence.premiere ?? 0)) attrs.premiere = complet.premiere;
      const droit = enMm(this.propriété('paragraph', nom, 'paragraph-properties', 'margin-right'));
      if (droit) attrs.retraitDroit = droit;
    }
    const lire = (clé: string) => this.propriété('paragraph', nom, 'paragraph-properties', clé);
    const fond = hex(lire('background-color'));
    if (fond && fond !== '#ffffff') attrs.fond = fond;
    const trait = (clé: string) => !['none', null].includes(lire(clé)?.split(' ').pop() === 'none' ? 'none' : lire(clé));
    if (!citation) {
      const bordure = trait('border') || (trait('border-top') && trait('border-bottom')) ? 'cadre' : trait('border-bottom') ? 'bas' : trait('border-top') ? 'haut' : trait('border-left') ? 'gauche' : null;
      if (bordure) attrs.bordure = bordure;
    }

    const ancre = this.ancres.size ? descendants(e, 'bookmark').concat(descendants(e, 'bookmark-start'), descendants(e, 'sequence')).map((b) => attr(b, b.localName === 'sequence' ? 'ref-name' : 'name') ?? '').find((a) => this.ancres.has(a)) : undefined;
    if (nomDAncre(ancre)) attrs.ancre = ancre;

    const encadrés: Noeud[] = [];
    // Un style qu'on ne garde pas laisse au texte sa police, sa taille et sa couleur.
    const contenu = fusionnerTextes(this.enLigne(e, niveau || personnel || citation ? this.écart(complet, duStyle) : this.écart(complet, this.normal), complet, encadrés));
    const noeuds: Noeud[] = [];
    if (!enCellule && (this.propriété('paragraph', nom, 'paragraph-properties', 'break-before') === 'page')) noeuds.push({ type: 'pageBreak' });
    noeuds.push(...encadrés);
    const seule = contenu.length === 1 && contenu[0].type === 'mathInline' && attrs.textAlign === 'center' && !enListe ? contenu[0] : null;
    if (seule) noeuds.push({ type: 'mathBlock', attrs: seule.attrs });
    else if (affiché === 'horizontal line' && !contenu.length) noeuds.push({ type: 'horizontalRule' });
    else if (commun?.nom === 'Preformatted_20_Text') noeuds.push({ type: 'codeBlock', ...(contenu.length ? { content: [{ type: 'text', text: contenu.map((c) => (c.type === 'hardBreak' ? '\n' : (c.text ?? ''))).join('') }] } : {}) });
    else if (contenu.length || !encadrés.length) {
      const p: Noeud = niveau ? { type: 'heading', attrs: { level: niveau, ...attrs } } : { type: 'paragraph', ...(Object.keys(attrs).length ? { attrs } : {}) };
      if (contenu.length) p.content = contenu;
      noeuds.push(citation ? { type: 'blockquote', content: [p] } : p);
    }
    if (!enCellule && this.propriété('paragraph', nom, 'paragraph-properties', 'break-after') === 'page') noeuds.push({ type: 'pageBreak' });
    return noeuds;
  }

  private écart(f: MiseEnFormeDeStyle, base: MiseEnFormeDeStyle): Marque[] {
    const attrs: Record<string, unknown> = {};
    if (f.couleur && f.couleur !== (base.couleur ?? '#000000')) attrs.color = f.couleur;
    if (f.police && f.police !== base.police) attrs.fontFamily = f.police;
    if (f.taille && f.taille !== base.taille) attrs.fontSize = `${f.taille}pt`;
    return [...(f.gras && !base.gras ? [{ type: 'bold' }] : []), ...(f.italique && !base.italique ? [{ type: 'italic' }] : []), ...(f.souligne && !base.souligne ? [{ type: 'underline' }] : []), ...(Object.keys(attrs).length ? [{ type: 'textStyle', attrs }] : [])];
  }

  private liste(e: Element, niveau: number, styleHérité: string | null): Noeud[] {
    const premierP = descendants(e, 'p')[0] ?? descendants(e, 'h')[0];
    const nom = attr(e, 'style-name') ?? styleHérité ?? this.lignée('paragraph', attr(premierP, 'style-name')).map((s) => attr(s.élément, 'list-style-name')).filter(Boolean).pop() ?? null;
    const définition = enfants(this.listes.get(nom ?? '')).find((l) => attrNombre(l, 'level') === niveau + 1);
    const format = attr(définition, 'num-format') ?? '';
    const numérotée = définition?.localName === 'list-level-style-number' && format !== '';
    const items = enfants(e).filter((i) => i.localName === 'list-item' || i.localName === 'list-header');
    // Une liste peut n'être qu'un cadre autour de sa sous-liste, ou autour d'un titre numéroté.
    const blocsDe = items.map((i) => enfants(i));
    if (blocsDe.every((b) => b.every((x) => x.localName === 'h'))) return blocsDe.flatMap((b) => b.flatMap((h) => this.paragraphe(h, true, false)));
    const clé = `${nom}|${niveau}`;
    const début = attrNombre(items[0], 'start-value') ?? (attr(e, 'continue-numbering') === 'true' || attr(e, 'continue-list') ? (this.comptes.get(clé) ?? 0) + 1 : (attrNombre(définition, 'start-value') ?? 1));
    const contenu = items.map((i): Noeud => {
      const blocs = enfants(i).flatMap((b) => (b.localName === 'list' ? this.liste(b, niveau + 1, nom) : b.localName === 'p' || b.localName === 'h' ? this.paragraphe(b, true, false) : this.blocs([b])));
      if (!blocs.length || !['paragraph'].includes(blocs[0].type ?? '')) blocs.unshift({ type: 'paragraph' });
      return { type: 'listItem', content: blocs };
    });
    if (!contenu.length) return [];
    this.comptes.set(clé, début + contenu.length - 1);
    // Nos listes de tâches : une case au début de chaque élément.
    const cases = contenu.map((c) => /^([☐☑☒])\s*/.exec(c.content?.[0]?.content?.[0]?.text ?? ''));
    if (cases.every(Boolean)) {
      return [{ type: 'taskList', content: contenu.map((c, i) => {
        const p = c.content![0];
        p.content![0].text = p.content![0].text!.slice(cases[i]![0].length);
        if (!p.content![0].text) p.content!.shift();
        if (!p.content!.length) delete p.content;
        return { type: 'taskItem', attrs: { checked: cases[i]![1] !== '☐' }, content: c.content };
      }) }];
    }
    const attrs: Record<string, unknown> = {};
    if (numérotée) {
      if (début !== 1) attrs.start = début;
      if (/^[1aAiI]$/.test(format) && format !== ['1', 'a', 'i'][niveau % 3]) attrs.type = format;
    } else {
      const forme = formeDePuce(attr(définition, 'bullet-char'));
      if (forme && forme !== ['', 'cercle', 'carre'][niveau % 3]) attrs.puce = forme;
    }
    return [{ type: numérotée ? 'orderedList' : 'bulletList', ...(Object.keys(attrs).length ? { attrs } : {}), content: contenu }];
  }

  private profondeur = 0;
  private tableau(e: Element): Noeud | null {
    // Au-delà de quelques tableaux emboîtés, on ne garde que le texte : des fichiers piégés en contiennent des milliers.
    if (this.profondeur >= 6) {
      const texte = (e.textContent ?? '').trim();
      return texte ? { type: 'paragraph', content: [{ type: 'text', text: texte }] } : null;
    }
    this.profondeur++;
    try {
      return this.rangées(e);
    } finally {
      this.profondeur--;
    }
  }
  private rangées(e: Element): Noeud | null {
    const largeurs = enfants(e).flatMap((c) => (c.localName === 'table-column' ? [c] : c.localName === 'table-columns' || c.localName === 'table-header-columns' ? enfants(c, 'table-column') : [])).flatMap((c) => {
      const l = Math.round(enPixels(this.propriété('table-column', attr(c, 'style-name'), 'table-column-properties', 'column-width')) ?? 0);
      return Array<number>(Math.min(200, attrNombre(c, 'number-columns-repeated') ?? 1)).fill(l);
    });
    const entête = premier(e, 'table-header-rows');
    const rangées = enfants(e).flatMap((r) => (r.localName === 'table-row' ? [r] : r.localName === 'table-rows' || r.localName === 'table-header-rows' ? enfants(r, 'table-row') : []));
    let [avecBord, total, latéraux] = [0, 0, 0];
    const lignes = rangées.map((r): Noeud => {
      let colonne = 0;
      const cellules: Noeud[] = [];
      for (const c of enfants(r)) {
        const répétées = attrNombre(c, 'number-columns-repeated') ?? 1;
        if (c.localName !== 'table-cell') {
          colonne += répétées;
          continue;
        }
        for (let i = 0; i < Math.min(200, répétées); i++) {
          const [k, l] = [attrNombre(c, 'number-columns-spanned') ?? 1, attrNombre(c, 'number-rows-spanned') ?? 1];
          const nom = attr(c, 'style-name');
          const lire = (clé: string) => this.propriété('table-cell', nom, 'table-cell-properties', clé);
          const trait = (côté: string) => { const v = lire(`border-${côté}`) ?? lire('border'); return !!v && !v.includes('none'); };
          total++;
          if (trait('top') || trait('bottom')) avecBord++;
          if (trait('left') || trait('right')) latéraux++;
          const enEntête = !!entête && r.parentElement === entête;
          const fond = hex(lire('background-color'));
          const vertical = lire('vertical-align');
          const connues = largeurs.slice(colonne, colonne + k);
          const contenu = this.blocs(enfants(c), true);
          cellules.push({
            type: enEntête ? 'tableHeader' : 'tableCell',
            attrs: { colspan: k, rowspan: l, ...(connues.length === k && connues.every((x) => x > 0) ? { colwidth: connues } : {}), ...(fond && fond !== '#ffffff' && !(enEntête && fond === '#f2f2f2') ? { fond } : {}), ...(vertical === 'middle' || vertical === 'bottom' ? { vertical } : {}) },
            content: contenu.length ? contenu : [{ type: 'paragraph' }],
          });
          colonne += 1; // les cases couvertes par une fusion sont écrites à la suite
        }
      }
      return { type: 'tableRow', content: cellules };
    }).filter((l) => l.content!.length);
    if (!lignes.length) return null;
    const bordures = !avecBord && !latéraux ? 'aucune' : avecBord === total && !latéraux ? 'lignes' : avecBord * 2 < total ? 'exterieures' : null;
    return { type: 'table', ...(bordures ? { attrs: { bordures } } : {}), content: lignes };
  }

  private blocs(éléments: Element[], enCellule = false): Noeud[] {
    const sortie: Noeud[] = [];
    const ajouter = (noeuds: Noeud[]) => {
      for (const n of noeuds) {
        const avant = sortie[sortie.length - 1];
        if (n.type === 'blockquote' && avant?.type === 'blockquote') avant.content!.push(...n.content!);
        else sortie.push(n);
      }
    };
    for (const e of éléments) {
      switch (e.localName) {
        case 'p': case 'h': ajouter(this.paragraphe(e, false, enCellule)); break;
        case 'list': ajouter(this.liste(e, 0, null)); break;
        case 'table': { const t = this.tableau(e); if (t) ajouter([t]); break; }
        case 'section': {
          const colonnes = premier(this.styles.get(`section|${attr(e, 'style-name')}`)?.élément, 'section-properties', 'columns');
          const nombre = attrNombre(colonnes, 'column-count') ?? 1;
          const contenu = this.blocs(enfants(e), enCellule);
          if (nombre > 1 && contenu.length) ajouter([{ type: 'colonnes', attrs: { nombre: Math.min(4, nombre), filet: !!premier(colonnes, 'column-sep') }, content: contenu }]);
          else ajouter(contenu);
          break;
        }
        case 'table-of-content': {
          const source = premier(e, 'table-of-content-source');
          ajouter([{ type: 'sommaire', attrs: { titre: (premier(source, 'index-title-template')?.textContent ?? '').trim(), niveaux: Math.min(6, Math.max(1, attrNombre(source, 'outline-level') ?? 3)) } }]);
          break;
        }
        case 'illustration-index': case 'table-index': {
          const source = premier(e, `${e.localName}-source`);
          const genre = attr(source, 'caption-sequence-name') ?? (e.localName === 'table-index' ? 'Tableau' : 'Figure');
          ajouter([{ type: 'sommaire', attrs: { titre: (premier(source, 'index-title-template')?.textContent ?? '').trim(), genre } }]);
          break;
        }
        case 'alphabetical-index': case 'object-index': case 'user-index': case 'bibliography': ajouter(this.blocs(enfants(premier(e, 'index-body')))); break;
        case 'index-title': case 'numbered-paragraph': ajouter(this.blocs(enfants(e), enCellule)); break;
        case 'frame': case 'custom-shape': { const encadrés: Noeud[] = []; const enLigne = this.cadre(e, encadrés); ajouter([...encadrés, ...(enLigne.length ? [{ type: 'paragraph', content: enLigne }] : [])]); break; }
      }
    }
    return sortie;
  }

  // ---------- Page ----------

  private bande(e: Element | undefined): Bande {
    const b = bandeVide();
    for (const p of descendants(e, 'p')) {
      let t = '';
      const visiter = (x: Element) => {
        for (const n of Array.from(x.childNodes)) {
          if (n.nodeType === 3) t += (n.nodeValue ?? '').replace(/\s+/g, ' ');
          else if (n.nodeType === 1) {
            const c = n as Element;
            const champ = { 'page-number': '{page}', 'page-count': '{pages}', date: '{date}', time: '{heure}', title: '{titre}', 'file-name': '{titre}', tab: '\t', s: ' ' }[c.localName];
            if (champ) t += champ;
            else if (c.localName !== 'frame' && c.localName !== 'annotation') visiter(c);
          }
        }
      };
      visiter(p);
      const alignement = this.mise('paragraph', attr(p, 'style-name')).alignement;
      const morceaux = t.split('\t');
      const mettre = (où: keyof Bande, s: string | undefined) => { const net = (s ?? '').trim(); if (net) b[où] = b[où] ? `${b[où]} ${net}` : net; };
      if (alignement === 'center') mettre('centre', t);
      else if (alignement === 'right') mettre('droite', t);
      else {
        mettre('gauche', morceaux[0]);
        mettre('centre', morceaux[1]);
        mettre('droite', morceaux.slice(2).join(' '));
      }
    }
    if (descendants(e, 'image').length) this.avertissements.add('Les images des en-têtes et pieds de page ne sont pas reprises.');
    return b;
  }

  private page(): MiseEnPage | null {
    const maîtresses = enfants(premier(this.odf.styles, 'master-styles'), 'master-page');
    const premierBloc = enfants(this.corps).find((e) => ['p', 'h', 'list', 'table', 'section'].includes(e.localName));
    const demandée = this.lignée('paragraph', attr(premierBloc, 'style-name')).map((s) => attr(s.élément, 'master-page-name')).filter(Boolean).pop();
    const première = maîtresses.find((m) => attr(m, 'name') === (demandée ?? 'Standard')) ?? maîtresses[0];
    if (!première) return null;
    const suivante = maîtresses.find((m) => attr(m, 'name') === attr(première, 'next-style-name'));
    const principale = suivante && suivante !== première ? suivante : première;
    const miseDe = (m: Element) => descendants(this.odf.styles, 'page-layout').find((p) => attr(p, 'name') === attr(m, 'page-layout-name'));
    const mise = miseDe(principale);
    const p = premier(mise, 'page-layout-properties');
    const page = pageParDéfaut();
    page.largeur = mmPrécis(attr(p, 'page-width')) ?? page.largeur;
    page.hauteur = mmPrécis(attr(p, 'page-height')) ?? page.hauteur;
    const marge = (côté: string) => mmPrécis(attr(p, `margin-${côté}`) ?? attr(p, 'margin')) ?? 20;
    const visible = (e: Element | undefined) => !!e && attr(e, 'display') !== 'false';
    const [haut, bas] = [premier(principale, 'header'), premier(principale, 'footer')];
    const hauteurDe = (style: string) => { const h = premier(mise, style, 'header-footer-properties'); return (mmPrécis(attr(h, 'height') ?? attr(h, 'min-height')) ?? 0) + (mmPrécis(attr(h, style === 'header-style' ? 'margin-bottom' : 'margin-top')) ?? 0); };
    page.marges = { haut: marge('top') + (visible(haut) ? hauteurDe('header-style') : 0), bas: marge('bottom') + (visible(bas) ? hauteurDe('footer-style') : 0), gauche: marge('left'), droite: marge('right') };
    if (visible(haut)) page.entete = this.bande(haut);
    if (visible(bas)) page.pied = this.bande(bas);
    page.premiereDifferente = principale !== première || visible(premier(principale, 'header-first')) || visible(premier(principale, 'footer-first'));
    page.fond = hex(attr(p, 'background-color')) ?? null;
    if (page.fond === '#ffffff') page.fond = null;
    page.bordure = /solid|double|dashed|dotted/.test(attr(p, 'border') ?? '');
    page.premierNumero = attrNombre(p, 'first-page-number') ?? 1;
    this.largeurUtile = ((page.largeur - page.marges.gauche - page.marges.droite) / 25.4) * 96;
    return nettoyerPage(page);
  }

  lire(): { doc: Noeud; warnings: string[] } {
    const page = this.page();
    const contenu = this.blocs(enfants(this.corps));
    // Le paragraphe vide qui suit nos sauts de page en fin de document n'apporte rien.
    const doc = enDocument(contenu[0]?.type === 'pageBreak' ? contenu.slice(1) : contenu);
    const styles: StylesDuDocument = {};
    const inscrire = (id: string, nomDuStyle: string, nom?: string) => {
      if (id === 'normal') return void (styles.normal = this.normal);
      const f = this.mise('paragraph', nomDuStyle);
      const origine = miseEnForme(id, {});
      const complet: MiseEnFormeDeStyle = { ...f };
      for (const clé of Object.keys(origine) as (keyof MiseEnFormeDeStyle)[]) if (complet[clé] === undefined) Object.assign(complet, { [clé]: this.normal[clé] ?? ({ gras: false, italique: false, couleur: '#000000', retrait: 0 } as MiseEnFormeDeStyle)[clé] });
      for (const clé of ['avant', 'apres', 'interligne'] as const) complet[clé] ??= this.normal[clé];
      if (nom) complet.nom = nom;
      for (const clé of Object.keys(complet) as (keyof MiseEnFormeDeStyle)[]) if (complet[clé] === undefined || (clé === 'retrait' && !complet[clé]) || (clé === 'premiere' && !complet[clé])) delete complet[clé];
      styles[id] = complet;
    };
    inscrire('normal', 'Standard');
    for (const s of this.styles.values()) {
      const n = s.famille === 'paragraph' ? /^heading ([1-6])$/.exec(s.affiché)?.[1] : undefined;
      if (n && s.élément.parentElement?.localName === 'styles') inscrire(`titre${n}`, s.nom);
    }
    for (const [nom, { id, nom: affiché }] of this.retenus) inscrire(id, nom, Object.values(ÉQUIVALENTS).includes(id) ? undefined : affiché);
    doc.attrs = { ...(page ? { page } : {}), styles, ...(Object.keys(this.commentaires).length ? { commentaires: this.commentaires } : {}), ...(attr(premier(this.corps, 'tracked-changes'), 'track-changes') === 'true' ? { suivi: true } : {}) };
    return { doc, warnings: [...this.avertissements, ...imagesIgnorées(this.images)] };
  }
}
