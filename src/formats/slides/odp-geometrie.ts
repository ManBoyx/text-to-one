import { Crayon, nettoyerTracé, type Trait } from '../../shared/formes';
import { attr, enfants } from '../xml';

/** Les tracés d'OpenDocument : chemins SVG complets, et « enhanced-path » avec ses formules. Rien n'est exécuté : tout est lu et calculé ici. */

const DEGRÉ = 180 / Math.PI;
const nombres = (s: string | null | undefined): number[] => (s?.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/** Un arc d'ellipse de l'angle a0 à a1 (degrés vus, sens des aiguilles d'une montre), centré en cx, cy. */
function arcCentré(c: Crayon, cx: number, cy: number, rx: number, ry: number, a0: number, ouverture: number, relier: boolean): void {
  const r = a0 / DEGRÉ;
  const t = Math.atan2(rx * Math.sin(r), ry * Math.cos(r));
  const [x, y] = [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
  if (!relier || !c.d) c.m(x, y);
  else if (Math.hypot(c.point[0] - x, c.point[1] - y) > 0.01) c.l(x, y);
  c.arc(rx, ry, a0, ouverture);
}

/** Un arc à la façon de SVG, d'un point à l'autre. */
function arcSvg(c: Crayon, rx: number, ry: number, rotation: number, grand: boolean, sens: boolean, x: number, y: number): void {
  const [x0, y0] = c.point;
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  if (!rx || !ry || (x0 === x && y0 === y)) return void c.l(x, y);
  const [cos, sin] = [Math.cos(rotation / DEGRÉ), Math.sin(rotation / DEGRÉ)];
  const [dx, dy] = [(x0 - x) / 2, (y0 - y) / 2];
  const [u, v] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  const trop = (u * u) / (rx * rx) + (v * v) / (ry * ry);
  if (trop > 1) [rx, ry] = [rx * Math.sqrt(trop), ry * Math.sqrt(trop)];
  const k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))) * (grand === sens ? -1 : 1);
  const [cu, cv] = [(k * rx * v) / ry, (-k * ry * u) / rx];
  const [cx, cy] = [cos * cu - sin * cv + (x0 + x) / 2, sin * cu + cos * cv + (y0 + y) / 2];
  const a0 = Math.atan2((v - cv) / ry, (u - cu) / rx);
  let ouverture = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - a0;
  if (sens && ouverture < 0) ouverture += 2 * Math.PI;
  if (!sens && ouverture > 0) ouverture -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(ouverture) / (Math.PI / 2) - 1e-6));
  const pas = ouverture / n;
  const q = (4 / 3) * Math.tan(pas / 4);
  const pt = (p: number, r: number): [number, number] => [cx + cos * rx * p - sin * ry * r, cy + sin * rx * p + cos * ry * r];
  for (let i = 0; i < n; i++) {
    const [a, b] = [a0 + i * pas, a0 + (i + 1) * pas];
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    c.c(...pt(ca - q * sa, sa + q * ca), ...pt(cb + q * sb, sb - q * cb), ...pt(cb, sb));
  }
}

