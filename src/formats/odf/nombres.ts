import { sectionsDe, type JetonDeFormat, type SectionDeFormat } from '../sheet/nombres';
import { attr, attrNombre, enfants, échapper } from '../xml';

// Les formats de nombre d'Excel (« #,##0.00 »), écrits et lus à la façon d'OpenDocument.

const texte = (t: string): string => (t ? `<number:text>${échapper(t)}</number:text>` : '');
const SIGNES = { virgule: ',', point: '.', pourcent: '%', barre: '/' } as Record<string, string>;

function écrireDate(jetons: JetonDeFormat[]): { balise: string; attributs: string; corps: string } {
  let corps = '';
  let durée = false;
  let jour = false;
  for (let i = 0; i < jetons.length; i++) {
    const j = jetons[i];
    if (j.t === 'date') {
      const long = (n: number) => (j.v.length >= n ? ' number:style="long"' : '');
      const c = j.v[0];
      if ('ymd'.includes(c)) jour = true;
      if (c === 'y') corps += `<number:year${long(3)}/>`;
      else if (c === 'm') corps += `<number:month${j.v.length >= 3 ? ' number:textual="true"' : ''}${j.v.length === 2 || j.v.length === 4 ? ' number:style="long"' : ''}/>`;
      else if (c === 'd') corps += j.v.length >= 3 ? `<number:day-of-week${long(4)}/>` : `<number:day${long(2)}/>`;
      else if (c === 'h') corps += `<number:hours${long(2)}/>`;
      else if (c === 'n') corps += `<number:minutes${long(2)}/>`;
      else {
        let décimales = 0;
        if (jetons[i + 1]?.t === 'point') while (jetons[i + 2 + décimales]?.t === 'chiffre') décimales++;
        if (décimales) i += 1 + décimales;
        corps += `<number:seconds${long(2)}${décimales ? ` number:decimal-places="${décimales}"` : ''}/>`;
      }
    } else if (j.t === 'duree') {
      durée = true;
      corps += `<number:${{ h: 'hours', m: 'minutes', s: 'seconds' }[j.v[0]]}${j.v.length > 1 ? ' number:style="long"' : ''}/>`;
    } else if (j.t === 'ampm') corps += '<number:am-pm/>';
    else if (j.t === 'mot') corps += texte(j.v);
    else if (SIGNES[j.t]) corps += texte(SIGNES[j.t]);
  }
  return { balise: jour ? 'date-style' : 'time-style', attributs: durée ? ' number:truncate-on-overflow="false"' : '', corps };
}

function écrireNombre(jetons: JetonDeFormat[]): { balise: string; attributs: string; corps: string } {
  const estNombre = (j: JetonDeFormat) => j.t === 'chiffre' || j.t === 'virgule' || j.t === 'point' || j.t === 'exposant';
  const premierRang = jetons.findIndex(estNombre);
  let dernier = jetons.length - 1;
  while (dernier >= 0 && !estNombre(jetons[dernier])) dernier--;
  const entoure = (l: JetonDeFormat[]) => l.map((j) => (j.t === 'mot' ? texte(j.v) : SIGNES[j.t] ? texte(SIGNES[j.t]) : j.t === 'standard' ? '<number:number number:min-integer-digits="1"/>' : j.t === 'texte' ? '<number:text-content/>' : '')).join('');
  const pourcent = jetons.some((j) => j.t === 'pourcent');
  if (premierRang < 0) return { balise: jetons.some((j) => j.t === 'texte') ? 'text-style' : pourcent ? 'percentage-style' : 'number-style', attributs: '', corps: entoure(jetons) };
  const dedans = jetons.slice(premierRang, dernier + 1);
  const barre = dedans.findIndex((j) => j.t === 'barre');
  let corps: string;
  if (barre > 0) {
    // « # ?/? » : la partie entière est séparée de la fraction par une espace.
    const avant = dedans.slice(0, barre);
    const coupe = avant.map((j) => j.t).lastIndexOf('mot');
    const chiffres = (l: JetonDeFormat[]) => l.filter((j) => j.t === 'chiffre').length;
    const après = dedans.slice(barre + 1);
    const fixe = après.map((j) => (j.t === 'mot' ? j.v : j.t === 'chiffre' ? '?' : '')).join('');
    corps = `<number:fraction ${coupe >= 0 ? `number:min-integer-digits="${avant.slice(0, coupe).filter((j) => j.t === 'chiffre' && j.v === '0').length}" ` : ''}number:min-numerator-digits="${chiffres(avant.slice(coupe + 1)) || 1}" ${/^\d+$/.test(fixe) ? `number:denominator-value="${fixe}"` : `number:min-denominator-digits="${chiffres(après) || 1}"`}/>`;
  } else {
    const exposant = dedans.findIndex((j) => j.t === 'exposant');
    const mantisse = exposant >= 0 ? dedans.slice(0, exposant) : dedans;
    const point = mantisse.findIndex((j) => j.t === 'point');
    const entiers = point >= 0 ? mantisse.slice(0, point) : mantisse;
    const décimales = point >= 0 ? mantisse.slice(point + 1).filter((j) => j.t === 'chiffre') : [];
    let milliers = 0;
    for (let i = mantisse.length - 1; i >= 0 && mantisse[i].t === 'virgule'; i--) milliers++;
    const groupe = entiers.some((j, i) => j.t === 'virgule' && entiers.slice(i + 1).some((k) => k.t === 'chiffre'));
    // Un texte au milieu des chiffres (« 00 00 00 ») se place en comptant les chiffres qui le suivent.
    const incrustés = entiers.flatMap((j, i) => (j.t === 'mot' ? [`<number:embedded-text number:position="${entiers.slice(i + 1).filter((k) => k.t === 'chiffre').length}">${échapper(j.v)}</number:embedded-text>`] : [])).join('');
    const zéros = (l: JetonDeFormat[]) => l.filter((j) => j.t === 'chiffre' && j.v === '0').length;
    const attributs = `number:decimal-places="${décimales.length}"${zéros(décimales) === décimales.length ? '' : ` number:min-decimal-places="${zéros(décimales)}"`} number:min-integer-digits="${zéros(entiers)}"${groupe ? ' number:grouping="true"' : ''}${milliers ? ` number:display-factor="${1000 ** milliers}"` : ''}`;
    corps = exposant >= 0 ? `<number:scientific-number ${attributs} number:min-exponent-digits="${dedans.length - exposant - 1 || 1}"/>` : `<number:number ${attributs}${incrustés ? `>${incrustés}</number:number>` : '/>'}`;
  }
  return { balise: pourcent ? 'percentage-style' : 'number-style', attributs: '', corps: entoure(jetons.slice(0, premierRang)) + corps + entoure(jetons.slice(dernier + 1)) };
}

