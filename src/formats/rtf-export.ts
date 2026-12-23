import type { JSONContent } from '@tiptap/core';
import { genreDeAdresse } from '../shared/media';
import { estVide, nettoyerPage, type Bande, type MiseEnPage } from '../shared/mise-en-page';
import { listeDesStyles, miseEnForme, nettoyerStyles, type MiseEnFormeDeStyle, type StylesDuDocument } from '../shared/styles-texte';
import { LÉGENDE, ancreDuLien, nomDAncre } from '../shared/renvois';
import { entréesDuSommaire } from '../shared/toc';
import { couleurEnHex, demiPoints } from './docx-export';
import { dataUrlToBytes, readImageSize } from './images';

type Noeud = JSONContent;
const enfants = (n: Noeud): Noeud[] => n.content ?? [];
const twips = (mm: number): number => Math.round((mm * 1440) / 25.4);

/** Écrit un texte en RTF : tout ce qui n'est pas ASCII passe en « \uN », que tous les logiciels lisent. */
function texte(t: string): string {
  let s = '';
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 9) s += '\\tab ';
    else if (c === 10) s += '\\line ';
    else if (c === 92 || c === 123 || c === 125) s += `\\${t[i]}`;
    else if (c === 160) s += '\\~';
    else if (c < 32) continue;
    else if (c < 128) s += t[i];
    else s += `\\u${c > 32767 ? c - 65536 : c}?`;
  }
  return s;
}

const FORMATS = [{ rtf: 0, clé: '1' }, { rtf: 4, clé: 'a' }, { rtf: 2, clé: 'i' }, { rtf: 3, clé: 'A' }, { rtf: 1, clé: 'I' }];
const PUCES: Record<string, string> = { cercle: '◦', carre: '▪', tiret: '–', coche: '✓', fleche: '→' };
const CÔTÉS = ['t', 'l', 'b', 'r'];

class Écriture {
  readonly page: MiseEnPage;
  readonly styles: StylesDuDocument;
  private readonly polices: string[] = [];
  private readonly couleurs: string[] = [];
  private readonly auteurs: string[] = [''];
  private readonly listes: { niveaux: string; id: number }[] = [];
  private readonly numérosDeStyle = new Map<string, number>();

  constructor(private readonly doc: Noeud, private readonly titre: string) {
    this.page = nettoyerPage(doc.attrs?.page);
    this.styles = nettoyerStyles(doc.attrs?.styles);
    this.police(miseEnForme('normal', this.styles).police ?? 'Arial');
    listeDesStyles(this.styles).forEach(({ id }, i) => this.numérosDeStyle.set(id, i));
  }

