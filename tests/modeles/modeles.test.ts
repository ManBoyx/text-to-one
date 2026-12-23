import { getSchema, type JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';
import { Classeur } from '../../src/formats/sheet/classeur';
import type { SheetDoc } from '../../src/formats/sheet/model';
import { decodeDocument, encodeDocument } from '../../src/formats';
import { modèlesDe, trouverModèle } from '../../src/modeles';
import { buildExtensions } from '../../src/shared/schema';

const estErreur = (v: unknown): boolean => typeof v === 'object' && v !== null && 'error' in v;

describe('modèles', () => {
  it('ont tous un identifiant unique et une vignette', async () => {
    for (const app of ['text', 'sheet', 'slides'] as const) {
      const modèles = await modèlesDe(app);
      expect(new Set(modèles.map((m) => m.id)).size).toBe(modèles.length);
      for (const m of modèles) {
        expect(m.id).toMatch(/^[a-z0-9-]+$/);
        expect(m.app).toBe(app);
        expect((await trouverModèle(app, m.id))?.titre).toBe(m.titre);
        expect(m.aperçu().className).toContain('aperçu');
      }
    }
  });

  it('de Texte respectent le format des documents', async () => {
    const schéma = getSchema(buildExtensions());
    for (const m of await modèlesDe('text')) expect(() => schéma.nodeFromJSON(m.créer()).check(), m.titre).not.toThrow();
  });

  it('de Texte s’enregistrent et se rouvrent avec le même texte', async () => {
    const texte = (n: JSONContent): string => (n.text ?? '') + (n.content ?? []).map(texte).join('');
    for (const m of await modèlesDe('text')) {
      const doc = m.créer() as JSONContent;
      for (const format of ['docx', 'odt', 'tto'] as const) {
        const relu = await decodeDocument(`essai.${format}`, await encodeDocument(format, doc, m.titre));
        expect(texte(relu.doc).replace(/\s+/g, ''), `${m.titre} en ${format}`).toContain(texte({ content: doc.content!.slice(-2) }).replace(/\s+/g, ''));
      }
    }
  });

  it('de Tableur se calculent sans erreur', async () => {
    for (const m of await modèlesDe('sheet')) {
      const c = new Classeur(m.créer() as SheetDoc);
      const erreurs: string[] = [];
      for (const f of c.feuilles) for (let r = 0; r < 80; r++) for (let k = 0; k < 20; k++) if (estErreur(c.valeur(r, k, f))) erreurs.push(`${f.nom} ${r + 1}:${k + 1}`);
      expect(erreurs, m.titre).toEqual([]);
    }
  });
});
