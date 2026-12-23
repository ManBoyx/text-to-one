import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { VersionStore } from '../../src/main/versions';

let dossier: string;
let fichier: string;
let heure: number;
let magasin: VersionStore;
beforeEach(() => {
  dossier = mkdtempSync(join(tmpdir(), 'tto-versions-'));
  fichier = join(dossier, 'rapport.docx');
  heure = 1_700_000_000_000;
  magasin = new VersionStore(join(dossier, 'versions'), () => heure);
});
afterEach(() => rmSync(dossier, { recursive: true, force: true }));

const écrire = async (contenu: string, minutes: number) => {
  heure += minutes * 60_000;
  await magasin.garder(fichier);
  writeFileSync(fichier, contenu);
};
const contenus = async () => Promise.all((await magasin.list(fichier)).map(async (v) => new TextDecoder().decode(await magasin.read(fichier, v.id))));

describe('versions précédentes', () => {
  it('garde l’ancien contenu avant chaque remplacement, le plus récent en premier', async () => {
    await écrire('un', 0);
    expect(await contenus()).toEqual([]);
    await écrire('deux', 1);
    await écrire('trois', 10);
    expect(await contenus()).toEqual(['deux', 'un']);
    expect(readFileSync(fichier, 'utf8')).toBe('trois');
  });

  it('ne garde pas deux versions trop rapprochées', async () => {
    writeFileSync(fichier, 'un');
    await écrire('deux', 0);
    await écrire('trois', 1);
    await écrire('quatre', 1);
    expect(await contenus()).toEqual(['un']);
  });

  it('n’en garde que trente', async () => {
    writeFileSync(fichier, 'x');
    for (let i = 0; i < 40; i++) await écrire(`v${i}`, 6);
    const l = await contenus();
    expect(l).toHaveLength(30);
    expect(l[0]).toBe('v38');
  });

  it('suit un document renommé et refuse un identifiant tordu', async () => {
    writeFileSync(fichier, 'un');
    await écrire('deux', 0);
    const nouveau = join(dossier, 'bilan.docx');
    await magasin.renommer(fichier, nouveau);
    expect(await magasin.list(fichier)).toEqual([]);
    expect(await magasin.list(nouveau)).toHaveLength(1);
    await expect(magasin.read(nouveau, '../../rapport.docx')).rejects.toThrow();
  });
});
