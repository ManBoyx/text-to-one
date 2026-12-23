import { sansVide, type Paragraph, type ParaStyle, type Run, type RunStyle } from '../../formats/slides/model';
import { nettoyerLien } from '../../formats/slides/ttp';

/** Du HTML copié ailleurs (page web, Word, courriel) aux paragraphes d'une diapositive : le texte et ses accents, pas ses couleurs. */

const BLOCS = /^(P|DIV|LI|H[1-6]|TR|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|DT|DD|FIGCAPTION|UL|OL|TABLE|TBODY|THEAD)$/;
const IGNORÉS = /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK|NOSCRIPT|TEMPLATE|SVG|IFRAME|OBJECT)$/i;

export function htmlEnParagraphes(html: string): Paragraph[] {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const sortie: Paragraph[] = [];
  let courant: Paragraph | null = null;
  const commencer = (style: ParaStyle & { level?: number }): void => { courant = { ...style, runs: [] }; sortie.push(courant); };
  const ajouter = (text: string, s: RunStyle): void => {
    if (!courant) commencer({});
    const p = courant!;
    const dernier: Run | undefined = p.runs[p.runs.length - 1];
    const net = !dernier || /\s$/.test(dernier.text) ? text.replace(/^ /, dernier ? '' : '') : text;
    if (!net) return;
    if (dernier) { const { text: t, ...sd } = dernier; if (JSON.stringify(sd) === JSON.stringify(s)) { dernier.text = t + net; return; } }
    p.runs.push({ text: net, ...s });
  };
  const visiter = (n: Node, s: RunStyle, liste: { level: number; ordre: boolean } | null, pre: boolean): void => {
    if (n.nodeType === 3) {
      const texte = n.textContent ?? '';
      if (pre) texte.split('\n').forEach((l, i) => { if (i) commencer({}); if (l) ajouter(l, s); });
      else { const t = texte.replace(/[\s\u00a0]+/g, ' '); if (t.trim() || (t === ' ' && courant?.runs.length)) ajouter(t, s); }
      return;
    }
    if (n.nodeType !== 1) return;
    const e = n as HTMLElement;
    if (IGNORÉS.test(e.tagName) || e.style?.display === 'none') return;
    if (e.tagName === 'BR') { if (courant) courant.runs.push({ text: '\n', ...s }); return; }
    const css = e.style;
    const gras = /^(B|STRONG|H[1-6]|TH)$/.test(e.tagName) ? true : css?.fontWeight ? css.fontWeight === 'bold' || Number(css.fontWeight) >= 600 : undefined;
    const suite = sansVide<RunStyle>({
      ...s, bold: gras === undefined ? s.bold : gras || undefined, italic: /^(I|EM|CITE)$/.test(e.tagName) || css?.fontStyle === 'italic' || s.italic || undefined, underline: e.tagName === 'U' || /underline/.test(css?.textDecoration ?? '') || s.underline || undefined, strike: /^(S|DEL|STRIKE)$/.test(e.tagName) || /line-through/.test(css?.textDecoration ?? '') || s.strike || undefined,
      script: e.tagName === 'SUP' ? 'super' : e.tagName === 'SUB' ? 'sub' : s.script, link: e.tagName === 'A' ? (nettoyerLien(e.getAttribute('href')) ?? s.link) : s.link,
    });
    if (e.tagName === 'UL' || e.tagName === 'OL') { const l = { level: liste ? liste.level + 1 : 0, ordre: e.tagName === 'OL' }; for (const c of e.childNodes) visiter(c, suite, l, pre); courant = null; return; }
    if (BLOCS.test(e.tagName)) {
      if (e.tagName === 'LI') { const niveau = liste?.level ?? 0; commencer(sansVide({ bullet: liste?.ordre ? { num: 'arabicPeriod' as const } : { char: '•' }, margin: 24 * (niveau + 1), indent: -24, level: niveau || undefined })); }
      else if (!courant || (courant as Paragraph).runs.length) { if (!(liste && courant && !(courant as Paragraph).runs.length)) courant = null; }
      if (e.tagName === 'TR') commencer({});
      for (const c of e.childNodes) visiter(c, suite, liste, pre || e.tagName === 'PRE');
      if (e.tagName !== 'LI') courant = null;
      return;
    }
    if (/^(TD|TH)$/.test(e.tagName) && courant && (courant as Paragraph).runs.length) ajouter('\t', s);
    for (const c of e.childNodes) visiter(c, suite, liste, pre);
  };
  visiter(page.body, {}, null, false);
  for (const p of sortie) {
    const [premier, dernier] = [p.runs[0], p.runs[p.runs.length - 1]];
    if (premier) premier.text = premier.text.replace(/^ +/, '');
    if (dernier) dernier.text = dernier.text.replace(/[ \n]+$/, '');
    p.runs = p.runs.filter((r) => r.text);
  }
  return sortie.filter((p) => p.runs.length);
}
/** Le tableau d'une page web ou d'un tableur ; null s'il n'y en a pas. */
export function htmlEnTableau(html: string): string[][] | null {
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  if (!table) return null;
  const rangs = [...table.rows].slice(0, 60).map((r) => [...r.cells].slice(0, 20).flatMap((c) => [(c.textContent ?? '').replace(/\s+/g, ' ').trim(), ...Array.from({ length: Math.min(19, c.colSpan - 1) }, () => '')]));
  const largeur = Math.max(0, ...rangs.map((r) => r.length));
  return rangs.length && largeur > 1 ? rangs.map((r) => [...r, ...Array.from({ length: largeur - r.length }, () => '')]) : null;
}
