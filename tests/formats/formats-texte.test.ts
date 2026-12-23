import type { JSONContent } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument, pertes } from '../../src/formats';
import type { SaveKind } from '../../src/shared/kinds';
import { nettoyerPage } from '../../src/shared/mise-en-page';
import { buildExtensions } from '../../src/shared/schema';
import { documentComplet, simplifier } from './document-complet';

const schema = getSchema(buildExtensions());
const texteDe = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texteDe).join('');
const mots = (n: JSONContent): string[] => (tous(n, 'text').filter((t) => !t.marks?.some((m) => m.type === 'suppression')).flatMap((t) => t.text!.split(/\s+/)));
const tous = (n: JSONContent, type: string): JSONContent[] => [...(n.type === type ? [n] : []), ...(n.content ?? []).flatMap((c) => tous(c, type))];
const marques = (n: JSONContent): Set<string> => new Set([...(n.marks ?? []).map((m) => m.type), ...(n.content ?? []).flatMap((c) => [...marques(c)])]);
const allerRetour = async (kind: SaveKind) => {
  const relu = await decodeDocument(`essai.${kind}`, await encodeDocument(kind, documentComplet, 'Essai'));
  schema.nodeFromJSON(relu.doc).check(); // l'éditeur doit accepter le résultat
  return relu;
};
/** Sans ce que les formats changent sans conséquence : les largeurs de colonnes ajoutées, la casse des couleurs, le Z des dates. */
const net = (n: JSONContent): string => JSON.stringify(simplifier(n), (clé, v) => (clé === 'colwidth' ? undefined : typeof v === 'string' ? v.replace(/^#[0-9A-F]{6}$/, (c) => c.toLowerCase()).replace(/^(\d{4}-\d\d-\d\dT[\d:]+)Z$/, '$1') : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

describe('Word et OpenDocument gardent tout', () => {
  for (const kind of ['docx', 'odt'] as const) {
    it(kind, async () => {
      const { doc, warnings } = await allerRetour(kind);
      expect(warnings).toEqual([]);
      const [avant, après] = [documentComplet, doc].map((d) => (d.content ?? []).map(net));
      expect(après).toEqual(avant);
      const [page, relue] = [documentComplet, doc].map((d) => nettoyerPage(d.attrs?.page));
      expect(relue.marges.haut).toBeCloseTo(page.marges.haut, 0);
      expect(relue.marges.bas).toBeCloseTo(page.marges.bas, 0);
      expect({ ...relue, marges: null, filigrane: null }).toEqual({ ...page, marges: null, filigrane: null });
      if (kind === 'docx') expect(relue.filigrane).toBe(page.filigrane);
      expect(Object.values(doc.attrs?.commentaires as object)).toMatchObject(Object.values(documentComplet.attrs?.commentaires as object).map(({ texte, auteur }) => ({ texte, auteur })));
      expect(doc.attrs?.styles).toMatchObject({ normal: { police: 'Georgia', taille: 11 }, titre1: { couleur: expect.stringMatching(/^#1f3763$/i), taille: 20 } });
    });
  }
});

describe('les autres formats gardent le texte et l\'essentiel de la mise en forme', () => {
  it('garde les espaces, même en début et en fin de paragraphe', async () => {
    const textes = ['  deux avant', ' un avant', 'fin  ', 'au  milieu   trois', '\t après tabulation'];
    const doc = { type: 'doc', content: textes.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) };
    for (const kind of ['docx', 'odt', 'rtf'] as const) expect([kind, ...(await decodeDocument(`x.${kind}`, await encodeDocument(kind, doc, 'x'))).doc.content!.map(texteDe)]).toEqual([kind, ...textes]);
  });
  it('rtf', async () => {
    const { doc } = await allerRetour('rtf');
    expect(texteDe(doc)).toContain('Le texte passe autour de l’encadré.');
    expect(tous(doc, 'heading').map((h) => [h.attrs?.level, texteDe(h)])).toEqual(tous(documentComplet, 'heading').map((h) => [h.attrs?.level, texteDe(h)]));
    expect(tous(doc, 'note')[0].attrs?.texte).toBe('Le texte de la note.');
    for (const type of ['sommaire', 'colonnes', 'taskList', 'orderedList', 'bulletList', 'table', 'image', 'blockquote', 'pageBreak']) expect(tous(doc, type).length, type).toBeGreaterThan(0);
    for (const m of ['bold', 'underline', 'highlight', 'link', 'superscript', 'insertion', 'suppression', 'textStyle']) expect([...marques(doc)], m).toContain(m);
    expect(nettoyerPage(doc.attrs?.page)).toMatchObject({ entete: { gauche: 'Mon rapport', droite: '{date}' }, pied: { centre: 'Page {page} sur {pages}' }, premiereDifferente: true });
  });
  it('html : relu à l\'identique, sauf le suivi et les commentaires', async () => {
    const { doc } = await allerRetour('html');
    for (const type of ['sommaire', 'note', 'zoneTexte', 'colonnes', 'taskList', 'orderedList', 'table', 'image', 'mathInline', 'pageBreak']) expect(tous(doc, type).length, type).toBe(tous(documentComplet, type).length);
    expect(tous(doc, 'note')[0].attrs?.texte).toBe('Le texte de la note.');
    expect(texteDe(doc)).not.toContain('retrait.');
    expect([...marques(doc)]).not.toContain('insertion');
  });
  it('html : une page complète, avec ses notes, son sommaire et ses styles', async () => {
    const page = new DOMParser().parseFromString(new TextDecoder().decode(await encodeDocument('html', documentComplet, 'A & <b>')), 'text/html');
    expect(page.title).toBe('A & <b>');
    expect(page.querySelector('sup a')?.getAttribute('href')).toBe('#note-1');
    expect(page.querySelector('#note-1')?.textContent).toContain('Le texte de la note.');
    const liens = [...page.querySelectorAll('nav a')].map((a) => a.getAttribute('href')!);
    expect(liens.length).toBeGreaterThan(1);
    for (const lien of liens) expect(page.querySelector(lien), lien).not.toBeNull();
    expect(page.querySelector('style')?.textContent).toContain('Georgia');
    expect(page.querySelector('script')).toBeNull();
  });
  it('epub : le sommaire vise le bon chapitre, et tout se relit', async () => {
    const { doc } = await allerRetour('epub' as SaveKind);
    expect(tous(doc, 'heading').map(texteDe)).toEqual(tous(documentComplet, 'heading').map(texteDe));
    expect(tous(doc, 'note')).toHaveLength(1);
  });
  it('markdown : notes, listes, tableaux et formules reviennent', async () => {
    const md = new TextDecoder().decode(await encodeDocument('md', documentComplet, 'Essai'));
    expect(md).toContain('[^1]: Le texte de la note.');
    expect(md).toContain('](#première-partie)');
    const { doc } = await allerRetour('md');
    for (const type of ['note', 'taskList', 'orderedList', 'table', 'mathInline', 'blockquote']) expect(tous(doc, type).length, type).toBeGreaterThan(0);
  });
  it('txt : tout le texte, et rien d\'autre', async () => {
    const txt = new TextDecoder().decode(await encodeDocument('txt', documentComplet, 'Essai'));
    expect(txt).toContain('note[1]');
    expect(txt).toContain('[1] Le texte de la note.');
    for (const mot of mots(documentComplet)) expect(txt).toContain(mot);
    expect(txt).not.toContain('retrait.');
  });
});

describe('le contenu l\'emporte sur l\'extension', () => {
  it('un .doc qui est en réalité du RTF, une page web ou du Word récent', async () => {
    for (const [kind, titres] of [['rtf', 3], ['docx', 3], ['html', 3]] as const) {
      const relu = await decodeDocument('vieux.doc', await encodeDocument(kind, documentComplet, 'Essai'));
      expect(tous(relu.doc, 'heading').length, kind).toBe(titres);
    }
  });
  it('une page web dans un ancien encodage', async () => {
    const page = '<html><head><meta charset="iso-8859-1"></head><body><p>\xe9t\xe9</p></body></html>';
    const relu = await decodeDocument('page.htm', Uint8Array.from(page, (c) => c.charCodeAt(0)));
    expect(texteDe(relu.doc)).toBe('été');
  });
  it('un fichier texte vide donne un document vide', async () => {
    expect((await decodeDocument('vide.txt', new Uint8Array())).doc.content).toHaveLength(1);
  });
  it('un script glissé dans une page est retiré', async () => {
    const relu = await decodeDocument('page.html', strToU8('<p>avant</p><script>alert(1)</script><a href="javascript:alert(1)">lien</a><img src=x onerror=alert(1)>'));
    expect(JSON.stringify(relu.doc)).not.toMatch(/alert|javascript|onerror/);
  });
});

describe('ce qu\'un format perd est annoncé', () => {
  it('rien pour le format propre, des mots clairs pour les autres', () => {
    expect(pertes('tto', documentComplet)).toEqual([]);
    expect(pertes('docx', documentComplet)).toEqual([]);
    expect(pertes('txt', documentComplet)).toEqual(expect.arrayContaining(['les tableaux', 'les images', 'les commentaires', 'le suivi des modifications']));
    expect(pertes('txt', { type: 'doc', content: [{ type: 'paragraph' }] })).toEqual([]);
  });
});

/** Un petit PDF fait à la main : chaque ligne est [x, y depuis le bas, taille, police, texte]. */
function pdf(pages: [number, number, number, 'F1' | 'F2', string][][]): Uint8Array {
  const objets: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  for (const [i, page] of pages.entries()) {
    const flux = page.map(([x, y, taille, police, texte]) => `BT /${police} ${taille} Tf ${x} ${y} Td (${texte.replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');
    objets.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${flux.length} >>\nstream\n${flux}\nendstream`);
  }
  let source = '%PDF-1.4\n';
  const places = objets.map((o, i) => { const place = source.length; source += `${i + 1} 0 obj\n${o}\nendobj\n`; return place; });
  const table = source.length;
  source += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${places.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer << /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  return Uint8Array.from(source, (c) => c.charCodeAt(0));
}

describe('pdf', () => {
  const long = 'Une phrase assez longue pour aller jusqu au bout de la ligne et passer a la suivante sans';
  const page = (n: number): [number, number, number, 'F1' | 'F2', string][] => [[60, 40, 9, 'F1', `Rapport - page ${n}`]];
  it('retrouve titres, paragraphes, listes, gras et pied de page', async () => {
    const fichier = pdf([
      [[60, 780, 24, 'F2', 'Le grand titre'], [60, 740, 12, 'F1', long], [60, 725, 12, 'F1', 'finir ici, avec un mot cou-'], [60, 710, 12, 'F1', 'pe en deux.'], [60, 680, 12, 'F1', 'Un second paragraphe.'], [60, 650, 12, 'F1', '\x95 premier'], [60, 635, 12, 'F1', '\x95 deuxieme'], [60, 600, 12, 'F1', 'Du texte '], [112, 600, 12, 'F2', 'en gras'], ...page(1)],
      [[60, 780, 12, 'F1', 'Page deux.'], ...page(2)],
      [[60, 780, 12, 'F1', 'Page trois.'], ...page(3)],
    ]);
    const { doc, warnings } = await decodeDocument('essai.pdf', fichier);
    schema.nodeFromJSON(doc).check();
    expect(tous(doc, 'heading').map((h) => [h.attrs?.level, texteDe(h)])).toEqual([[1, 'Le grand titre']]);
    expect(doc.content!.map(texteDe)).toEqual(['Le grand titre', `${long} finir ici, avec un mot coupe en deux.`, 'Un second paragraphe.', 'premierdeuxieme', 'Du texte en gras', 'Page deux.', 'Page trois.']);
    expect(tous(doc, 'listItem')).toHaveLength(2);
    expect(tous(doc, 'text').find((t) => t.text === 'en gras')?.marks).toContainEqual({ type: 'bold' });
    expect(doc.attrs?.page.pied.centre).toBe('');
    expect(Object.values(doc.attrs?.page.pied).join('')).toBe('Rapport - page {page}');
    expect(Math.round(doc.attrs?.page.largeur)).toBe(210);
    expect(warnings[0]).toMatch(/Vérifie la mise en page/);
  });
  it('un PDF abîmé donne un message clair', async () => {
    await expect(decodeDocument('faux.pdf', strToU8('%PDF-1.4 rien du tout'))).rejects.toThrow(/PDF valide/);
  });
});
