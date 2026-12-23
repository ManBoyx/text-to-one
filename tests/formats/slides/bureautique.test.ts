import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { FormatError } from '../../../src/formats/errors';
import { slidesCodec } from '../../../src/formats/slides';
import { forme, ligne, texteDe, titreDe, zoneDeTexte, type ShapeObject, type Slide, type SlideObject, type SlidesDoc, type TableObject } from '../../../src/formats/slides/model';
import { documentVide, nouvelleDiapo } from '../../../src/formats/slides/themes';
import { estLigne } from '../../../src/shared/formes';
import { démonstration } from './demo';

const arrondi = (n: number | undefined): number => Math.round(n ?? 0) || 0;
/** Ce qui doit revenir d'un aller-retour, sans les identifiants. */
function squelette(o: SlideObject): unknown {
  const commun = { type: o.type, boîte: [o.x, o.y, o.w, o.h, o.rot].map(arrondi), place: o.ph?.type, flip: !!o.flipH };
  if (o.type === 'shape') return { ...commun, forme: o.shape, texte: texteDe(o.text) };
  if (o.type === 'table') return { ...commun, cols: o.cols.map(arrondi), cellules: o.rows.map((r) => r.cells.map((c) => [c.merged ? '' : texteDe(c.text), c.colspan ?? 1, c.rowspan ?? 1, !!c.merged])) };
  if (o.type === 'chart') return { ...commun, genre: o.chart.type, catégories: o.chart.catégories, séries: o.chart.séries.map((s) => [s.nom, s.valeurs]) };
  if (o.type === 'group') return { ...commun, enfants: o.children.map(squelette) };
  return o.type === 'image' ? { ...commun, rogné: o.crop?.map((v) => Math.round(v * 100)), forme: o.shape } : commun;
}
const diapo = (d: Slide): unknown => ({ titre: titreDe(d), notes: d.notes, masquée: !!d.hidden, section: d.section, transition: d.transition && [d.transition.type, d.transition.duration], animations: d.anims?.map((a) => [a.kind, a.effect, a.trigger, d.objects.findIndex((o) => o.id === a.target)]), objets: d.objects.map(squelette) });

describe.each(['pptx', 'odp'] as const)('aller-retour %s', (kind) => {
  let doc: SlidesDoc;
  let lu: SlidesDoc;
  let octets: Uint8Array;
  let warnings: string[];
  beforeAll(async () => {
    doc = démonstration();
    // Un groupe OpenDocument n'a pas de rotation à lui : ce sont ses objets qui tournent.
    if (kind === 'odp') for (const o of doc.slides[5].objects) if (o.type === 'group') delete o.rot;
    octets = await slidesCodec.encode(kind, doc, 'Démonstration');
    ({ doc: lu, warnings } = await slidesCodec.decode(`x.${kind}`, octets));
  });

  it('garde la taille, le thème et toutes les diapositives, sans avertissement', () => {
    expect(warnings).toEqual([]);
    expect([lu.width, lu.height]).toEqual([doc.width, doc.height]);
    expect(lu.theme.colors).toEqual(doc.theme.colors);
    expect([lu.theme.titleFont, lu.theme.bodyFont]).toEqual([doc.theme.titleFont, doc.theme.bodyFont]);
    expect(lu.slides).toHaveLength(doc.slides.length);
  });

  it('garde objets, textes, tableaux, graphiques, notes, transitions et animations', () => {
    lu.slides.forEach((d, i) => expect(diapo(d), `diapositive ${i + 1}`).toEqual(diapo(doc.slides[i])));
  });

  it('garde la mise en forme des lettres et des paragraphes', () => {
    const [avant, après] = [doc, lu].map((x) => (x.slides[1].objects[1] as ShapeObject).text!.paragraphs);
    expect(après.map((p) => p.level ?? 0)).toEqual(avant.map((p) => p.level ?? 0));
    const riche = (runs: typeof avant[0]['runs']) => runs.map((r) => [r.text, !!r.bold, !!r.italic, !!r.underline, !!r.strike, r.script, r.highlight]);
    expect(riche(après[0].runs)).toEqual(riche(avant[0].runs));
    expect(riche(après[2].runs)).toEqual(riche(avant[2].runs));
    expect(après[1].runs[1].color).toBe('accent2');
    expect(après.find((p) => p.bullet?.num)?.bullet?.num).toBe('arabicPeriod');
  });

  it('se réenregistre à l’identique', async () => {
    const encore = await slidesCodec.decode(`x.${kind}`, await slidesCodec.encode(kind, lu, 'Démonstration'));
    expect(encore.doc.slides.map(diapo)).toEqual(lu.slides.map(diapo));
  });

  it('n’écrit que du XML bien formé, sans trace d’un autre outil', () => {
    for (const [nom, contenu] of Object.entries(unzipSync(octets))) if (/\.(xml|rels)$/.test(nom)) {
      const texte = strFromU8(contenu);
      expect(new DOMParser().parseFromString(texte, 'application/xml').getElementsByTagName('parsererror').length, nom).toBe(0);
      expect(texte, nom).not.toMatch(/PptxGenJS|undefined|NaN/);
    }
  });
});

