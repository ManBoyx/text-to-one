import type { JSONContent } from '@tiptap/core';
import { genreDeAdresse } from '../shared/media';
import { nettoyerPage } from '../shared/mise-en-page';
import { cssDesStyles, nettoyerStyles } from '../shared/styles-texte';
import { entréesDuSommaire } from '../shared/toc';
import { enPageWeb, pourLecture } from './page-web';

type Noeud = JSONContent;

/** Ce qu'on écrit à la place d'un son ou d'une vidéo dans un format qui ne peut pas les porter. */
const repèreMédia = (n: Noeud): string => `[${genreDeAdresse(String(n.attrs?.src ?? '')) === 'video' ? 'vidéo' : 'audio'} : ${String(n.attrs?.title ?? '') || 'sans titre'}]`;

const enfants = (n: Noeud): Noeud[] => n.content ?? [];

/** Les notes rencontrées, dans l'ordre : elles sont écrites à la fin. */
let notes: string[] = [];
/** Le document en cours d'écriture : le sommaire a besoin de tous ses titres. */
let entier: Noeud = { type: 'doc' };

// ---------- Texte brut ----------

function texteEnLigne(n: Noeud): string {
  return enfants(n)
    .map((c) => {
      if (c.type === 'text') return c.text ?? '';
      if (c.type === 'hardBreak') return '\n';
      if (c.type === 'image') return '';
      if (c.type === 'mathInline') return String(c.attrs?.latex ?? '');
      if (c.type === 'note') return `[${notes.push(String(c.attrs?.texte ?? ''))}]`;
      return texteEnLigne(c);
    })
    .join('');
}

function élémentTexte(liste: Noeud, item: Noeud, index: number, retrait: string): string[] {
  const marque =
    liste.type === 'orderedList'
      ? `${Number(liste.attrs?.start ?? 1) + index}. `
      : liste.type === 'taskList'
        ? item.attrs?.checked ? '[x] ' : '[ ] '
        : '• ';
  const [premier, ...reste] = enfants(item);
  const tête = premier ? blocTexte(premier, '') : [''];
  const lignes = [retrait + marque + tête[0], ...tête.slice(1).map((l) => retrait + ' '.repeat(marque.length) + l)];
  for (const suite of reste) lignes.push(...blocTexte(suite, retrait + '  '));
  return lignes;
}

function blocTexte(n: Noeud, retrait: string): string[] {
  switch (n.type) {
    case 'paragraph':
    case 'heading':
    case 'codeBlock':
      return texteEnLigne(n).split('\n').map((ligne) => retrait + ligne);
    case 'blockquote':
      return enfants(n).flatMap((c) => blocTexte(c, retrait));
    case 'zoneTexte':
    case 'colonnes':
      return enfants(n).flatMap((c, i) => [...(i ? [''] : []), ...blocTexte(c, retrait)]);
    case 'sommaire':
      return [...(n.attrs?.titre ? [String(n.attrs.titre)] : []), ...entréesDuSommaire(entier, n).map((e) => `${'  '.repeat(e.niveau - 1)}${e.titre}`)];
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return enfants(n).flatMap((item, i) => élémentTexte(n, item, i, retrait));
    case 'mathBlock':
      return String(n.attrs?.latex ?? '').split('\n').map((ligne) => retrait + ligne);
    case 'media':
      return [retrait + repèreMédia(n)];
    case 'horizontalRule':
      return [`${retrait}---`];
    case 'pageBreak':
      return [''];
    case 'table':
      return enfants(n).map(
        (ligne) => retrait + enfants(ligne).map((cellule) => enfants(cellule).map(texteEnLigne).join(' ')).join('\t'),
      );
    default:
      return [];
  }
}

export function toPlainText(doc: Noeud): string {
  notes = [];
  entier = pourLecture(doc);
  const blocs = enfants(entier).map((b) => blocTexte(b, '').join('\n'));
  if (notes.length) blocs.push(notes.map((t, i) => `[${i + 1}] ${t}`).join('\n'));
  return blocs.length ? `${blocs.join('\n\n')}\n` : '';
}

// ---------- Markdown ----------

