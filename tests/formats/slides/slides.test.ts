import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { slidesCodec } from '../../../src/formats/slides';
import { Historique, cloner, forme, tableau, texteDe, titreDe, tousLesObjets, zoneDeTexte, type ShapeObject, type SlidesDoc } from '../../../src/formats/slides/model';
import { DISPOSITIONS, THÈMES, appliquerDisposition, appliquerThème, changerTaille, documentVide, nouvelleDiapo, présentationParDéfaut } from '../../../src/formats/slides/themes';
import { nettoyerPrésentation, packSlides, unpackSlides } from '../../../src/formats/slides/ttp';
import { GIF_1PX, PNG_1PX } from '../sample-doc';
import { démonstration } from './demo';

const archive = (contenu: unknown, version = 2): Uint8Array => zipSync({ 'manifest.json': strToU8(JSON.stringify({ format: 'text-to-one-slides', version })), 'slides.json': strToU8(typeof contenu === 'string' ? contenu : JSON.stringify(contenu)) });

describe('modèle', () => {
  it('propose des dispositions et une présentation de départ', () => {
    expect(nouvelleDiapo('blank').objects).toEqual([]);
    expect(nouvelleDiapo('title').objects.map((o) => o.ph?.type)).toEqual(['ctrTitle', 'subTitle']);
    expect(nouvelleDiapo('twoObj').objects).toHaveLength(3);
    expect(présentationParDéfaut().slides).toHaveLength(1);
    expect(DISPOSITIONS.length).toBeGreaterThanOrEqual(8);
  });

  it('clone une diapositive : nouveaux identifiants, animations et connecteurs suivis', () => {
    const d = nouvelleDiapo('title');
    const [a, b] = [forme('rect', 0, 0, 10, 10), forme('straightConnector1', 0, 0, 10, 10)];
    b.from = { id: a.id, site: 0 };
    d.objects.push(a, b);
    d.anims = [{ id: 'x', target: a.id, kind: 'entr', effect: 'fade', trigger: 'click', duration: 500 }];
    const copie = cloner(d);
    expect(copie.id).not.toBe(d.id);
    expect(copie.objects.some((o) => d.objects.some((x) => x.id === o.id))).toBe(false);
    expect(copie.anims![0].target).toBe(copie.objects[2].id);
    expect((copie.objects[3] as ShapeObject).from!.id).toBe(copie.objects[2].id);
  });

  it("garde l'historique : annuler, rétablir, oublier le futur", () => {
    const h = new Historique<{ n: number }>({ n: 0 });
    expect(h.commit({ n: 1 })).toBe(true);
    expect(h.commit({ n: 1 })).toBe(false);
    h.commit({ n: 2 });
    expect(h.undo()).toEqual({ n: 1 });
    expect(h.undo()).toEqual({ n: 0 });
    expect(h.undo()).toBeNull();
    expect(h.redo()).toEqual({ n: 1 });
    h.commit({ n: 9 });
    expect(h.canRedo()).toBe(false);
    h.reset({ n: 5 });
    expect(h.canUndo()).toBe(false);
  });
});

describe('thèmes, dispositions et tailles', () => {
  it('changer de thème garde les textes et le genre de chaque disposition', () => {
    const doc = démonstration('simple');
    const avant = doc.slides.map((d) => [titreDe(d), doc.layouts.find((l) => l.id === d.layout)?.kind]);
    for (const t of THÈMES) {
      appliquerThème(doc, t.id);
      expect(doc.theme.id).toBe(t.id);
      expect(doc.slides.map((d) => [titreDe(d), doc.layouts.find((l) => l.id === d.layout)?.kind])).toEqual(avant);
    }
  });

  it('changer de disposition garde ce qui est écrit', () => {
    const doc = documentVide();
    const d = nouvelleDiapo('obj', doc);
    doc.slides = [d];
    (d.objects[0] as ShapeObject).text!.paragraphs = [{ runs: [{ text: 'Titre' }] }];
    (d.objects[1] as ShapeObject).text!.paragraphs = [{ runs: [{ text: 'Contenu' }] }];
    for (const [genre] of DISPOSITIONS) {
      const l = doc.layouts.find((x) => x.kind === genre);
      if (!l) continue;
      appliquerDisposition(doc, d, l.id);
      const textes = d.objects.map((o) => texteDe((o as ShapeObject).text));
      expect(textes, genre).toContain('Titre');
      expect(textes, genre).toContain('Contenu');
    }
  });

  it('changer la taille des diapositives y fait tenir les objets', () => {
    const doc = démonstration();
    changerTaille(doc, 720, 540);
    expect([doc.width, doc.height]).toEqual([720, 540]);
    for (const d of doc.slides) for (const o of d.objects) if (!o.rot) { expect(o.x).toBeGreaterThanOrEqual(-1); expect(o.x + o.w).toBeLessThanOrEqual(721); }
  });
});

