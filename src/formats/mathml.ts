import { enfants } from './xml';

/** Convertit une formule MathML (LibreOffice, pages web) en LaTeX. Les éléments inconnus sont lus pour leur contenu. */

const OPÉRATEURS: Record<string, string> = {
  '×': '\\times ', '÷': '\\div ', '±': '\\pm ', '∓': '\\mp ', '⋅': '\\cdot ', '·': '\\cdot ', '∗': '*', '≤': '\\leq ', '≥': '\\geq ', '≠': '\\neq ', '≈': '\\approx ', '≡': '\\equiv ', '∼': '\\sim ', '→': '\\to ', '←': '\\leftarrow ', '⇒': '\\Rightarrow ', '⇔': '\\Leftrightarrow ',
  '↔': '\\leftrightarrow ', '∈': '\\in ', '∉': '\\notin ', '⊂': '\\subset ', '⊆': '\\subseteq ', '∪': '\\cup ', '∩': '\\cap ', '∧': '\\wedge ', '∨': '\\vee ', '¬': '\\neg ', '∀': '\\forall ', '∃': '\\exists ', '∂': '\\partial ', '∇': '\\nabla ', '∞': '\\infty ', '∅': '\\emptyset ', '…': '\\ldots ', '⋯': '\\cdots ',
  '∑': '\\sum ', '∏': '\\prod ', '∫': '\\int ', '∬': '\\iint ', '∭': '\\iiint ', '∮': '\\oint ', '⋃': '\\bigcup ', '⋂': '\\bigcap ', '−': '-', '′': "'", '‖': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '{': '\\{', '}': '\\}', '%': '\\%', '#': '\\#', '&': '\\&', '$': '\\$', _: '\\_',
  '\u2061': '', '\u2062': '', '\u2063': '', '\u200b': '',
};
const LETTRES: Record<string, string> = Object.fromEntries(
  'α:alpha β:beta γ:gamma δ:delta ε:varepsilon ϵ:epsilon ζ:zeta η:eta θ:theta ι:iota κ:kappa λ:lambda μ:mu ν:nu ξ:xi π:pi ρ:rho σ:sigma τ:tau υ:upsilon φ:varphi ϕ:phi χ:chi ψ:psi ω:omega Γ:Gamma Δ:Delta Θ:Theta Λ:Lambda Ξ:Xi Π:Pi Σ:Sigma Φ:Phi Ψ:Psi Ω:Omega ℝ:mathbb{R} ℕ:mathbb{N} ℤ:mathbb{Z} ℚ:mathbb{Q} ℂ:mathbb{C} ∞:infty ℏ:hbar ℓ:ell'.split(' ').map((p) => { const [a, b] = p.split(':'); return [a, `\\${b} `]; }),
);
const FONCTIONS = new Set(['sin', 'cos', 'tan', 'cot', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'log', 'ln', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'dim', 'ker', 'arg']);
const ACCENTS: Record<string, string> = { '^': '\\hat', 'ˆ': '\\hat', '̂': '\\hat', '~': '\\tilde', '˜': '\\tilde', '¯': '\\overline', '‾': '\\overline', '―': '\\overline', '→': '\\vec', '⃗': '\\vec', '˙': '\\dot', '¨': '\\ddot', '⏞': '\\overbrace' };

const signes = (t: string, table: Record<string, string>): string => Array.from(t).map((c) => table[c] ?? c).join('');
const texte = (e: Element | undefined): string => (e?.textContent ?? '').trim();
const groupe = (e: Element | undefined): string => `{${e ? un(e).trim() : ''}}`;
const estGrand = (e: Element | undefined): boolean => /^[∑∏∫∬∭∮⋃⋂]$/.test(texte(e)) || texte(e) === 'lim';

const suite = (e: Element): string => enfants(e).map(un).join('');

function un(e: Element): string {
  const f = enfants(e);
  switch (e.localName) {
    case 'mi': {
      const t = texte(e);
      if (FONCTIONS.has(t)) return `\\${t} `;
      return t.length > 1 && !LETTRES[t] ? `\\mathrm{${signes(t, OPÉRATEURS)}}` : signes(t, { ...OPÉRATEURS, ...LETTRES });
    }
    case 'mn': return signes(texte(e), OPÉRATEURS);
    case 'mo': return FONCTIONS.has(texte(e)) ? `\\${texte(e)} ` : signes(texte(e), { ...LETTRES, ...OPÉRATEURS });
    case 'mtext': case 'ms': return texte(e) ? `\\text{${(e.textContent ?? '').replace(/[{}\\$%#&_^~]/g, ' ')}}` : ' ';
    case 'mspace': return '\\,';
    case 'mfrac': return e.getAttribute('linethickness') === '0' ? `\\binom${groupe(f[0])}${groupe(f[1])}` : `\\frac${groupe(f[0])}${groupe(f[1])}`;
    case 'msqrt': return `\\sqrt{${suite(e).trim()}}`;
    case 'mroot': return `\\sqrt[${un(f[1]).trim()}]${groupe(f[0])}`;
    case 'msup': return `${base(f[0])}^${groupe(f[1])}`;
    case 'msub': return `${base(f[0])}_${groupe(f[1])}`;
    case 'msubsup': return `${base(f[0])}_${groupe(f[1])}^${groupe(f[2])}`;
    case 'munder': return estGrand(f[0]) ? `${base(f[0])}_${groupe(f[1])}` : texte(f[1]) === '_' ? `\\underline${groupe(f[0])}` : `\\underset${groupe(f[1])}${groupe(f[0])}`;
    case 'mover': {
      const accent = ACCENTS[texte(f[1])];
      return accent ? `${accent}${groupe(f[0])}` : estGrand(f[0]) ? `${base(f[0])}^${groupe(f[1])}` : `\\overset${groupe(f[1])}${groupe(f[0])}`;
    }
    case 'munderover': return `${base(f[0])}_${groupe(f[1])}^${groupe(f[2])}`;
    case 'mfenced': {
      const [o, c] = [e.getAttribute('open') ?? '(', e.getAttribute('close') ?? ')'].map((s) => signes(s, OPÉRATEURS) || '.');
      return `\\left${o}${f.map(un).join((e.getAttribute('separators') ?? ',').trim()[0] ?? ',')}\\right${c}`;
    }
    case 'mtable': return `\\begin{matrix}${f.map((l) => enfants(l).map((c) => suite(c).trim()).join(' & ')).join(' \\\\ ')}\\end{matrix}`;
    case 'semantics': return f[0] ? un(f[0]) : '';
    case 'annotation': case 'annotation-xml': case 'none': case 'mphantom': return '';
    default: return suite(e);
  }
}
function base(e: Element | undefined): string {
  if (!e) return '{}';
  const s = un(e).trim();
  return s.length <= 1 || estGrand(e) || /^\\[A-Za-z]+$/.test(s) ? s : `{${s}}`;
}

export function mathMLEnLatex(racine: Element): string {
  const annotation = Array.from(racine.getElementsByTagNameNS('*', 'annotation')).find((a) => a.getAttribute('encoding') === 'application/x-tex')?.textContent?.trim();
  return annotation || un(racine).replace(/ {2,}/g, ' ').trim();
}