/** Ramène un chemin SVG quelconque à M, L, C et Z en coordonnées absolues. */
export function chemin(d: string | null | undefined): string {
  const c = new Crayon();
  let [cx, cy, qx, qy] = [0, 0, 0, 0];
  let avant = '';
  let budget = 60000;
  for (const m of (d ?? '').slice(0, 2_000_000).matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const [lettre, relatif] = [m[1].toUpperCase(), m[1] !== m[1].toUpperCase()];
    // Dans un arc, les deux drapeaux peuvent être collés au nombre suivant.
    const v = lettre === 'A' ? [...m[2].matchAll(/\s*,?\s*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([01])[\s,]*([01])[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)/gi)].flatMap((x) => x.slice(1).map(Number)) : nombres(m[2]);
    const pas = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[lettre] as number;
    if (!pas) { c.z(); avant = 'Z'; continue; }
    for (let i = 0; i + pas <= v.length && budget-- > 0; i += pas) {
      const [x0, y0] = relatif ? c.point : [0, 0];
      const p = v.slice(i, i + pas);
      const a = (k: number): [number, number] => [p[k] + x0, p[k + 1] + y0];
      const [px, py] = c.point;
      if (lettre === 'M') i ? c.l(...a(0)) : c.m(...a(0));
      else if (lettre === 'L') c.l(...a(0));
      else if (lettre === 'H') c.l(p[0] + x0, py);
      else if (lettre === 'V') c.l(px, p[0] + y0);
      else if (lettre === 'C') { c.c(...a(0), ...a(2), ...a(4)); [cx, cy] = a(2); }
      else if (lettre === 'S') { c.c(...((/[CS]/.test(avant) ? [2 * px - cx, 2 * py - cy] : [px, py]) as [number, number]), ...a(0), ...a(2)); [cx, cy] = a(0); }
      else if (lettre === 'Q') { c.q(...a(0), ...a(2)); [qx, qy] = a(0); }
      else if (lettre === 'T') { [qx, qy] = /[QT]/.test(avant) ? [2 * px - qx, 2 * py - qy] : [px, py]; c.q(qx, qy, ...a(0)); }
      else arcSvg(c, p[0], p[1], p[2], !!p[3], !!p[4], p[5] + x0, p[6] + y0);
      avant = lettre;
    }
  }
  return c.d;
}

// ---------- Formules ----------

type Valeurs = (nom: string) => number;
/** Calcule « if(?f1 -$0, ?f2 *2, max(logwidth, 3)) » sans jamais passer par un moteur de script. */
function calculer(formule: string, valeur: Valeurs): number {
  const jetons = formule.slice(0, 4000).match(/\?[\w.-]+?(?=[\s*/+\-,()]|$)|\$\d+|[a-z]\w*|\d+\.?\d*(?:e[-+]?\d+)?|\.\d+|[-+*/(),]/gi) ?? [];
  let i = 0;
  let profondeur = 0;
  const somme = (): number => {
    if (++profondeur > 60) return 0;
    let v = produit();
    while (jetons[i] === '+' || jetons[i] === '-') v = jetons[i++] === '+' ? v + produit() : v - produit();
    profondeur--;
    return v;
  };
  const produit = (): number => {
    let v = facteur();
    while (jetons[i] === '*' || jetons[i] === '/') {
      const fois = jetons[i++] === '*';
      const w = facteur();
      v = fois ? v * w : w ? v / w : 0;
    }
    return v;
  };
  const facteur = (): number => {
    const j = jetons[i++];
    if (j === undefined) return 0;
    if (j === '-') return -facteur();
    if (j === '+') return facteur();
    if (j === '(') { const v = somme(); if (jetons[i] === ')') i++; return v; }
    if (/^[\d.]/.test(j)) return Number(j) || 0;
    if (/^[?$]/.test(j)) return valeur(j);
    if (jetons[i] === '(') {
      const args: number[] = [];
      do { i++; args.push(somme()); } while (jetons[i] === ',');
      if (jetons[i] === ')') i++;
      const [x = 0, y = 0, z = 0] = args;
      switch (j) {
        case 'abs': return Math.abs(x);
        case 'sqrt': return Math.sqrt(Math.max(0, x));
        case 'sin': return Math.sin(x);
        case 'cos': return Math.cos(x);
        case 'tan': return Math.tan(x);
        case 'atan': return Math.atan(x);
        case 'atan2': return Math.atan2(x, y);
        case 'min': return Math.min(x, y);
        case 'max': return Math.max(x, y);
        case 'if': return x > 0 ? y : z;
        default: return 0;
      }
    }
    return valeur(j);
  };
  const v = somme();
  return Number.isFinite(v) ? v : 0;
}

