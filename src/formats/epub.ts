import type { JSONContent } from '@tiptap/core';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { FormatError } from './errors';
import { importerHtml } from './html-import';
import { bytesToDataUrl, dataUrlToBytes, extForMime, mimeForExt } from './images';
import { enDocument } from './listes';
import { enPageWeb, pourLecture } from './page-web';
import { PROTÉGÉ, résoudre } from './ooxml/paquet';
import { analyserXml, attr, descendants, premier, échapper } from './xml';

const INVALIDE = "Ce fichier n'est pas un livre EPUB valide.";
const TAILLE_MAX_PARTIE = 200 * 1024 * 1024;

/** Lit un livre EPUB : ses chapitres à la suite, séparés par des sauts de page. */
export function importerEpub(octets: Uint8Array): { doc: JSONContent; warnings: string[] } {
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(octets, { filter: (f) => f.originalSize <= TAILLE_MAX_PARTIE });
  } catch {
    throw new FormatError(INVALIDE);
  }
  const conteneur = fichiers['META-INF/container.xml'];
  if (!conteneur) throw new FormatError(INVALIDE);
  const cheminOpf = attr(descendants(analyserXml(conteneur, INVALIDE), 'rootfile')[0], 'full-path') ?? '';
  if (!fichiers[cheminOpf]) throw new FormatError(INVALIDE);
  const opf = analyserXml(fichiers[cheminOpf], INVALIDE).documentElement;
  const parId = new Map(descendants(premier(opf, 'manifest'), 'item').map((i) => [attr(i, 'id') ?? '', résoudre(cheminOpf, decodeURIComponent(attr(i, 'href') ?? ''))]));
  const chapitres = descendants(premier(opf, 'spine'), 'itemref').map((r) => parId.get(attr(r, 'idref') ?? '') ?? '').filter((c) => fichiers[c]);
  if (!chapitres.length) throw new FormatError(INVALIDE);
  if (fichiers['META-INF/encryption.xml'] && !/idpf\.org\/2008\/embedding|adobe\.com\/pdf\/enc#RC/.test(strFromU8(fichiers['META-INF/encryption.xml']))) throw new FormatError(PROTÉGÉ.replace('un mot de passe', 'un verrou numérique').replace(/ Retire.*$/, ''));

  const blocs: JSONContent[] = [];
  const avertissements = new Set<string>();
  for (const chemin of chapitres) {
    // Les images d'un livre sont rangées à côté des chapitres ; celles d'une couverture sont souvent dans un SVG.
    const source = strFromU8(fichiers[chemin]).replace(/<svg\b[\s\S]*?<image\b[^>]*?(?:xlink:)?href="([^"]+)"[\s\S]*?<\/svg>/gi, '<img src="$1"/>').replace(/<(script|style|title)\b([^>]*)\/>/gi, '<$1$2></$1>');
    const { doc, warnings } = importerHtml(source, {
      image(adresse) {
        const cible = résoudre(chemin, decodeURIComponent(adresse.split('#')[0]));
        const mime = mimeForExt(cible.split('.').pop() ?? '');
        return fichiers[cible] && mime && mime !== 'image/svg+xml' ? bytesToDataUrl(fichiers[cible], mime) : null;
      },
    });
    warnings.forEach((w) => avertissements.add(w));
    const contenu = doc.content ?? [];
    if (!contenu.some((b) => b.type !== 'paragraph' || b.content?.length)) continue;
    if (blocs.length && contenu[0]?.type !== 'pageBreak') blocs.push({ type: 'pageBreak' });
    blocs.push(...contenu);
  }
  return { doc: enDocument(blocs), warnings: [...avertissements] };
}

const STYLE = 'body{font-family:serif;line-height:1.45;margin:0 4%}h1,h2,h3{line-height:1.2}img{max-width:100%;height:auto}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 6px}blockquote{margin:0 0 1em;padding-left:1em;border-left:3px solid #aaa}pre{white-space:pre-wrap}';

