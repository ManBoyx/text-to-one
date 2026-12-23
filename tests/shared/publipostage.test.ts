import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { champsUtilisés, fusionner, listeDepuis } from '../../src/shared/publipostage';

const p = (...texte: string[]): JSONContent => ({ type: 'paragraph', content: texte.map((text) => ({ type: 'text', text })) });
const liste = listeDepuis('Amis.csv', [['', '', ''], ['Prénom', '', 'Code postal'], ['Léa', 'x', '75001'], ['', '', ''], ['Paul', '', '']])!;

describe('publipostage', () => {
  it('lit la liste : colonnes nommées, lignes vides ignorées', () => {
    expect(liste).toEqual({ nom: 'Amis.csv', colonnes: ['Prénom', 'Code postal'], lignes: [['Léa', '75001'], ['Paul', '']] });
    expect(listeDepuis('x', [['Nom']])).toBeNull();
  });

  it('écrit un exemplaire par ligne, sans toucher aux vraies citations', () => {
    const doc: JSONContent = { type: 'doc', attrs: { a: 1 }, content: [p('Bonjour « prénom »,', ' «Code_postal»'), p('Il dit « bonjour ».')] };
    expect(champsUtilisés(doc, liste)).toEqual(['prénom', 'code postal']);
    expect(fusionner(doc, liste)).toEqual({ type: 'doc', attrs: { a: 1 }, content: [p('Bonjour Léa,', ' 75001'), p('Il dit « bonjour ».'), { type: 'pageBreak' }, p('Bonjour Paul,', ' '), p('Il dit « bonjour ».')] });
  });

  it('retire un champ vide seul dans sa ligne sans casser le paragraphe', () => {
    expect(fusionner({ type: 'doc', content: [p('«Code postal»')] }, liste).content![2]).toEqual({ type: 'paragraph', content: [] });
  });
});