const échapperMd = (s: string): string => s.replace(/([\\`*_[\]])/g, '\\$1');

/** Met les marques autour du mot et laisse les espaces de bord à l'extérieur, sinon Markdown ne les comprend pas. */
function envelopper(texte: string, marque: string): string {
  const morceaux = /^(\s*)([\s\S]*?)(\s*)$/.exec(texte);
  if (!morceaux || !morceaux[2]) return texte;
  return `${morceaux[1]}${marque}${morceaux[2]}${marque}${morceaux[3]}`;
}

function mdTexte(n: Noeud): string {
  const marques = new Set((n.marks ?? []).map((m) => m.type));
  let sortie = marques.has('code') ? `\`${n.text ?? ''}\`` : échapperMd(n.text ?? '');
  if (!marques.has('code')) {
    if (marques.has('bold')) sortie = envelopper(sortie, '**');
    if (marques.has('italic')) sortie = envelopper(sortie, '*');
    if (marques.has('strike')) sortie = envelopper(sortie, '~~');
    for (const [marque, balise] of [['underline', 'u'], ['superscript', 'sup'], ['subscript', 'sub'], ['highlight', 'mark']]) if (marques.has(marque)) sortie = `<${balise}>${sortie}</${balise}>`;
  }
  const lien = (n.marks ?? []).find((m) => m.type === 'link');
  if (lien?.attrs?.href) sortie = `[${sortie}](${lien.attrs.href})`;
  return sortie;
}

function mdEnLigne(n: Noeud): string {
  return enfants(n)
    .map((c) => {
      if (c.type === 'text') return mdTexte(c);
      if (c.type === 'hardBreak') return '  \n';
      if (c.type === 'image') return `![${échapperMd(String(c.attrs?.alt ?? ''))}]()`;
      if (c.type === 'mathInline') return `$${String(c.attrs?.latex ?? '')}$`;
      if (c.type === 'note') return `[^${notes.push(String(c.attrs?.texte ?? ''))}]`;
      return mdEnLigne(c);
    })
    .join('');
}

function mdListe(liste: Noeud): string[] {
  const sortie: string[] = [];
  enfants(liste).forEach((item, i) => {
    const marque =
      liste.type === 'orderedList'
        ? `${Number(liste.attrs?.start ?? 1) + i}. `
        : liste.type === 'taskList'
          ? `- [${item.attrs?.checked ? 'x' : ' '}] `
          : '- ';
    const marge = ' '.repeat(liste.type === 'taskList' ? 2 : marque.length);
    const intérieur = enfants(item).flatMap((b, j) => (j === 0 ? mdBloc(b) : [...(b.type === 'paragraph' ? [''] : []), ...mdBloc(b)]));
    intérieur.forEach((ligne, k) => sortie.push(k === 0 ? marque + ligne : ligne ? marge + ligne : ''));
  });
  return sortie;
}

function mdTableau(table: Noeud): string[] {
  const lignes = enfants(table).map((ligne) =>
    enfants(ligne).map((cellule) => enfants(cellule).map(mdEnLigne).join('<br>').replace(/\|/g, '\\|')),
  );
  if (!lignes.length) return [];
  const largeur = Math.max(...lignes.map((l) => l.length));
  const écrire = (l: string[]) => `| ${Array.from({ length: largeur }, (_, i) => l[i] ?? '').join(' | ')} |`;
  return [écrire(lignes[0]), `| ${Array(largeur).fill('---').join(' | ')} |`, ...lignes.slice(1).map(écrire)];
}

/** L'ancre que GitHub et les autres donnent à un titre. */
const ancre = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

function mdBloc(n: Noeud): string[] {
  switch (n.type) {
    case 'heading':
      return [`${'#'.repeat(Math.min(6, Math.max(1, Number(n.attrs?.level ?? 1))))} ${mdEnLigne(n)}`];
    case 'paragraph':
      return [mdEnLigne(n)];
    case 'blockquote':
      return mdBlocs(enfants(n)).map((l) => (l ? `> ${l}` : '>'));
    case 'zoneTexte':
    case 'colonnes':
      return mdBlocs(enfants(n));
    case 'sommaire':
      return [...(n.attrs?.titre ? [`**${échapperMd(String(n.attrs.titre))}**`, ''] : []), ...entréesDuSommaire(entier, n).map((e) => `${'  '.repeat(e.niveau - 1)}- [${échapperMd(e.titre)}](#${ancre(e.titre)})`)];
    case 'codeBlock':
      return ['```' + String(n.attrs?.language ?? ''), ...enfants(n).map((c) => c.text ?? '').join('').split('\n'), '```'];
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return mdListe(n);
    case 'media':
      return [`*${échapperMd(repèreMédia(n))}*`];
    case 'mathBlock':
      return ['$$', ...String(n.attrs?.latex ?? '').split('\n'), '$$'];
    case 'horizontalRule':
      return ['---'];
    case 'pageBreak':
      return ['<!-- saut de page -->'];
    case 'table':
      return mdTableau(n);
    default:
      return [];
  }
}

function mdBlocs(noeuds: Noeud[]): string[] {
  return noeuds.flatMap((b, i) => (i ? ['', ...mdBloc(b)] : mdBloc(b)));
}

export function toMarkdown(doc: Noeud): string {
  notes = [];
  entier = pourLecture(doc);
  const lignes = mdBlocs(enfants(entier));
  notes.forEach((t, i) => lignes.push('', `[^${i + 1}]: ${échapperMd(t).replace(/\n/g, '\n    ')}`));
  return lignes.length ? `${lignes.join('\n')}\n` : '';
}

// ---------- Page HTML ----------

const STYLE_PAGE = `body{max-width:LARGEURmm;margin:2rem auto;padding:0 1rem;overflow-wrap:break-word}
table{border-collapse:collapse;margin:.4rem 0}td,th{border:1px solid #999;padding:4px 8px;vertical-align:top;font-weight:inherit;text-align:inherit}th{background:#f2f2f2}td p,th p,li p{margin:0}
table[data-bordures=aucune] :is(td,th){border:0}table[data-bordures=lignes] :is(td,th){border-width:1px 0}table[data-bordures=exterieures]{border:1px solid #999}table[data-bordures=exterieures] :is(td,th){border:0}
blockquote{border-left:3px solid #aaa;margin-left:0;padding-left:1rem}pre{background:#f3f3f3;padding:.6rem;overflow:auto}
img{max-width:100%}hr{border:0;border-top:1px solid #999}mark{color:inherit}
ul[data-type=taskList]{list-style:none;padding-left:0}li[data-type=taskItem]{display:flex;gap:.5rem}li[data-type=taskItem]>div{flex:1}input[type=checkbox]{pointer-events:none}
.zone-texte{padding:.4rem .7rem;box-sizing:border-box}[data-habillage=gauche]{float:left;margin:0 1rem .5rem 0}[data-habillage=droite]{float:right;margin:0 0 .5rem 1rem}[data-habillage=centre]{display:block;margin:.5rem auto}
nav ul{list-style:none;padding:0}nav a,.notes a,sup a{color:inherit;text-decoration:none}.titre-du-sommaire{font-weight:bold;font-size:1.2em}.notes{font-size:.85em;clear:both}
.page-break{break-after:page}@media print{body{max-width:none;margin:0;padding:0}}`;

const échapperHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toHtmlDocument(doc: Noeud, title: string): string {
  const { page } = enPageWeb(pourLecture(doc));
  const mise = nettoyerPage(doc.attrs?.page);
  const { gauche, droite, haut, bas } = mise.marges;
  const style = `${STYLE_PAGE.replace('LARGEUR', String(Math.round(mise.largeur - gauche - droite)))}\n@page{size:${mise.largeur}mm ${mise.hauteur}mm;margin:${haut}mm ${droite}mm ${bas}mm ${gauche}mm}\n${cssDesStyles(nettoyerStyles(doc.attrs?.styles), 'body')}${mise.fond ? `\nbody{background:${mise.fond}}` : ''}`;
  return `<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>${échapperHtml(title)}</title>\n<style>${style}</style>\n</head>\n<body>\n${page.body.innerHTML}\n</body>\n</html>\n`;
}