/** Écrit un livre EPUB 3 (avec la table des matières de l'EPUB 2 pour les vieilles liseuses) : un chapitre par « Titre 1 ». */
export function exporterEpub(doc: JSONContent, titre: string): Uint8Array {
  doc = pourLecture(doc);
  const chapitres: { titre: string; blocs: JSONContent[] }[] = [];
  const texteDe = (n: JSONContent): string => n.text ?? (n.content ?? []).map(texteDe).join('');
  for (const bloc of doc.content ?? []) {
    if (bloc.type === 'heading' && Number(bloc.attrs?.level) === 1) chapitres.push({ titre: texteDe(bloc).trim() || `Chapitre ${chapitres.length + 1}`, blocs: [bloc] });
    else {
      if (!chapitres.length) chapitres.push({ titre, blocs: [] });
      chapitres[chapitres.length - 1].blocs.push(bloc);
    }
  }
  if (!chapitres.length) chapitres.push({ titre, blocs: [{ type: 'paragraph' }] });

  const images = new Map<string, { nom: string; octets: Uint8Array; mime: string }>();
  let premièreNote = 1;
  // Combien de titres il y a jusqu'à la fin de chaque chapitre : le sommaire doit viser le bon fichier.
  const titresDe = (n: JSONContent): number => (n.type === 'heading' ? 1 : (n.content ?? []).reduce((s, c) => s + titresDe(c), 0));
  const jusquÀ = chapitres.map((_, i) => chapitres.slice(0, i + 1).reduce((s, c) => s + c.blocs.reduce((t, b) => t + titresDe(b), 0), 0));
  const porte = (n: JSONContent, nom: string): boolean => n.attrs?.ancre === nom || (n.content ?? []).some((x) => porte(x, nom));
  const adresseDeLAncre = (nom: string): string => {
    const k = chapitres.findIndex((c) => c.blocs.some((b) => porte(b, nom)));
    return k < 0 ? 'nav.xhtml' : `chapitre${k + 1}.xhtml#${nom}`;
  };
  const enXhtml = (c: { titre: string; blocs: JSONContent[] }): string => {
    const { page, notes } = enPageWeb(doc, c.blocs, { premièreNote, adresseDeLAncre, adresseDuTitre: (rang) => { const k = chapitres.findIndex((_, x) => rang <= jusquÀ[x]); return `chapitre${k + 1}.xhtml#titre-${rang - (jusquÀ[k - 1] ?? 0)}`; } });
    premièreNote = notes;
    for (const img of page.body.querySelectorAll('img')) {
      const src = img.getAttribute('src') ?? '';
      let image = images.get(src);
      const décodée = image ? null : dataUrlToBytes(src);
      if (décodée) images.set(src, (image = { nom: `images/image${images.size + 1}.${extForMime(décodée.mime)}`, octets: décodée.bytes, mime: décodée.mime }));
      if (image) img.setAttribute('src', image.nom);
      else img.remove();
      if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
    }
    for (const média of page.body.querySelectorAll('figure[data-media]')) média.replaceWith(Object.assign(page.createElement('p'), { textContent: `[${média.getAttribute('data-media') === 'video' ? 'vidéo' : 'audio'} : ${média.getAttribute('data-title') || 'sans titre'}]` }));
    for (const label of page.body.querySelectorAll('li[data-type="taskItem"] > label')) label.replaceWith(page.createTextNode((label.parentElement as HTMLElement).dataset.checked === 'true' ? '☑ ' : '☐ '));
    const sérialiseur = new XMLSerializer();
    const corps = Array.from(page.body.childNodes).map((n) => sérialiseur.serializeToString(n)).join('\n').replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, '');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr" xml:lang="fr">\n<head><title>${échapper(c.titre)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${corps}\n</body>\n</html>`;
  };
  const pages = chapitres.map((c, i) => ({ nom: `chapitre${i + 1}.xhtml`, titre: c.titre, source: enXhtml(c) }));
  const id = `urn:uuid:${crypto.randomUUID()}`;
  const date = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const nav = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="fr" xml:lang="fr"><head><title>Sommaire</title></head><body><nav epub:type="toc"><h1>Sommaire</h1><ol>${pages.map((p) => `<li><a href="${p.nom}">${échapper(p.titre)}</a></li>`).join('')}</ol></nav></body></html>`;
  const ncx = `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${échapper(titre)}</text></docTitle><navMap>${pages.map((p, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${échapper(p.titre)}</text></navLabel><content src="${p.nom}"/></navPoint>`).join('')}</navMap></ncx>`;
  const opf =
    `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="fr"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${échapper(titre)}</dc:title><dc:language>fr</dc:language><meta property="dcterms:modified">${date}</meta></metadata>` +
    `<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>` +
    pages.map((p, i) => `<item id="c${i + 1}" href="${p.nom}" media-type="application/xhtml+xml"${p.source.includes('<math') ? ' properties="mathml"' : ''}/>`).join('') +
    [...images.values()].map((x, i) => `<item id="i${i + 1}" href="${x.nom}" media-type="${x.mime}"/>`).join('') +
    `</manifest><spine toc="ncx">${pages.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('')}</spine></package>`;
  return zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'OEBPS/content.opf': strToU8(opf),
    'OEBPS/nav.xhtml': strToU8(nav),
    'OEBPS/toc.ncx': strToU8(ncx),
    'OEBPS/style.css': strToU8(STYLE),
    ...Object.fromEntries(pages.map((p) => [`OEBPS/${p.nom}`, strToU8(p.source)])),
    ...Object.fromEntries([...images.values()].map((i) => [`OEBPS/${i.nom}`, i.octets])),
  });
}
