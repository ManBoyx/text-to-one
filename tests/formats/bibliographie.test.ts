import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument, pertes } from '../../src/formats';
import { appel, nettoyerBibliographie, ordre, référence, type Norme } from '../../src/shared/bibliographie';

const vide = { editeur: '', ville: '', revue: '', pages: '', url: '', consulte: '' };
const sources = {
  hugo: { ...vide, type: 'livre', auteur: 'Hugo, Victor', titre: 'Les Misérables', annee: '1862', editeur: 'Albert Lacroix', ville: 'Bruxelles' },
  eau: { ...vide, type: 'site', auteur: 'Durand, Anne-Marie ; Petit, Paul', titre: 'Le cycle de l’eau', annee: '2024', revue: 'Exemple', url: 'https://exemple.fr/eau', consulte: '3 décembre 2026' },
  art: { ...vide, type: 'article', auteur: 'Martin, Léa ; Roy, Luc ; Blanc, Ève', titre: 'Les nuages', annee: '2020', revue: 'La Météo', pages: '12-18' },
};
const biblio = (norme: Norme) => nettoyerBibliographie({ norme, sources });
const texte = (norme: Norme, id: string, rang = 1): string => référence(biblio(norme), id, rang).map((m) => (m.italique ? `*${m.texte}*` : m.texte)).join('');

describe('bibliographie', () => {
  it('écrit les appels dans le texte', () => {
    expect(appel(biblio('iso'), 'hugo', '12', [])).toBe('(HUGO, 1862, p. 12)');
    expect(appel(biblio('apa'), 'eau', '', [])).toBe('(Durand & Petit, 2024)');
    expect(appel(biblio('iso'), 'art', '', [])).toBe('(MARTIN et al., 2020)');
    expect(appel(biblio('numeros'), 'hugo', '', ['eau', 'hugo', 'eau'])).toBe('[2]');
    expect(appel(biblio('iso'), 'inconnue', '', [])).toBe('(source manquante)');
  });

  it('écrit les références selon la norme', () => {
    expect(texte('iso', 'hugo')).toBe('HUGO, Victor, 1862. *Les Misérables*. Bruxelles : Albert Lacroix.');
    expect(texte('iso', 'eau')).toBe('DURAND, Anne-Marie et PETIT, Paul, 2024. Le cycle de l’eau. *Exemple* [en ligne]. Disponible à l’adresse : https://exemple.fr/eau [consulté le 3 décembre 2026].');
    expect(texte('iso', 'art')).toBe('MARTIN, Léa, ROY, Luc et BLANC, Ève, 2020. Les nuages. *La Météo*. p. 12-18.');
    expect(texte('apa', 'hugo')).toBe('Hugo, V. (1862). *Les Misérables*. Albert Lacroix.');
    expect(texte('apa', 'eau')).toBe('Durand, A. M. & Petit, P. (2024). *Le cycle de l’eau*. Exemple. https://exemple.fr/eau');
    expect(texte('apa', 'art')).toBe('Martin, L., Roy, L. & Blanc, È. (2020). Les nuages. *La Météo*, 12-18.');
    expect(texte('numeros', 'hugo', 3)).toBe('[3] V. Hugo, *Les Misérables*, Bruxelles, Albert Lacroix, 1862.');
  });

  it('range les sources par auteur, ou par ordre de citation', () => {
    expect(ordre(biblio('iso'), ['hugo'])).toEqual(['eau', 'hugo', 'art']);
    expect(ordre(biblio('numeros'), ['hugo', 'art', 'hugo'])).toEqual(['hugo', 'art', 'eau']);
  });

  it('ignore ce qui n’est pas valide', () => {
    expect(nettoyerBibliographie({ norme: 'x', sources: { 'a b': {}, bon: { type: 'zut', titre: 5, auteur: ' Moi ' } } })).toEqual({ norme: 'iso', sources: { bon: { ...vide, type: 'autre', auteur: 'Moi', titre: '', annee: '' } } });
    expect(nettoyerBibliographie(null)).toEqual({ norme: 'iso', sources: {} });
  });

  it('reste vivante en .tto, devient du texte ailleurs', async () => {
    const doc: JSONContent = { type: 'doc', attrs: { sources: { norme: 'iso', sources } }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Comme dit ' }, { type: 'citation', attrs: { source: 'hugo', pages: '5' } }, { type: 'text', text: '.' }] }, { type: 'bibliographie', attrs: { titre: 'Bibliographie' } }] };
    expect((await decodeDocument('a.tto', await encodeDocument('tto', doc, 'a'))).doc).toEqual(doc);
    expect(pertes('tto', doc)).toEqual([]);
    const plat = (n: JSONContent): string => n.text ?? (n.content ?? []).map(plat).join(n.type === 'doc' ? '\n' : '');
    for (const kind of ['docx', 'odt', 'rtf', 'html', 'md', 'txt'] as const) {
      expect(pertes(kind, doc).join(), kind).toContain('citations');
      const lu = plat((await decodeDocument(`a.${kind}`, await encodeDocument(kind, doc, 'a'))).doc);
      expect(lu, kind).toContain('Comme dit (HUGO, 1862, p. 5).');
      expect(lu, kind).toMatch(/Bibliographie[\s\S]*DURAND[\s\S]*Les Misérables[\s\S]*MARTIN/);
    }
  });
});