/** Les styles OpenDocument d'un code de format ; le principal porte `nom`, les autres sections « nomP0 », « nomP1 »… */
export function écrireFormatOdf(code: string, nom: string): string {
  const sections: SectionDeFormat[] = sectionsDe(code);
  const écrire = (s: SectionDeFormat, n: string, suite: string, volatil: boolean) => {
    const { balise, attributs, corps } = s.date ? écrireDate(s.jetons) : écrireNombre(s.jetons);
    return `<number:${balise} style:name="${n}"${volatil ? ' style:volatile="true"' : ''}${attributs}>${s.couleur ? `<style:text-properties fo:color="${s.couleur}"/>` : ''}${corps}${suite}</number:${balise}>`;
  };
  const dernière = sections.length - 1;
  const parDéfaut = sections.length === 2 ? ['>=0'] : ['>0', '<0', '=0'];
  const conditions = sections.slice(0, -1).map((s, i) => (s.condition ? `${s.condition.op === '<>' ? '!=' : s.condition.op}${s.condition.v}` : parDéfaut[i] ?? '=0'));
  const cartes = conditions.map((c, i) => `<style:map style:condition="value()${échapper(c)}" style:apply-style-name="${nom}P${i}"/>`).join('');
  return sections.slice(0, -1).map((s, i) => écrire(s, `${nom}P${i}`, '', true)).join('') + écrire(sections[dernière], nom, cartes, false);
}

const COULEURS: Record<string, string> = { '#ff0000': 'Red', '#0000ff': 'Blue', '#00ff00': 'Green', '#008000': 'Green', '#ffff00': 'Yellow', '#ff00ff': 'Magenta', '#00ffff': 'Cyan', '#000000': 'Black', '#ffffff': 'White' };

