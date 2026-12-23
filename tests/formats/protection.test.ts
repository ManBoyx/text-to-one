import { readFileSync } from 'node:fs';
import type { JSONContent } from '@tiptap/core';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeDocument, encodeDocument } from '../../src/formats';
import { MotDePasseRequis } from '../../src/formats/errors';
import { PROTÉGEABLES, déprotéger, estProtégé, protéger } from '../../src/formats/protection';

const MOT = 'Été 2026 !';
const texte = 'Un secret bien gardé. '.repeat(400).trim();
const doc: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: texte }] }] };
const texteDe = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texteDe).join('');
const fichier = (nom: string) => new Uint8Array(readFileSync(`tests/formats/proteges/${nom}`));

describe('fichiers protégés par un mot de passe', () => {
  for (const kind of ['tto', 'docx', 'odt'] as const) {
    it(`${kind} : illisible sans le mot de passe, identique avec lui`, { timeout: 30000 }, async () => {
      expect(PROTÉGEABLES).toContain(kind);
      const clair = await encodeDocument(kind, doc, 'Essai');
      expect(await estProtégé(clair)).toBe(false);
      const secret = await protéger(clair, MOT);
      expect(await estProtégé(secret)).toBe(true);
      expect(strFromU8(secret, true)).not.toContain('content.xml<');
      if (kind === 'odt') expect(strFromU8(unzipSync(secret)['content.xml'], true)).not.toContain('secret');
      expect(await déprotéger(secret, 'autre')).toBeNull();
      const rendu = (await déprotéger(secret, MOT))!;
      if (kind !== 'odt') expect(rendu).toEqual(clair);
      expect(texteDe((await decodeDocument(`x.${kind}`, rendu)).doc)).toBe(texte);
    });
  }
  // Fabriqués par LibreOffice : le premier avec le chiffrement d'Office, le second avec celui d'OpenDocument 1.4 (Argon2, AES-GCM).
  for (const nom of ['libreoffice.docx', 'libreoffice.odt']) {
    it(`lit ${nom}`, { timeout: 30000 }, async () => {
      const o = fichier(nom);
      expect(await estProtégé(o)).toBe(true);
      expect(await déprotéger(o, 'autre')).toBeNull();
      expect(texteDe((await decodeDocument(nom, (await déprotéger(o, MOT))!)).doc)).toMatch(/^Le secret est bien gardé\./);
    });
  }
  it('lit un PDF protégé avec son mot de passe', { timeout: 30000 }, async () => {
    const o = fichier('libreoffice.pdf');
    await expect(decodeDocument('a.pdf', o)).rejects.toBeInstanceOf(MotDePasseRequis);
    await expect(decodeDocument('a.pdf', o, 'autre')).rejects.toBeInstanceOf(MotDePasseRequis);
    expect(texteDe((await decodeDocument('a.pdf', o, 'Ete 2026 !')).doc)).toContain('Le relevé protégé');
  });
  it('sans mot de passe, la lecture ordinaire dit pourquoi elle échoue', async () => {
    await expect(decodeDocument('libreoffice.docx', fichier('libreoffice.docx'))).rejects.toThrow(/mot de passe/);
    await expect(decodeDocument('libreoffice.odt', fichier('libreoffice.odt'))).rejects.toThrow(/mot de passe/);
  });
});
