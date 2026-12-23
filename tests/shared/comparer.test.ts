import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { comparer, communs } from '../../src/shared/comparer';

const t = (text: string, ...m: string[]): JSONContent => ({ type: 'text', text, ...(m.length ? { marks: m.map((type) => ({ type })) } : {}) });
const p = (...c: (string | JSONContent)[]): JSONContent => ({ type: 'paragraph', content: c.map((x) => (typeof x === 'string' ? t(x) : x)) });
const li = (...l: string[]): JSONContent => ({ type: 'bulletList', content: l.map((x) => ({ type: 'listItem', content: [p(x)] })) });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const signature = { auteur: 'A', date: '2026-12-23T00:00:00Z' };
/** « -retiré- +ajouté+ », un bloc de texte par ligne. */
function lire(n: JSONContent): string {
  if (n.type === 'text') { const m = n.marks?.map((x) => x.type) ?? []; return m.includes('suppression') ? `-${n.text}-` : m.includes('insertion') ? `+${n.text}+` : n.text!; }
  const s = (n.content ?? []).map(lire).join(n.type === 'paragraph' ? '' : '\n');
  return s;
}
/** Le document si l'on accepte (ou refuse) tout. */
const trancher = (n: JSONContent, garder: string): string => (n.type === 'text' ? (n.marks?.some((m) => m.type !== garder && /insertion|suppression/.test(m.type)) ? '' : n.text!) : (n.content ?? []).map((c) => trancher(c, garder)).join(n.type === 'paragraph' ? '' : '\n')).replace(/\n+/g, '\n');
const cmp = (a: JSONContent, b: JSONContent) => comparer(a, b, signature);

describe('comparer deux documents', () => {
  it('trouve les suites communes', () => {
    expect(communs([...'abcde'], [...'xbcye'])).toEqual([[1, 1], [2, 2], [4, 4]]);
    expect(communs([], ['a'])).toEqual([]);
  });

  it('marque les mots changés, pas la phrase entière', () => {
    const { doc: d, changements } = cmp(doc(p('Le chat noir dort sur le toit.')), doc(p('Le chien noir dort sous le toit.')));
    expect(lire(d)).toBe('Le -chat-+chien+ noir dort -sur-+sous+ le toit.');
    expect(changements).toBe(2);
  });

  it('marque les paragraphes ajoutés et retirés à leur place', () => {
    const { doc: d } = cmp(doc(p('Un'), p('Deux mots ici'), p('Trois')), doc(p('Un'), p('Trois'), p('Quatre')));
    expect(lire(d)).toBe('Un\n-Deux mots ici-\nTrois\n+Quatre+');
  });

  it('entre dans les listes et les tableaux', () => {
    expect(lire(cmp(doc(li('un', 'deux', 'trois')), doc(li('un', 'trois', 'quatre'))).doc)).toBe('un\n-deux-\ntrois\n+quatre+');
    const table = (x: string): JSONContent => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('Nom')] }, { type: 'tableCell', content: [p(x)] }] }] });
    expect(lire(cmp(doc(table('10 euros')), doc(table('12 euros'))).doc)).toBe('Nom\n-10-+12+ euros');
  });

  it('garde la mise en forme du nouveau et ne signale rien si le texte est le même', () => {
    const { doc: d, changements } = cmp(doc(p('Un mot')), doc(p('Un ', t('mot', 'bold'))));
    expect(changements).toBe(0);
    expect(d.content).toEqual([p('Un ', t('mot', 'bold'))]);
  });

  it('tout accepter rend le nouveau, tout refuser rend l’ancien', () => {
    const phrases = ['Le vent se lève.', 'La mer monte vite ce soir.', 'Trois bateaux rentrent au port.', 'Le phare s’allume.', 'Les enfants courent sur la digue.', 'On ferme les volets.'];
    const hasard = (graine: number) => () => { graine = (graine * 16807) % 2147483647; return graine / 2147483647; };
    for (let essai = 1; essai <= 60; essai++) {
      const r = hasard(essai * 97);
      const fabriquer = (): JSONContent => doc(...Array.from({ length: 2 + Math.floor(r() * 6) }, () => { const mots = phrases[Math.floor(r() * phrases.length)].split(' ').filter(() => r() > 0.15); return r() > 0.8 ? li(mots.join(' ') || 'x', phrases[Math.floor(r() * 6)]) : p(mots.join(' ') || 'x'); }));
      const [a, b] = [fabriquer(), fabriquer()];
      const { doc: d } = cmp(a, b);
      expect(trancher(d, 'insertion').trim(), `essai ${essai}`).toBe(trancher(b, '').trim());
      expect(trancher(d, 'suppression').trim(), `essai ${essai}`).toBe(trancher(a, '').trim());
    }
  });
});
