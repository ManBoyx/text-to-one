import { describe, expect, it } from 'vitest';
import { cadreDuTexte, estLigne, étirer, formeConnue, FORMES, GROUPES_DE_FORMES, lireTracé, nettoyerTracé, tracerForme } from '../../src/shared/formes';

describe('formes', () => {
  it('il y en a de tous les groupes, avec un nom français et un identifiant unique', () => {
    expect(FORMES.length).toBeGreaterThan(100);
    expect(new Set(FORMES.map((f) => f.id)).size).toBe(FORMES.length);
    for (const g of GROUPES_DE_FORMES) expect(FORMES.some((f) => f.groupe === g), g).toBe(true);
    for (const f of FORMES) expect(f.nom, f.id).toMatch(/^[A-ZÀ-Ý0-9]/);
  });

  it.each([[200, 100], [40, 300], [1, 1], [0, 0]])('chacune se trace proprement en %i × %i, même avec des réglages absurdes', (w, h) => {
    for (const f of FORMES) for (const adj of [undefined, f.adj.map(() => 0), f.adj.map(() => 1e9), f.adj.map(() => -1e9), [Number.NaN, Number.POSITIVE_INFINITY]]) {
      const parts = tracerForme(f.id, w, h, adj);
      expect(parts.length, f.id).toBeGreaterThan(0);
      for (const p of parts) expect(p.d, `${f.id} ${adj}`).not.toMatch(/NaN|Infinity|undefined/);
      expect(cadreDuTexte(f.id, w, h, adj).every(Number.isFinite), f.id).toBe(true);
    }
  });

  it('sans réglage, le tracé reste près de sa boîte', () => {
    for (const f of FORMES.filter((x) => x.groupe !== 'Bulles et légendes' && !estLigne(x.id))) for (const p of tracerForme(f.id, 200, 100)) for (const [, v] of lireTracé(p.d)) v.slice(-2).forEach((x, i) => {
      expect(x, f.id).toBeGreaterThan(-60);
      expect(x, f.id).toBeLessThan(i % 2 ? 160 : 260);
    });
  });

  it('une forme inconnue devient un rectangle', () => {
    expect(formeConnue('nimporte')).toBe(false);
    expect(tracerForme('nimporte', 10, 20)).toEqual(tracerForme('rect', 10, 20));
    expect(estLigne('bentConnector3')).toBe(true);
    expect(estLigne('rect')).toBe(false);
  });

  it('un tracé étranger est nettoyé et s’étire', () => {
    expect(nettoyerTracé('M0 0L10 10"/><script>Z')).not.toMatch(/[<>"]/);
    expect(nettoyerTracé('M0 0L1e99 5C1 2 3')).toBe('M0 0');
    expect(nettoyerTracé(42)).toBe('');
    expect(étirer('M1 2L3 4Z', 10, 100)).toBe('M10 200L30 400Z');
  });
});