describe('écriture PowerPoint', () => {
  it('range tout où PowerPoint l’attend : relations présentes, types déclarés, vrais emplacements', async () => {
    const f = unzipSync(await slidesCodec.encode('pptx', démonstration(), 'Essai'));
    const types = strFromU8(f['[Content_Types].xml']);
    for (const nom of Object.keys(f).filter((n) => n.endsWith('.rels'))) {
      const dossier = nom.replace(/_rels\/[^/]+$/, '');
      const relations = [...new DOMParser().parseFromString(strFromU8(f[nom]), 'application/xml').getElementsByTagName('Relationship')];
      expect(new Set(relations.map((r) => r.getAttribute('Id'))).size, nom).toBe(relations.length);
      for (const r of relations) if (r.getAttribute('TargetMode') !== 'External') {
        const cible = decodeURI(new URL(r.getAttribute('Target')!, `http://x/${dossier}`).pathname.slice(1));
        expect(f[cible], `${nom} → ${cible}`).toBeDefined();
        expect(types.includes(`/${cible}"`) || types.includes(`Extension="${cible.split('.').pop()}"`), cible).toBe(true);
      }
    }
    expect(strFromU8(f['ppt/slides/slide1.xml'])).toContain('<p:ph type="ctrTitle"');
    expect(strFromU8(f['ppt/slides/slide4.xml'])).toContain('<a:tbl>');
    expect(Object.keys(f).filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))).toHaveLength(2);
    expect(Object.keys(f).some((n) => /^ppt\/embeddings\/.*\.xlsx$/.test(n))).toBe(true);
  });

  it('protège les caractères spéciaux et les liens', async () => {
    const doc = documentVide();
    const d = nouvelleDiapo('blank', doc);
    const z = zoneDeTexte(0, 0, 400, 60, 'Bilan <2026> & "suite"\u0001');
    z.link = 'https://exemple.fr/?a=1&b=2';
    d.objects = [z, ligne('straightConnector1', 10, 10, 100, 50, { tail: { type: 'triangle' } })];
    doc.slides = [d];
    const { doc: lu } = await slidesCodec.decode('x.pptx', await slidesCodec.encode('pptx', doc, '<x> & "y"'));
    expect(texteDe((lu.slides[0].objects[0] as ShapeObject).text)).toBe('Bilan <2026> & "suite"');
    expect(lu.slides[0].objects[0].link).toBe('https://exemple.fr/?a=1&b=2');
    expect(lu.slides[0].objects[1]).toMatchObject({ shape: 'straightConnector1', stroke: { tail: { type: 'triangle' } } });
  });
});