/** Un élément « number:…-style » relu en code Excel. `chercher` donne les styles cités par les conditions. */
export function lireFormatOdf(e: Element, chercher: (nom: string) => Element | undefined): string {
  const estDate = e.localName === 'date-style' || e.localName === 'time-style';
  // La date courte « du système » : chez nous, elle s'écrit à la française.
  if (e.localName === 'date-style' && attr(e, 'format-source') === 'language' && attr(e, 'automatic-order') === 'true' && enfants(e).every((x) => attr(x, 'textual') !== 'true' && x.localName !== 'day-of-week' && x.localName !== 'hours')) return 'dd/mm/yyyy';
  const long = (x: Element) => attr(x, 'style') === 'long';
  const durée = attr(e, 'truncate-on-overflow') === 'false';
  const mot = (t: string) => t.replace(estDate ? /[^-/:., ]+/g : /[^-+() :%]+/g, (m) => (m === '\u00a0' ? ' ' : `"${m.replace(/"/g, '')}"`)).replace(/\u00a0/g, ' ');
  let sortie = '';
  let premierTemps = true;
  for (const x of enfants(e)) {
    const n = x.localName;
    if (n === 'text' || n === 'currency-symbol') sortie += e.localName === 'percentage-style' ? mot(x.textContent ?? '') : mot(x.textContent ?? '').replace(/%/g, '"%"');
    else if (n === 'text-properties') { const c = COULEURS[(attr(x, 'color') ?? '').toLowerCase()]; if (c && c !== 'Black') sortie = `[${c}]${sortie}`; }
    else if (n === 'year') sortie += long(x) ? 'yyyy' : 'yy';
    else if (n === 'month') sortie += attr(x, 'textual') === 'true' ? (long(x) ? 'mmmm' : 'mmm') : long(x) ? 'mm' : 'm';
    else if (n === 'day') sortie += long(x) ? 'dd' : 'd';
    else if (n === 'day-of-week') sortie += long(x) ? 'dddd' : 'ddd';
    else if (n === 'hours' || n === 'minutes' || n === 'seconds') {
      const c = long(x) ? n[0].repeat(2) : n[0];
      const d = attrNombre(x, 'decimal-places') ?? 0;
      sortie += (durée && premierTemps ? `[${c}]` : c) + (d ? `.${'0'.repeat(d)}` : '');
      premierTemps = false;
    } else if (n === 'am-pm') sortie += 'AM/PM';
    else if (n === 'text-content') sortie += '@';
    else if (n === 'fraction') {
      const entier = attrNombre(x, 'min-integer-digits');
      sortie += `${entier === undefined ? '' : `${entier ? '0'.repeat(entier) : '#'} `}${'?'.repeat(attrNombre(x, 'min-numerator-digits') ?? 1)}/${attr(x, 'denominator-value') ?? '?'.repeat(attrNombre(x, 'min-denominator-digits') ?? 1)}`;
    } else if (n === 'number' || n === 'scientific-number') {
      const d = attrNombre(x, 'decimal-places');
      const entiers = Math.min(20, attrNombre(x, 'min-integer-digits') ?? 0);
      const incrustés = enfants(x, 'embedded-text');
      if (n === 'number' && d === undefined && entiers <= 1 && attr(x, 'grouping') !== 'true' && !incrustés.length) { sortie += 'General'; continue; }
      const mini = Math.min(d ?? 0, attrNombre(x, 'min-decimal-places') ?? d ?? 0);
      let gauche = attr(x, 'grouping') === 'true' ? '#,##0'.slice(0, entiers ? 5 : 4) + (entiers ? '' : '#') : '0'.repeat(entiers) || '#';
      if (attr(x, 'grouping') === 'true' && entiers > 1) { const c = '0'.repeat(entiers).padStart(4, '#'); gauche = c.replace(/(.)(?=(.{3})+$)/g, '$1,'); }
      for (const t of incrustés) { const p = attrNombre(t, 'position') ?? 0; const brut = gauche.replace(/"[^"]*"/g, (m) => '\u0001'.repeat(m.length)); let i = brut.length; for (let k = p; k > 0 && i > 0; i--) if (/[0#]/.test(brut[i - 1])) k--; gauche = gauche.slice(0, i) + mot(t.textContent ?? '') + gauche.slice(i); }
      const facteur = attrNombre(x, 'display-factor') ?? 1;
      sortie += gauche + (d ? `.${'0'.repeat(mini)}${'#'.repeat(d - mini)}` : '') + (n === 'scientific-number' ? `E+${'0'.repeat(attrNombre(x, 'min-exponent-digits') ?? 2)}` : '') + ','.repeat(facteur > 1 ? Math.round(Math.log10(facteur) / 3) : 0);
    }
  }
  const cartes = enfants(e, 'map').flatMap((m) => {
    const cible = chercher(attr(m, 'apply-style-name') ?? '');
    const c = /value\(\)\s*(<=|>=|!=|<|>|=)\s*(-?[\d.]+)/.exec(attr(m, 'condition') ?? '');
    return cible && c ? [{ condition: `${c[1] === '!=' ? '<>' : c[1]}${c[2]}`, code: lireFormatOdf(cible, () => undefined) }] : [];
  });
  if (!cartes.length) return sortie || (estDate ? 'dd/mm/yyyy' : 'General');
  const habituel = cartes.map((c) => c.condition).join(' ');
  const corps = [...cartes.map((c) => c.code), sortie];
  if (['>=0', '>0 <0', '>0 <0 =0'].includes(habituel)) return corps.join(';');
  return [...cartes.map((c) => `[${c.condition}]${c.code}`), sortie].join(';');
}