describe('format .ttp', () => {
  it("relit exactement ce qu'il a enregistré, images comprises et rangées une seule fois", () => {
    const doc = nettoyerPrésentation(démonstration());
    const image = (id: string, src: string) => ({ id, type: 'image' as const, x: 0, y: 0, w: 10, h: 10, src });
    doc.slides[0].objects.push(image('p1', PNG_1PX), image('p2', PNG_1PX), image('p3', GIF_1PX));
    const octets = packSlides(doc);
    expect(unpackSlides(octets)).toEqual(doc);
    const fichiers = unzipSync(octets);
    expect(Object.keys(fichiers).filter((n) => n.startsWith('media/'))).toHaveLength(3); // les deux pixels et le damier
    expect(strFromU8(fichiers['slides.json'])).not.toContain('data:image');
    expect(strFromU8(fichiers['slides.json'])).not.toMatch(/"[^"]*[éèà][^"]*":/); // des clés en ASCII
  });

  it('relit les fichiers de la version 1', () => {
    const style = { size: 48, bold: true, italic: false, underline: false, color: '#1d2330', align: 'center' };
    const doc = unpackSlides(archive({ slides: [
      { id: 'a1', background: '#ffffff', objects: [
        { id: 'o1', type: 'text', x: 80, y: 60, w: 800, h: 100, text: "Bilan de l'année", style },
        { id: 'o2', type: 'shape', shape: 'ellipse', x: 100, y: 200, w: 300, h: 200, fill: '#2456d6', stroke: '#ff0000', strokeWidth: 3, text: 'Objectif', style: { ...style, size: 32, color: '#ffffff' } },
        { id: 'o3', type: 'text', x: 0, y: 0, w: 100, h: 100, text: '• Un\n• Deux', style },
      ] },
      { id: 'a2', background: '#1d2330', objects: [] },
    ] }, 1));
    expect(doc.slides.map((d) => d.background)).toEqual([undefined, '#1d2330']);
    const [titre, ovale, liste] = doc.slides[0].objects as ShapeObject[];
    expect(titre).toMatchObject({ x: 80, y: 60, w: 800, h: 100 });
    expect(titre.text!.levels![0]).toMatchObject({ size: 36, bold: true, color: '#1d2330', align: 'center' });
    expect(ovale).toMatchObject({ shape: 'ellipse', fill: '#2456d6', stroke: { color: '#ff0000', width: 3 } });
    expect(texteDe(ovale.text)).toBe('Objectif');
    expect(texteDe(liste.text)).toBe('Un\nDeux');
    expect(liste.text!.paragraphs[0].bullet).toEqual({ char: '•' });
  });

  it("refuse ce qui n'est pas une présentation, avec un message clair", () => {
    expect(() => unpackSlides(new Uint8Array([1, 2, 3]))).toThrow(FormatError);
    expect(() => unpackSlides(zipSync({ 'slides.json': strToU8('{}') }))).toThrow(/pas une présentation Text to One/);
    expect(() => unpackSlides(archive({}, 99))).toThrow(/version plus récente/);
    expect(() => unpackSlides(zipSync({ 'manifest.json': strToU8('{"format":"autre","version":1}'), 'slides.json': strToU8('{}') }))).toThrow(FormatError);
    expect(() => unpackSlides(archive('{cassé'))).toThrow(FormatError);
  });

  it("retire les images dont le fichier manque et ne lit jamais hors de l'archive", () => {
    const image = (src: string) => ({ type: 'image', x: 0, y: 0, w: 10, h: 10, src });
    const objects = [image('media/absent.png'), image('../../etc/passwd'), image('https://exemple.fr/pixel.png'), image('data:text/html;base64,AAAA'), { type: 'shape', shape: 'rect', x: 0, y: 0, w: 1, h: 1 }];
    expect(unpackSlides(archive({ slides: [{ objects }] })).slides[0].objects.map((o) => o.type)).toEqual(['shape']);
    expect(unpackSlides(archive({ slides: [{ background: { type: 'picture', src: 'https://exemple.fr/x.png' }, objects: [] }] })).slides[0].background).toBeUndefined();
  });

  it('nettoie une présentation abîmée ou hostile sans rien casser', () => {
    const doc = nettoyerPrésentation({
      width: 'large', height: -5, theme: { colors: { tx1: 'javascript:1' }, titleFont: 'Arial"; background: url(x)' },
      slides: [
        { id: '../mauvais id', background: 'rouge', transition: { type: 'explosion' }, anims: [{ target: 5 }, null], objects: [
          { type: 'shape', shape: 'triangle<script>', x: 'loin', y: 1e9, w: -5, h: 20, fill: '#12345g', stroke: { color: 'url(x)', width: 9999 }, link: 'javascript:alert(1)', path: { w: 1, h: 1, parts: [{ d: 'M0 0"onload=x L1 1' }] }, text: { paragraphs: [{ align: 'diagonale', runs: [{ text: 'x', size: 99999, color: 'red;}', font: 'Arial;}body{', link: 'file:///etc/passwd' }, 7, null] }, 'non'] } },
          { type: 'script', src: 'x' }, null, 42, { type: 'image', src: 5 }, { type: 'table', cols: [], rows: [] }, { type: 'group', children: [] },
        ] },
        null,
      ],
    });
    expect([doc.width, doc.height]).toEqual([960, 96]);
    expect(doc.theme.colors.tx1).toMatch(/^#/);
    expect(doc.theme.titleFont).not.toMatch(/[";:]/);
    expect(doc.slides).toHaveLength(2);
    expect(doc.slides[0].id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(doc.slides[0]).not.toHaveProperty('transition');
    expect(doc.slides[0]).not.toHaveProperty('anims');
    expect(doc.slides[0].objects).toHaveLength(1);
    expect(JSON.stringify(doc)).not.toMatch(/script|onload|etc\/passwd|diagonale|red;|body\{/);
    expect(doc.slides[0].objects[0]).toMatchObject({ x: 0, y: 50000, w: 0, h: 20 });
    expect(nettoyerPrésentation(null).slides).toHaveLength(1);
    expect(nettoyerPrésentation({ slides: [] }).slides[0].objects).toEqual([]);
  });

  it('supporte des groupes emboîtés sans fin et des identifiants répétés', () => {
    let o: object = { id: 'a', type: 'shape', shape: 'rect' };
    for (let i = 0; i < 400; i++) o = { id: 'a', type: 'group', children: [o, { id: 'a', type: 'shape', shape: 'rect' }] };
    const doc = nettoyerPrésentation({ slides: [{ objects: [o] }] });
    const noms = [...tousLesObjets(doc.slides[0].objects)].map((x) => x.id);
    expect(noms.length).toBeGreaterThan(2);
    expect(new Set(noms).size).toBe(noms.length);
  });
});

describe('codec des présentations', () => {
  const exemple = (): SlidesDoc => { const doc = documentVide(); const d = nouvelleDiapo('blank', doc); d.objects = [zoneDeTexte(10, 10, 300, 50, 'Bonjour'), tableau(2, 2, 10, 100, 300, 80)]; doc.slides = [d]; return doc; };

  it('écrit et relit le format propre, PowerPoint et OpenDocument', async () => {
    const doc = exemple();
    expect(await slidesCodec.decode('Expo.TTP', await slidesCodec.encode('ttp', doc, 'x'))).toEqual({ doc, warnings: [], native: true });
    for (const kind of ['pptx', 'odp'] as const) {
      const lu = await slidesCodec.decode(`expo.${kind}`, await slidesCodec.encode(kind, doc, 'x'));
      expect(lu.native).toBe(false);
      expect(lu.warnings).toEqual([]);
      expect(lu.doc.slides[0].objects.map((o) => o.type)).toEqual(['shape', 'table']);
    }
  });

  it('reconnaît le contenu quand l’extension ment', async () => {
    const pptx = await slidesCodec.encode('pptx', exemple(), 'x');
    expect((await slidesCodec.decode('vieux.ppt', pptx)).doc.slides).toHaveLength(1);
  });

  it("explique pourquoi un fichier ne s'ouvre pas", async () => {
    for (const nom of ['vieux.pptx', 'x.ppt', 'x.odp']) await expect(slidesCodec.decode(nom, new Uint8Array([1])), nom).rejects.toThrow(FormatError);
    await expect(slidesCodec.decode('photo.png', new Uint8Array([1]))).rejects.toThrow(/photo\.png/);
    await expect(slidesCodec.encode('docx', exemple(), 'x')).rejects.toThrow(/pas disponible/);
  });

  it('annonce ce que l’OpenDocument ne garde pas, et rien pour PowerPoint', () => {
    const doc = exemple();
    expect(slidesCodec.pertes?.('odp', doc)).toEqual([]);
    doc.slides[0].objects[0].reflection = true;
    expect(slidesCodec.pertes?.('odp', doc)).toEqual(['les reflets']);
    expect(slidesCodec.pertes?.('pptx', doc)).toEqual([]);
  });
});