describe('lecture de fichiers étrangers', () => {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relations = (...r: [string, string, string, string?][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.map(([id, type, cible, mode]) => `<Relationship Id="${id}" Type="${O}/${type}" Target="${cible}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;
  /** Le plus petit .pptx possible, avec un masque qui donne taille et place au titre. */
  const minuscule = (formes: string, plus: Record<string, string> = {}, rels = ''): Uint8Array => {
    const fichiers: Record<string, string> = {
      '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      '_rels/.rels': relations(['r1', 'officeDocument', 'ppt/presentation.xml']),
      'ppt/presentation.xml': `<p:presentation ${A}><p:sldIdLst><p:sldId id="256" r:id="r1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': relations(['r1', 'slide', 'slides/slide1.xml'], ['r2', 'slideMaster', 'slideMasters/slideMaster1.xml']),
      'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${A}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="476250"/><a:ext cx="9525000" cy="952500"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p/></p:txBody></p:sp></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4000" b="1"/></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`,
      'ppt/slideMasters/_rels/slideMaster1.xml.rels': relations(['r1', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
      'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${A} type="titleOnly"><p:cSld name="Titre seul"><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp></p:spTree></p:cSld></p:sldLayout>`,
      'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relations(['r1', 'slideMaster', '../slideMasters/slideMaster1.xml']),
      'ppt/slides/slide1.xml': `<p:sld ${A}><p:cSld><p:spTree>${formes}</p:spTree></p:cSld></p:sld>`,
      'ppt/slides/_rels/slide1.xml.rels': rels || relations(['r1', 'slideLayout', '../slideLayouts/slideLayout1.xml']),
      ...plus,
    };
    return zipSync(Object.fromEntries(Object.entries(fichiers).map(([n, t]) => [n, strToU8(t)])));
  };
  const titre = (texte: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${texte}</a:t></a:r></a:p></p:txBody></p:sp>`;

  it('un titre sans place ni style les prend dans son masque', async () => {
    const { doc } = await slidesCodec.decode('x.pptx', minuscule(titre('Bonjour')));
    const o = doc.slides[0].objects[0] as ShapeObject;
    expect(o).toMatchObject({ x: 100, y: 50, w: 1000, h: 100, ph: { type: 'title' } });
    const place = doc.layouts.find((l) => l.id === doc.slides[0].layout)!.places[0];
    expect(place.text.levels![0]).toMatchObject({ size: 40, bold: true, align: 'center' });
  });

  it('ne suit ni les liens dangereux ni les images extérieures', async () => {
    const formes = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="F"><a:hlinkClick r:id="r8"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp><p:pic><p:nvPicPr><p:cNvPr id="4" name="I"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:link="r9"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr></p:pic>`;
    const { doc, warnings } = await slidesCodec.decode('x.pptx', minuscule(formes, {}, relations(['r1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['r8', 'hyperlink', 'javascript:alert(1)', 'External'], ['r9', 'image', 'file:///etc/passwd', 'External'])));
    expect(doc.slides[0].objects.some((o) => o.link)).toBe(false);
    expect(JSON.stringify(doc)).not.toMatch(/javascript|passwd/);
    expect(warnings.join(' ')).toMatch(/image/i);
  });

  it('garde les signes des polices de dessins sous forme de vrais caractères', async () => {
    const { doc } = await slidesCodec.decode('x.pptx', minuscule(`<p:sp><p:nvSpPr><p:cNvPr id="3" name="F"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr><a:sym typeface="Wingdings"/></a:rPr><a:t>A \uf0e0 B</a:t></a:r></a:p></p:txBody></p:sp>`));
    expect(texteDe((doc.slides[0].objects[0] as ShapeObject).text)).toBe('A → B');
  });

  it('refuse clairement un fichier abîmé, vide ou protégé', async () => {
    await expect(slidesCodec.decode('x.pptx', zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow(FormatError);
    await expect(slidesCodec.decode('x.odp', zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow(FormatError);
    await expect(slidesCodec.decode('x.pptx', minuscule(titre('x')).slice(0, 900))).rejects.toThrow(FormatError);
    await expect(slidesCodec.decode('x.fodp', strToU8('<office:document'))).rejects.toThrow(FormatError);
  });

  it('un XML hostile ne fait ni planter ni attendre', async () => {
    const profond = '<p:grpSp><p:grpSpPr/>'.repeat(300) + '</p:grpSp>'.repeat(300);
    const { doc } = await slidesCodec.decode('x.pptx', minuscule(profond + titre('Fin')));
    expect(doc.slides[0].objects.map((o) => o.type)).toContain('shape');
    const énorme = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="99" cy="99"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblGrid><a:gridCol w="1"/><a:gridCol w="x"/></a:tblGrid><a:tr h="-9"><a:tc gridSpan="99999999" rowSpan="99999999"><a:txBody><a:bodyPr/><a:p/></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const { doc: d2 } = await slidesCodec.decode('x.pptx', minuscule(énorme));
    const t = d2.slides[0].objects[0] as TableObject;
    expect(t.rows[0].cells).toHaveLength(2);
  });
});

it('toutes les formes gardent leur nom ; en odp, un trait reste un trait', async () => {
  const { FORMES } = await import('../../../src/shared/formes');
  const doc = documentVide();
  const d = nouvelleDiapo('blank', doc);
  d.objects = FORMES.map((f, i) => forme(f.id, (i % 20) * 45, Math.floor(i / 20) * 45, 40, 40));
  doc.slides = [d];
  const relu = async (kind: 'pptx' | 'odp') => (await slidesCodec.decode(`x.${kind}`, await slidesCodec.encode(kind, doc, 'Formes'))).doc.slides[0].objects as ShapeObject[];
  expect((await relu('pptx')).map((o) => o.shape)).toEqual(FORMES.map((f) => f.id));
  (await relu('odp')).forEach((o, i) => (estLigne(FORMES[i].id) ? expect(estLigne(o.shape) || !!o.path, FORMES[i].id).toBe(true) : expect(o.shape).toBe(FORMES[i].id)));
});