/** Lit « draw:enhanced-geometry » pour une forme de w × h pixels : ses tracés, et sa zone de texte. */
export function lireGéométrie(g: Element, w: number, h: number): { w: number; h: number; parts: Trait[] } | undefined {
  const [mmW, mmH] = [(w / 96) * 2540, (h / 96) * 2540];
  const vue = nombres(attr(g, 'viewBox'));
  const [gauche, haut] = [vue[0] ?? 0, vue[1] ?? 0];
  const [vw, vh] = [vue[2] || mmW || 1, vue[3] || mmH || 1];
  const réglages = nombres(attr(g, 'modifiers'));
  const formules = new Map(enfants(g, 'equation').slice(0, 2000).map((e): [string, string] => [attr(e, 'name') ?? '', attr(e, 'formula') ?? '']));
  const calculées = new Map<string, number>();
  const valeur: Valeurs = (nom) => {
    if (nom.startsWith('$')) return réglages[Number(nom.slice(1))] ?? 0;
    if (nom.startsWith('?')) {
      const clé = nom.slice(1);
      const connue = calculées.get(clé);
      if (connue !== undefined) return connue;
      calculées.set(clé, 0); // une formule qui s'appelle elle-même vaut zéro
      const v = calculer(formules.get(clé) ?? '0', valeur);
      calculées.set(clé, v);
      return v;
    }
    return ({ pi: Math.PI, left: gauche, top: haut, right: gauche + vw, bottom: haut + vh, width: vw, height: vh, logwidth: mmW, logheight: mmH, xstretch: 0, ystretch: 0, hasstroke: 1, hasfill: 1 } as Record<string, number>)[nom] ?? 0;
  };
  // Le tracé avec arcs d'OOXML, propre à LibreOffice, est plus juste que celui du format officiel.
  const brut = Array.from(g.attributes).find((a) => a.localName === 'enhanced-path' && /openoffice|libreoffice|documentfoundation/.test(a.namespaceURI ?? ''))?.value ?? attr(g, 'enhanced-path') ?? '';
  // Un tracé libre venu de PowerPoint garde ses propres mesures, une paire par morceau.
  const mesures = nombres(attr(g, 'sub-view-size'));
  let [sx, sy] = [w / (mesures[0] || vw), h / (mesures[1] || vh)];
  const X = (v: number): number => (v - gauche) * sx;
  const Y = (v: number): number => (v - haut) * sy;
  const parts: Trait[] = [];
  let c = new Crayon();
  let morceau = 0;
  let [fond, trait, ton] = [true, true, 0];
  const finir = (): void => {
    const d = nettoyerTracé(c.d);
    if (d) parts.push({ d, ...(fond ? {} : { fond: false }), ...(trait ? {} : { trait: false }), ...(ton ? { ton } : {}) });
    c = new Crayon();
    [fond, trait, ton] = [true, true, 0];
    const k = ++morceau * 2;
    if (mesures[k] && mesures[k + 1]) [sx, sy] = [w / mesures[k], h / mesures[k + 1]];
  };
  const jetons = brut.slice(0, 1_000_000).match(/[A-Z]|\?[\w.-]+|\$\d+|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const PAS: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4, T: 6, U: 6, A: 8, B: 8, W: 8, V: 8, X: 2, Y: 2, G: 4 };
  let budget = 40000;
  for (let i = 0; i < jetons.length && budget > 0;) {
    const commande = /^[A-Z]$/.test(jetons[i]) ? jetons[i++] : 'L';
    const args: number[] = [];
    while (i < jetons.length && !/^[A-Z]$/.test(jetons[i])) args.push(/^[?$]/.test(jetons[i]) ? valeur(jetons[i++]) : Number(jetons[i++]));
    if (commande === 'Z') c.z();
    else if (commande === 'N') finir();
    else if (commande === 'F') fond = false;
    else if (commande === 'S') trait = false;
    else if (commande === 'H') ton = -0.4;
    else if (commande === 'I') ton = -0.2;
    else if (commande === 'J') ton = 0.4;
    else if (commande === 'K') ton = 0.2;
    const pas = PAS[commande];
    if (!pas) continue;
    for (let k = 0, n = 0; k + pas <= args.length && budget-- > 0; k += pas, n++) {
      const p = args.slice(k, k + pas);
      if (commande === 'M') n ? c.l(X(p[0]), Y(p[1])) : c.m(X(p[0]), Y(p[1]));
      else if (commande === 'L') c.l(X(p[0]), Y(p[1]));
      else if (commande === 'C') c.c(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]), X(p[4]), Y(p[5]));
      else if (commande === 'Q') c.q(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]));
      else if (commande === 'T' || commande === 'U') {
        const ouverture = p[5] - p[4];
        arcCentré(c, X(p[0]), Y(p[1]), Math.abs(p[2] * sx), Math.abs(p[3] * sy), p[4], ouverture <= 0 ? ouverture + 360 : ouverture, commande === 'T');
      } else if (commande === 'G') c.arc(Math.abs(p[0] * sx), Math.abs(p[1] * sy), p[2], p[3]);
      else if (pas === 8) {
        const [x1, y1, x2, y2] = [X(p[0]), Y(p[1]), X(p[2]), Y(p[3])];
        const [ax, ay, rx, ry] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2];
        const angle = (x: number, y: number): number => Math.atan2(Y(y) - ay, X(x) - ax) * DEGRÉ;
        const [a0, a1] = [angle(p[4], p[5]), angle(p[6], p[7])];
        const horaire = commande === 'W' || commande === 'V';
        let o = a1 - a0;
        if (horaire && o <= 0) o += 360;
        if (!horaire && o >= 0) o -= 360;
        arcCentré(c, ax, ay, rx, ry, a0, o, commande === 'A' || commande === 'W');
      } else {
        // Quart d'ellipse : il part à l'horizontale (X) ou à la verticale (Y), puis alterne.
        const [x0, y0] = c.point;
        const [x, y] = [X(p[0]), Y(p[1])];
        const q = 0.5523;
        if ((commande === 'X') === (n % 2 === 0)) c.c(x0 + (x - x0) * q, y0, x, y - (y - y0) * q, x, y);
        else c.c(x0, y0 + (y - y0) * q, x - (x - x0) * q, y, x, y);
      }
    }
  }
  finir();
  return parts.length ? { w, h, parts } : undefined;
}

