/** Les polices de dessins (« Symbol », « Wingdings ») rangent leurs signes à la place des lettres : on rend le vrai caractère. */
const SYMBOL =
  " !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼" + ' '.repeat(33) +
  '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪ 〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭ ';
const WINGDINGS: Record<number, string> = {
  0x21: '✏', 0x22: '✂', 0x28: '☎', 0x29: '✆', 0x2a: '✉', 0x36: '⌛', 0x3f: '✍', 0x45: '☜', 0x46: '☞', 0x47: '☝', 0x48: '☟', 0x4a: '☺', 0x4b: '😐', 0x4c: '☹', 0x51: '✈', 0x52: '☼', 0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x72: '❒', 0x75: '◆', 0x76: '❖', 0x77: '⬥',
  0x9f: '•', 0xa1: '○', 0xa7: '▪', 0xa8: '☐', 0xaa: '✦', 0xab: '★', 0xac: '✶', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe8: '➔', 0xef: '⇦', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑',
};

export const estPoliceDeSymboles = (police: string | null | undefined): boolean => /^(symbol|wingdings)$/i.test((police ?? '').trim());

/** Le caractère que dessine ce code dans cette police (0xF0B0 et 0xB0 se valent). Rien si on ne le connaît pas. */
export function symbole(police: string | null | undefined, code: number): string {
  const c = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;
  if (/^symbol$/i.test((police ?? '').trim())) return (c >= 0x20 && c <= 0xff ? SYMBOL[c - 0x20] : '') ?? '';
  return WINGDINGS[c] ?? (code >= 0xf000 ? '' : String.fromCharCode(code));
}
