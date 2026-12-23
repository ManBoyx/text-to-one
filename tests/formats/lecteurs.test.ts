import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument } from '../../src/formats';
import { mathMLEnLatex } from '../../src/formats/mathml';
import { décoderTexte, signature } from '../../src/formats/signature';
import { symbole } from '../../src/formats/symboles';
import { dessinerGraphique, graduations, nettoyerGraphique, TYPES_DE_GRAPHIQUE } from '../../src/shared/graphiques';

const octets = (t: string): Uint8Array => new TextEncoder().encode(t);
const lire = async (nom: string, t: string | Uint8Array): Promise<JSONContent> => (await decodeDocument(nom, typeof t === 'string' ? octets(t) : t)).doc;
const texte = (n: JSONContent): string => (n.text ?? '') + (n.content ?? []).map(texte).join('');
const trouver = (n: JSONContent, type: string): JSONContent[] => [...(n.type === type ? [n] : []), ...(n.content ?? []).flatMap((c) => trouver(c, type))];
const marquesDe = (n: JSONContent, mot: string): string[] => trouver(n, 'text').find((t) => t.text?.includes(mot))?.marks?.map((m) => m.type).sort() ?? [];

describe('reconnaître un fichier', () => {
  it('d’après son contenu, pas son extension', async () => {
    expect(signature(octets('{\\rtf1 x}'))).toBe('rtf');
    expect(signature(octets('%PDF-1.7'))).toBe('pdf');
    expect(signature(octets('  <!DOCTYPE html><p>x'))).toBe('html');
    expect(signature(octets('<?xml version="1.0"?><!-- a --><html>'))).toBe('html');
    expect(signature(octets('Bonjour'))).toBe('texte');
    expect(texte(await lire('faux.doc', '{\\rtf1\\ansi Bonjour}'))).toBe('Bonjour');
    expect(texte(await lire('faux.doc', '<html><body><p>Bonjour</p></body></html>'))).toBe('Bonjour');
  });

  it('et son encodage', () => {
    expect(décoderTexte(new Uint8Array([0xe9, 0x74, 0xe9]))).toBe('été');
    expect(décoderTexte(new Uint8Array([0xff, 0xfe, 0xe9, 0, 0x74, 0]))).toBe('ét');
    expect(décoderTexte(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe('a');
    expect(décoderTexte(octets('été').subarray(0, 4))).toBe('ét');
  });
});

describe('page web', () => {
  it('garde la mise en forme et la structure', async () => {
    const doc = await lire('a.html', '<h2>Titre</h2><p>Un <b>mot</b> <i>penché</i></p><ul><li>un</li><li>deux</li></ul><table><tr><td>A</td><td>B</td></tr></table>');
    expect(trouver(doc, 'heading')[0].attrs?.level).toBe(2);
    expect(marquesDe(doc, 'mot')).toContain('bold');
    expect(marquesDe(doc, 'penché')).toContain('italic');
    expect(trouver(doc, 'listItem')).toHaveLength(2);
    expect(trouver(doc, 'tableCell')).toHaveLength(2);
  });

  it('ne laisse passer ni programme ni adresse dangereuse', async () => {
    const doc = await lire('a.html', '<p onclick="mal()">Bon<script>mal()</script><a href="javascript:mal()">lien</a><img src="x" onerror="mal()"><iframe src="https://exemple.fr"></iframe></p><style>p{color:red}</style>');
    const json = JSON.stringify(doc);
    expect(json).not.toMatch(/mal\(\)|javascript:|iframe|color:red/);
    expect(texte(doc)).toContain('Bon');
  });

  it('respecte l’encodage annoncé', async () => {
    const page = '<meta charset="iso-8859-1"><p>\u00e9t\u00e9</p>';
    expect(texte(await lire('a.html', Uint8Array.from(page, (c) => c.charCodeAt(0))))).toBe('été');
  });
});

describe('Markdown', () => {
  it('se lit et se réécrit', async () => {
    const source = '# Titre\n\nUn **mot** et `du code`.\n\n- un\n- deux\n\n1. premier\n2. second\n\n> cité\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n';
    const doc = await lire('a.md', source);
    expect(trouver(doc, 'heading')).toHaveLength(1);
    expect(marquesDe(doc, 'mot')).toEqual(['bold']);
    expect(trouver(doc, 'orderedList')).toHaveLength(1);
    expect(trouver(doc, 'blockquote')).toHaveLength(1);
    expect(trouver(doc, 'table')).toHaveLength(1);
    const relu = await lire('b.md', await encodeDocument('md', doc, 'a'));
    expect(texte(relu)).toBe(texte(doc));
    expect(trouver(relu, 'listItem')).toHaveLength(4);
  });
});

describe('RTF', () => {
  it('lit les accents, les marques et les paragraphes', async () => {
    const doc = await lire('a.rtf', "{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}\\pard Un \\b gras\\b0  et \\i penche\\i0\\par L\\'e9t\\'e9 \\u8364?\\par}");
    const paragraphes = trouver(doc, 'paragraph').map(texte).filter(Boolean);
    expect(paragraphes).toEqual(['Un gras et penche', 'L\u00e9t\u00e9 \u20ac']);
    expect(marquesDe(doc, 'gras')).toContain('bold');
    expect(marquesDe(doc, 'penche')).toContain('italic');
  });

  it('survit à un fichier coupé ou tordu', async () => {
    for (const t of ['{\\rtf1 abc', '{\\rtf1{{{{', '{\\rtf1 }}}}} x', '{\\rtf1\\bin99999999 x}', "{\\rtf1\\'zz\\u99999999999 a}"]) {
      const r = await decodeDocument('a.rtf', octets(t)).catch((e: Error) => e);
      expect(r instanceof Error ? r.name : r.doc.type, t).toMatch(/doc|FormatError/);
    }
  });
});

describe('formules et symboles', () => {
  const latex = (x: string) => mathMLEnLatex(new DOMParser().parseFromString(`<math xmlns="http://www.w3.org/1998/Math/MathML">${x}</math>`, 'application/xml').documentElement).replace(/\s+/g, '');

  it('MathML devient du LaTeX', () => {
    expect(latex('<mfrac><mn>1</mn><mi>x</mi></mfrac>')).toBe('\\frac{1}{x}');
    expect(latex('<msqrt><msup><mi>x</mi><mn>2</mn></msup></msqrt>')).toBe('\\sqrt{x^{2}}');
    expect(latex('<mroot><mi>x</mi><mn>3</mn></mroot>')).toBe('\\sqrt[3]{x}');
    expect(latex('<mi>π</mi><mo>≤</mo><mn>4</mn>')).toBe('\\pi\\leq4');
  });

  it('les polices de dessins donnent de vrais caractères', () => {
    expect(symbole('Symbol', 0xf061)).toBe('α');
    expect(symbole('Wingdings', 0xf0fc)).toBe('✓');
    expect(symbole('Wingdings', 0xa7)).toBe('▪');
  });
});

describe('graphiques', () => {
  it('se dessinent tous, sans laisser passer de balise', () => {
    for (const [type] of TYPES_DE_GRAPHIQUE) {
      const svg = dessinerGraphique({ type, titre: '<script>x</script>', catégories: ['"a"', '<b>'], séries: [{ nom: 'S<i>', valeurs: [3, null] }, { nom: 'T', valeurs: [-2, 5] }] }, 400, 260);
      const lu = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(lu.querySelector('parsererror, script'), type).toBeNull();
      expect(svg, type).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it('acceptent des données vides, égales ou démesurées', () => {
    for (const valeurs of [[], [null], [0, 0], [7, 7], [1e300, -1e300], [1e-12, 2e-12]]) {
      for (const [type] of TYPES_DE_GRAPHIQUE) {
        const svg = dessinerGraphique({ type, catégories: valeurs.map(String), séries: [{ nom: 'S', valeurs }] }, 300, 200);
        expect(svg, `${type} ${valeurs}`).not.toMatch(/NaN|Infinity/);
      }
    }
    expect(graduations(0, 0).length).toBeLessThan(20);
    expect(graduations(-1e300, 1e300).length).toBeLessThan(20);
  });

  it('sont nettoyés quand ils viennent d’un fichier', () => {
    expect(nettoyerGraphique({ type: 'inconnu', séries: [] })).toBeNull();
    expect(nettoyerGraphique(null)).toBeNull();
    const g = nettoyerGraphique({ type: 'lignes', catégories: [1, 'b'], séries: [{ nom: 5, valeurs: [1, 'x', NaN], couleur: 'red;x' }, 'non'], min: 'a', légende: 'ailleurs' });
    expect(g).toEqual({ type: 'lignes', catégories: ['1', 'b'], séries: [{ nom: '', valeurs: [1, null, null] }] });
  });
});