// ---------- Noms de LibreOffice ----------

const SIMPLES: Record<string, string> = { rectangle: 'rect', 'mso-spt202': 'rect', 'mso-spt1': 'rect', ellipse: 'ellipse', diamond: 'diamond', 'right-triangle': 'rtTriangle', 'flowchart-process': 'flowChartProcess', 'flowchart-decision': 'flowChartDecision', 'flowchart-connector': 'flowChartConnector', 'flowchart-terminator': 'flowChartTerminator', 'flowchart-data': 'flowChartInputOutput', 'flowchart-document': 'flowChartDocument', heart: 'heart', lightning: 'lightningBolt', cloud: 'cloud' };

/** La forme de Text to One qui porte ce nom dans LibreOffice, avec ses proportions ; undefined s'il faut relire son tracé. */
export function formeDeLibreOffice(g: Element, w: number, h: number): { shape: string; adj?: number[] } | undefined {
  const type = attr(g, 'type') ?? '';
  const m = nombres(attr(g, 'modifiers'));
  if (type.startsWith('ooxml-')) return { shape: type.slice(6), ...(m.length ? { adj: m } : {}) };
  if (SIMPLES[type]) return { shape: SIMPLES[type] };
  const court = Math.min(w, h) || 1;
  const part = (v: number | undefined, défaut: number): number => Math.max(0, Math.min(1, (v ?? défaut) / 21600));
  if (type === 'round-rectangle') return { shape: 'roundRect', adj: [Math.round(part(m[0], 3600) * 100000)] };
  if (type === 'isosceles-triangle') return { shape: 'triangle', adj: [Math.round(part(m[0], 10800) * 100000)] };
  const flèche = /^(right|left|up|down)-arrow$/.exec(type)?.[1];
  if (flèche) {
    const [a, b] = [part(m[0], flèche === 'right' || flèche === 'down' ? 16200 : 5400), part(m[1], 5400)];
    const tête = flèche === 'right' || flèche === 'down' ? 1 - a : a;
    const long = flèche === 'right' || flèche === 'left' ? w : h;
    return { shape: `${flèche}Arrow`, adj: [Math.round((1 - 2 * b) * 100000), Math.round((tête * long * 100000) / court)] };
  }
  return undefined;
}

export { nombres };