  private police(nom: unknown): number {
    const net = String(nom).split(',')[0].replace(/["']/g, '').trim() || 'Arial';
    const i = this.polices.indexOf(net);
    return i >= 0 ? i : this.polices.push(net) - 1;
  }
  private couleur(css: unknown): number {
    const h = couleurEnHex(css);
    if (!h) return 0;
    const i = this.couleurs.indexOf(h);
    return (i >= 0 ? i : this.couleurs.push(h) - 1) + 1;
  }
  private get largeurUtile(): number {
    return twips(this.page.largeur - this.page.marges.gauche - this.page.marges.droite);
  }

  private caractères(f: MiseEnFormeDeStyle): string {
    return [f.police ? `\\f${this.police(f.police)}` : '', f.taille ? `\\fs${Math.round(f.taille * 2)}` : '', f.gras ? '\\b' : '', f.italique ? '\\i' : '', f.souligne ? '\\ul' : '', f.majuscules ? '\\caps' : '', f.couleur ? `\\cf${this.couleur(f.couleur)}` : ''].join('');
  }
  private espaces(f: MiseEnFormeDeStyle & { retraitDroit?: number }): string {
    const alignement = { center: '\\qc', right: '\\qr', justify: '\\qj', left: '\\ql' }[f.alignement ?? 'left'];
    return `${alignement}\\li${twips(f.retrait ?? 0)}${f.retraitDroit ? `\\ri${twips(f.retraitDroit)}` : ''}\\fi${twips(f.premiere ?? 0)}\\sb${Math.round((f.avant ?? 0) * 20)}\\sa${Math.round((f.apres ?? 0) * 20)}\\sl${Math.round((f.interligne ?? 1) * 240)}\\slmult1`;
  }

  private marques(marques: Noeud['marks'] = []): string {
    let s = '';
    for (const m of marques) {
      const a = m.attrs ?? {};
      switch (m.type) {
        case 'bold': s += '\\b'; break;
        case 'italic': s += '\\i'; break;
        case 'underline': s += { double: '\\uldb', dotted: '\\uld', dashed: '\\uldash', wavy: '\\ulwave' }[String(a.forme)] ?? '\\ul'; break;
        case 'strike': s += '\\strike'; break;
        case 'superscript': s += '\\super'; break;
        case 'subscript': s += '\\sub'; break;
        case 'code': s += `\\f${this.police('Courier New')}`; break;
        case 'highlight': { const c = this.couleur(a.color ?? '#ffff00'); s += `\\highlight${c}\\chcbpat${c}`; break; }
        case 'textStyle': {
          if (a.color) s += `\\cf${this.couleur(a.color)}`;
          if (a.fontFamily) s += `\\f${this.police(a.fontFamily)}`;
          const taille = demiPoints(a.fontSize);
          if (taille) s += `\\fs${taille}`;
          if (a.casse === 'majuscules') s += '\\caps';
          if (a.casse === 'petites-capitales') s += '\\scaps';
          if (typeof a.espacement === 'number') s += `\\expndtw${Math.round(a.espacement * 20)}`;
          break;
        }
        case 'insertion': case 'suppression': {
          const auteur = String(a.auteur || 'Auteur');
          let i = this.auteurs.indexOf(auteur);
          if (i < 0) i = this.auteurs.push(auteur) - 1;
          s += m.type === 'insertion' ? `\\revised\\revauth${i}` : `\\deleted\\revauthdel${i}`;
          break;
        }
      }
    }
    return s;
  }

  private image(n: Noeud): string {
    const décodée = dataUrlToBytes(String(n.attrs?.src ?? ''));
    const type = décodée ? { 'image/png': 'pngblip', 'image/jpeg': 'jpegblip' }[décodée.mime] : undefined;
    if (!décodée || !type) return texte('[image non prise en charge]');
    const naturelle = readImageSize(décodée.bytes) ?? { width: 300, height: 200 };
    let l = (Number(n.attrs?.width) || naturelle.width) * 15;
    let h = Number(n.attrs?.height) * 15 || (l * naturelle.height) / naturelle.width;
    if (l > this.largeurUtile) {
      h = (h * this.largeurUtile) / l;
      l = this.largeurUtile;
    }
    let hexa = '';
    for (let i = 0; i < décodée.bytes.length; i++) hexa += décodée.bytes[i].toString(16).padStart(2, '0') + (i % 64 === 63 ? '\n' : '');
    return `{\\pict\\${type}\\picw${naturelle.width}\\pich${naturelle.height}\\picwgoal${Math.round(l)}\\pichgoal${Math.round(h)} ${hexa}}`;
  }

  private enLigne(n: Noeud): string {
    const repère = nomDAncre(n.attrs?.ancre);
    return (repère ? `{\\*\\bkmkstart ${texte(repère)}}{\\*\\bkmkend ${texte(repère)}}` : '') + enfants(n).map((c) => {
      if (c.type === 'text') {
        const href = c.marks?.find((m) => m.type === 'link')?.attrs?.href;
        const forme = this.marques(c.marks);
        const l = n.attrs?.style === 'legende' && c === n.content?.[0] && !c.marks?.length ? LÉGENDE.exec(c.text ?? '') : null;
        if (l) return `{${texte(l[1])} }{\\field{\\*\\fldinst SEQ ${texte(l[1].replace(/ /g, '_'))} \\\\* ARABIC}{\\fldrslt ${l[3]}}}{${texte(c.text!.slice(l[0].length))}}`;
        const corps = `{${forme}${forme ? ' ' : ''}${texte(c.text ?? '')}}`;
        return typeof href === 'string' ? `{\\field{\\*\\fldinst HYPERLINK ${ancreDuLien(href) ? `\\\\l "${texte(href.slice(1))}"` : `"${texte(href)}"`}}{\\fldrslt{\\ul\\cf${this.couleur('#0563c1')} ${corps}}}}` : corps;
      }
      if (c.type === 'hardBreak') return '\\line ';
      if (c.type === 'image') return this.image(c);
      if (c.type === 'mathInline') return texte(String(c.attrs?.latex ?? ''));
      if (c.type === 'note') return `{\\super\\chftn}{\\footnote\\pard\\plain\\f0\\fs20{\\super\\chftn} ${texte(String(c.attrs?.texte ?? ''))}}`;
      return '';
    }).join('');
  }

  private entête(n: Noeud, plus = '', serré = false): string {
    const a = n.attrs ?? {};
    const id = n.type === 'heading' ? `titre${Math.min(6, Math.max(1, Number(a.level ?? 1)))}` : this.numérosDeStyle.has(String(a.style)) ? String(a.style) : 'normal';
    const normal = miseEnForme('normal', this.styles);
    const { retrait: _r, premiere: _p, ...hérité } = normal;
    const f = { ...hérité, ...(id === 'normal' ? normal : miseEnForme(id, this.styles)), ...(serré ? { avant: 0, apres: 0 } : {}) } as MiseEnFormeDeStyle & { retraitDroit?: number };
    for (const clé of ['retrait', 'retraitDroit', 'premiere', 'avant', 'apres'] as const) if (typeof a[clé] === 'number') f[clé] = a[clé];
    if (a.textAlign) f.alignement = a.textAlign;
    if (a.lineHeight) f.interligne = Number(a.lineHeight) || f.interligne;
    const fond = a.fond ? `\\cbpat${this.couleur(a.fond)}` : '';
    const trait = '\\brdrs\\brdrw10\\brsp60 ';
    const bordure = a.bordure === 'cadre' ? CÔTÉS.map((c) => `\\brdr${c}${trait}`).join('') : a.bordure === 'bas' ? `\\brdrb${trait}` : a.bordure === 'haut' ? `\\brdrt${trait}` : a.bordure === 'gauche' ? `\\brdrl${trait}` : '';
    const niveau = n.type === 'heading' ? `\\outlinelevel${Number(id.slice(5)) - 1}\\keepn` : '';
    return `\\pard\\plain\\s${this.numérosDeStyle.get(id) ?? 0}${this.espaces(f)}${niveau}${fond}${bordure}${plus}${this.caractères(f)} `;
  }

  private liste(n: Noeud, niveau: number, tableau: string): string {
    // Une définition par liste : chacune repart de son propre numéro.
    const type = n.type === 'orderedList' ? String(n.attrs?.type ?? ['1', 'a', 'i'][niveau % 3]) : '';
    const signe = PUCES[String(n.attrs?.puce)] ?? ['•', '◦', '▪'][niveau % 3];
    const début = Number(n.attrs?.start ?? 1);
    const tâches = n.type === 'taskList';
    const ls = this.listes.length + 1;
    if (!tâches) {
      const niveaux = Array.from({ length: 9 }, (_, i) => {
        const place = `\\fi-360\\li${720 * (i + 1)}`;
        if (n.type === 'orderedList') {
          const format = FORMATS.find((f) => f.clé === type)?.rtf ?? 0;
          return `{\\listlevel\\levelnfc${format}\\levelnfcn${format}\\leveljc0\\levelstartat${i === niveau ? début : 1}\\levelfollow0{\\leveltext\\'02\\'0${i}.;}{\\levelnumbers\\'01;}${place}}`;
        }
        return `{\\listlevel\\levelnfc23\\levelnfcn23\\leveljc0\\levelstartat1\\levelfollow0{\\leveltext\\'01${texte(signe)};}{\\levelnumbers;}${place}}`;
      }).join('');
      this.listes.push({ niveaux, id: 1000 + ls });
    }
    let compte = début - 1;
    return enfants(n).map((item) => {
      compte++;
      return enfants(item).map((b, j) => {
        if (['bulletList', 'orderedList', 'taskList'].includes(b.type ?? '')) return this.liste(b, niveau + 1, tableau);
        if (b.type !== 'paragraph' && b.type !== 'heading') return this.blocs([b], tableau);
        const place = `\\fi${j === 0 ? -360 : 0}\\li${720 * (niveau + 1)}`;
        if (tâches) return `${this.entête(b, tableau + place)}${j === 0 ? texte(item.attrs?.checked ? '☑ ' : '☐ ') : ''}${this.enLigne(b)}\\par\n`;
        const repère = j === 0 ? `{\\listtext\\pard\\plain ${n.type === 'orderedList' ? `${compte}.` : texte(signe)}\\tab}` : '';
        return `${this.entête(b, `${tableau}${j === 0 ? `\\ls${ls}\\ilvl${niveau}` : ''}${place}`)}${repère}${this.enLigne(b)}\\par\n`;
      }).join('');
    }).join('');
  }

  private tableau(n: Noeud, bordures: string | null, options: { largeur?: number; fond?: unknown; alignement?: string } = {}): string {
    const lignes = enfants(n);
    const largeurs = enfants(lignes[0] ?? {}).flatMap((c) => { const k = Number(c.attrs?.colspan) || 1; const w = Array.isArray(c.attrs?.colwidth) ? (c.attrs.colwidth as number[]) : []; return Array.from({ length: k }, (_, i) => (Number(w[i]) || 0) * 15); });
    const total = options.largeur ?? this.largeurUtile;
    const libre = Math.max(300, (total - largeurs.reduce((s, l) => s + l, 0)) / Math.max(1, largeurs.filter((l) => !l).length));
    const droites: number[] = [];
    largeurs.reduce((s, l) => { const d = s + (l || libre); droites.push(Math.round(d)); return d; }, 0);
    const suites: { reste: number; k: number }[] = [];
    return lignes.map((ligne, i) => {
      let définition = `\\trowd\\trgaph70\\trleft0${options.alignement ?? ''}${lignes.length > 1 && i === 0 && enfants(ligne).every((c) => c.type === 'tableHeader') ? '\\trhdr' : ''}`;
      let contenu = '';
      const queue = [...enfants(ligne)];
      for (let c = 0; c < droites.length; ) {
        const suite = suites[c];
        const enSuite = suite?.reste > 0;
        const cellule = enSuite ? undefined : queue.shift();
        const k = enSuite ? suite.k : Math.max(1, Number(cellule?.attrs?.colspan) || 1);
        const r = Number(cellule?.attrs?.rowspan) || 1;
        const [premièreColonne, dernièreColonne] = [c === 0, c + k >= droites.length];
        const visible = (côté: string) => bordures === null || (bordures === 'lignes' && (côté === 't' || côté === 'b')) || (bordures === 'exterieures' && ((côté === 't' && i === 0) || (côté === 'b' && i + r >= lignes.length) || (côté === 'l' && premièreColonne) || (côté === 'r' && dernièreColonne)));
        const traits = CÔTÉS.filter(visible).map((côté) => `\\clbrdr${côté}\\brdrs\\brdrw10\\brdrcf${this.couleur('#999999')}`).join('');
        const fond = options.fond ?? cellule?.attrs?.fond ?? (cellule?.type === 'tableHeader' ? '#f2f2f2' : null);
        définition += `${enSuite ? '\\clvmrg' : r > 1 ? '\\clvmgf' : ''}${cellule?.attrs?.vertical === 'middle' ? '\\clvertalc' : cellule?.attrs?.vertical === 'bottom' ? '\\clvertalb' : ''}${traits}${fond ? `\\clcbpat${this.couleur(fond)}` : ''}\\cellx${droites[Math.min(droites.length, c + k) - 1]}`;
        contenu += enSuite ? '\\pard\\intbl\\cell\n' : `${this.blocs(enfants(cellule ?? {}), '\\intbl').replace(/\\par\n$/, '') || '\\pard\\intbl '}\\cell\n`;
        suites[c] = enSuite ? { reste: suite.reste - 1, k } : { reste: r - 1, k };
        c += k;
      }
      return `${définition}\n${contenu}\\row\n`;
    }).join('') + '\\pard\n';
  }

  blocs(noeuds: Noeud[], tableau = ''): string {
    const serré = tableau !== '';
    const enTableau = (n: Noeud | undefined) => !serré && (n?.type === 'table' || n?.type === 'zoneTexte');
    return noeuds.map((n, rang): string => {
      // Deux tableaux qui se suivent n'en feraient qu'un : un paragraphe d'un vingtième de point les sépare.
      if (enTableau(n) && enTableau(noeuds[rang - 1])) return `\\pard\\plain\\sl-20\\slmult0\\fs2\\par\n${this.bloc(n, tableau, serré)}`;
      return this.bloc(n, tableau, serré);
    }).join('');
  }

  private bloc(n: Noeud, tableau: string, serré: boolean): string {
      switch (n.type) {
        case 'paragraph': case 'heading': return `${this.entête(n, tableau, serré)}${this.enLigne(n)}\\par\n`;
        case 'bulletList': case 'orderedList': case 'taskList': return this.liste(n, 0, tableau);
        case 'blockquote': return enfants(n).map((c) => (c.type === 'paragraph' ? this.blocs([{ ...c, attrs: { ...c.attrs, style: 'citation' } }], tableau) : this.blocs([c], tableau))).join('');
        case 'codeBlock': return `${this.entête({ type: 'paragraph', attrs: { style: 'code' } }, tableau, serré)}${texte(enfants(n).map((c) => c.text ?? '').join(''))}\\par\n`;
        case 'horizontalRule': return `${this.entête({ type: 'paragraph', attrs: { bordure: 'bas' } }, tableau)}\\par\n`;
        case 'pageBreak': return '\\pard\\page\n';
        case 'table': return serré ? enfants(n).map((l) => `${this.entête({ type: 'paragraph' }, tableau, true)}${enfants(l).map((c) => enfants(c).map((b) => this.enLigne(b)).join(' ')).join('\\tab ')}\\par\n`).join('') : this.tableau(n, (n.attrs?.bordures as string | null) ?? null);
        case 'zoneTexte': {
          if (serré) return this.blocs(enfants(n), tableau);
          const largeur = Math.round(this.largeurUtile * ((Number(n.attrs?.largeur) || 100) / 100));
          const alignement = { droite: '\\trqr', centre: '\\trqc' }[String(n.attrs?.habillage)] ?? '';
          return this.tableau({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: enfants(n) }] }] }, n.attrs?.bordure ? null : 'aucune', { largeur, fond: n.attrs?.fond, alignement });
        }
        case 'colonnes': return serré ? this.blocs(enfants(n), tableau) : `\\sect\\sectd\\sbknone\\cols${Number(n.attrs?.nombre) || 2}\\colsx${twips(8)}${n.attrs?.filet ? '\\linebetcol' : ''}\n${this.blocs(enfants(n))}\\sect\\sectd\\sbknone\n`;
        case 'sommaire': {
          const titre = String(n.attrs?.titre ?? '');
          const lignes = entréesDuSommaire(this.doc, n).map((e) => `\\pard\\plain\\tqr\\tldot\\tx${this.largeurUtile}\\li${(e.niveau - 1) * 284}\\sa40\\f0\\fs${Math.round((miseEnForme('normal', this.styles).taille ?? 12) * 2)} ${texte(e.titre)}\\tab ${e.page ?? ''}`);
          return `${titre ? `${this.entête({ type: 'paragraph' })}{\\b\\fs28 ${texte(titre)}}\\par\n` : ''}{\\field{\\*\\fldinst TOC ${n.attrs?.genre ? `\\\\c "${texte(String(n.attrs.genre).replace(/ /g, '_'))}"` : `\\\\o "1-${Number(n.attrs?.niveaux) || 3}"`} \\\\h}{\\fldrslt ${lignes.join('\\par\n')}}}\\par\n`;
        }
        case 'mathBlock': return `${this.entête({ type: 'paragraph', attrs: { textAlign: 'center' } }, tableau)}${texte(String(n.attrs?.latex ?? ''))}\\par\n`;
        case 'media': return `${this.entête({ type: 'paragraph' }, tableau)}{\\i ${texte(`[${genreDeAdresse(String(n.attrs?.src ?? '')) === 'video' ? 'vidéo' : 'audio'} : ${String(n.attrs?.title ?? '') || 'sans titre'}]`)}}\\par\n`;
        default: return '';
      }
  }

  private bande(b: Bande): string {
    const champ = (t: string) => t.split(/(\{(?:page|pages|titre|date|heure)\})/).filter(Boolean).map((m) => ({ '{page}': '{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}', '{pages}': '{\\field{\\*\\fldinst NUMPAGES}{\\fldrslt 1}}', '{date}': `{\\field{\\*\\fldinst DATE \\\\@ "dd/MM/yyyy"}{\\fldrslt ${new Date().toLocaleDateString('fr-FR')}}}`, '{heure}': '{\\field{\\*\\fldinst TIME \\\\@ "HH:mm"}{\\fldrslt }}', '{titre}': `{\\field{\\*\\fldinst TITLE}{\\fldrslt ${texte(this.titre)}}}` })[m] ?? texte(m)).join('');
    return `\\pard\\plain\\tqc\\tx${Math.round(this.largeurUtile / 2)}\\tqr\\tx${this.largeurUtile}\\f0\\fs20 ${champ(b.gauche)}\\tab ${champ(b.centre)}\\tab ${champ(b.droite)}\\par`;
  }

  écrire(): Uint8Array {
    const { page } = this;
    // Le corps d'abord : c'est lui qui remplit les tables de polices, de couleurs et de listes.
    const corps = (this.blocs(enfants(this.doc)) || '\\pard\\par\n').replace(/\\par\n(?=\\sect\\)/g, '\n');
    const bandes = `${page.premiereDifferente ? '\\titlepg' : ''}${estVide(page.entete) ? '' : `{\\header ${this.bande(page.entete)}}\n`}${estVide(page.pied) ? '' : `{\\footer ${this.bande(page.pied)}}\n`}`;
    const nomsWord: Record<string, string> = { normal: 'Normal', sansinterligne: 'No Spacing', titre: 'Title', soustitre: 'Subtitle', citation: 'Quote', legende: 'caption', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`titre${n}`, `heading ${n}`])) };
    const styles = listeDesStyles(this.styles).map(({ id, nom }) => {
      const f = { ...miseEnForme('normal', this.styles), ...(id === 'normal' ? {} : { retrait: undefined, premiere: undefined }), ...miseEnForme(id, this.styles) };
      return `{\\s${this.numérosDeStyle.get(id)}${id === 'normal' ? '' : '\\sbasedon0'}${/^titre\d$/.test(id) ? `\\outlinelevel${Number(id.slice(5)) - 1}` : ''}${this.espaces(f)}${this.caractères(f)} ${texte(nomsWord[id] ?? nom)};}`;
    }).join('\n');
    const marges = page.marges;
    const rtf =
      `{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1\\deflang1036\n{\\fonttbl${this.polices.map((p, i) => `{\\f${i}\\f${/courier|mono/i.test(p) ? 'modern' : /times|georgia|serif|garamond|cambria/i.test(p) ? 'roman' : 'swiss'}\\fcharset0 ${texte(p)};}`).join('')}}\n` +
      `{\\colortbl;${this.couleurs.map((h) => `\\red${parseInt(h.slice(0, 2), 16)}\\green${parseInt(h.slice(2, 4), 16)}\\blue${parseInt(h.slice(4), 16)};`).join('')}}\n{\\stylesheet${styles}}\n` +
      (this.listes.length ? `{\\*\\listtable${this.listes.map((l) => `{\\list\\listtemplateid${l.id}\\listhybrid${l.niveaux}{\\listname ;}\\listid${l.id}}`).join('\n')}}\n{\\*\\listoverridetable${this.listes.map((l, i) => `{\\listoverride\\listid${l.id}\\listoverridecount0\\ls${i + 1}}`).join('')}}\n` : '') +
      (this.auteurs.length > 1 ? `{\\*\\revtbl${this.auteurs.map((a) => `{${texte(a || 'Unknown')};}`).join('')}}\n` : '') +
      `{\\info{\\title ${texte(this.titre)}}}\n{\\*\\generator Text to One;}\\paperw${twips(page.largeur)}\\paperh${twips(page.hauteur)}${page.largeur > page.hauteur ? '\\landscape' : ''}\\margl${twips(marges.gauche)}\\margr${twips(marges.droite)}\\margt${twips(marges.haut)}\\margb${twips(marges.bas)}\\headery${twips(marges.haut * 0.45)}\\footery${twips(marges.bas * 0.45)}\\widowctrl${this.doc.attrs?.suivi === true ? '\\revisions' : ''}${page.premierNumero !== 1 ? `\\pgnstart${page.premierNumero}` : ''}\n` +
      `\\sectd${page.largeur > page.hauteur ? '\\lndscpsxn' : ''}${bandes}${corps}}`;
    const octets = new Uint8Array(rtf.length);
    for (let i = 0; i < rtf.length; i++) octets[i] = rtf.charCodeAt(i) & 0x7f;
    return octets;
  }
}

/** Écrit un fichier RTF, lisible par presque tous les traitements de texte. */
export const exporterRtf = (doc: Noeud, titre: string): Uint8Array => new Écriture(doc, titre).écrire();
