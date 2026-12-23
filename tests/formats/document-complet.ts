import type { JSONContent } from '@tiptap/core';

/** Un carré bleu de 8 × 8 pixels. */
export const PNG_BLEU = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGMwSDiAFTEMLQkArqhUAWE/S98AAAAASUVORK5CYII=';

const t = (text: string, ...marks: NonNullable<JSONContent['marks']>): JSONContent => ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (attrs: Record<string, unknown> | null, ...content: JSONContent[]): JSONContent => ({ type: 'paragraph', ...(attrs ? { attrs } : {}), ...(content.length ? { content } : {}) });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });
const quand = '2026-12-01T10:00:00Z';

/** Un document qui emploie tout ce que la version 2 sait faire : il sert à vérifier chaque format, à l'aller et au retour. */
export const documentComplet: JSONContent = {
  type: 'doc',
  attrs: {
    page: { largeur: 210, hauteur: 297, marges: { haut: 30, droite: 20, bas: 25, gauche: 20 }, entete: { gauche: 'Mon rapport', centre: '', droite: '{date}' }, pied: { gauche: '', centre: 'Page {page} sur {pages}', droite: '' }, premiereDifferente: true, premierNumero: 1, filigrane: 'BROUILLON', fond: null, bordure: false },
    styles: { normal: { police: 'Georgia', taille: 11, interligne: 1.25, apres: 6 }, titre1: { couleur: '#1f3763', taille: 20 }, encadre: { nom: 'Encadré', gras: true, couleur: '#7a1f1f', alignement: 'center' } },
    commentaires: { c0: { auteur: 'Camille', date: quand, texte: 'À vérifier', reponses: [{ auteur: 'Malo', date: quand, texte: 'C’est fait' }] } },
    suivi: false,
  },
  content: [
    p({ style: 'titre' }, t('Le document complet')),
    p({ style: 'soustitre' }, t('Tout ce que Text to One sait faire')),
    { type: 'sommaire', attrs: { titre: 'Sommaire', niveaux: 2 } },
    { type: 'heading', attrs: { level: 1 }, content: [t('Première partie')] },
    p(null, t('Un paragraphe avec une note'), { type: 'note', attrs: { texte: 'Le texte de la note.' } }, t(', un passage '), t('commenté', { type: 'commentaire', attrs: { id: 'c0' } }), t(', un '), t('ajout', { type: 'insertion', attrs: { auteur: 'Malo', date: quand } }), t(' et un '), t('retrait', { type: 'suppression', attrs: { auteur: 'Malo', date: quand } }), t('.')),
    p({ retrait: 10, premiere: 5, avant: 12, apres: 18, lineHeight: '1.5', textAlign: 'justify' }, t('Retraits et espaces réglés à la main. '.repeat(6))),
    p({ fond: '#fff2cc', bordure: 'cadre' }, t('Un paragraphe encadré sur fond jaune.')),
    p({ style: 'encadre' }, t('Un style créé par l’utilisateur')),
    p(null, t('capitales', { type: 'textStyle', attrs: { casse: 'petites-capitales' } }), t(' '), t('MAJ', { type: 'textStyle', attrs: { casse: 'majuscules' } }), t(' '), t('espacé', { type: 'textStyle', attrs: { espacement: 3 } }), t(' '), t('double', { type: 'underline', attrs: { forme: 'double' } }), t(' '), t('gras', { type: 'bold' }), t(' '), t('rouge', { type: 'textStyle', attrs: { color: '#C00000', fontFamily: 'Arial', fontSize: '16pt' } }), t(' x'), t('2', { type: 'superscript' }), t(' '), t('surligné', { type: 'highlight', attrs: { color: '#FFFF00' } }), t(' '), t('lien', { type: 'link', attrs: { href: 'https://exemple.fr/' } })),
    { type: 'orderedList', attrs: { type: 'a' }, content: [li(p(null, t('lettre a'))), li(p(null, t('lettre b')), { type: 'orderedList', attrs: { type: 'i' }, content: [li(p(null, t('romain')))] })] },
    { type: 'orderedList', attrs: { start: 5 }, content: [li(p(null, t('cinq'))), li(p(null, t('six')))] },
    { type: 'bulletList', attrs: { puce: 'tiret' }, content: [li(p(null, t('tiret')))] },
    { type: 'bulletList', content: [li(p(null, t('rond')), { type: 'bulletList', content: [li(p(null, t('cercle')))] })] },
    { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p(null, t('fait'))] }, { type: 'taskItem', attrs: { checked: false }, content: [p(null, t('à faire'))] }] },
    { type: 'blockquote', content: [p(null, t('Une citation'))] },
    { type: 'heading', attrs: { level: 2 }, content: [t('Tableaux')] },
    { type: 'table', content: [
      { type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 2, rowspan: 1, colwidth: [120, 200] }, content: [p(null, t('En-tête'))] }, { type: 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: [160] }, content: [p(null, t('H3'))] }] },
      { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 2, colwidth: [120], fond: '#dbe5f1', vertical: 'middle' }, content: [p(null, t('A'))] }, { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [200] }, content: [p(null, t('B'))] }, { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [160] }, content: [p({ textAlign: 'right' }, t('C'))] }] },
      { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [200] }, content: [p(null, t('D'))] }, { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [160] }, content: [p(null, t('E'))] }] },
    ] },
    { type: 'table', attrs: { bordures: 'aucune' }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content: [p(null, t('sans'))] }, { type: 'tableCell', attrs: { colspan: 1, rowspan: 1 }, content: [p(null, t('bordure'))] }] }] },
    { type: 'zoneTexte', attrs: { habillage: 'droite', largeur: 40, fond: '#eeeeee', bordure: '#333333' }, content: [p(null, t('Un encadré à droite'))] },
    p(null, t('Le texte passe autour de l’encadré. '.repeat(8))),
    { type: 'colonnes', attrs: { nombre: 2, filet: true }, content: [p(null, t('Du texte en deux colonnes. '.repeat(20)))] },
    p(null, { type: 'image', attrs: { src: PNG_BLEU, alt: 'carré', width: 60, height: 60, habillage: 'gauche' } }, t('Une image à gauche. '), { type: 'mathInline', attrs: { latex: 'x^{2}' } }),
    { type: 'pageBreak' },
    { type: 'heading', attrs: { level: 1 }, content: [t('Seconde partie')] },
    p(null, t('Fin.')),
  ],
};

/** Retire ce que l'éditeur sous-entend (valeurs nulles, attributs vides), pour comparer deux documents. */
export function simplifier(n: JSONContent): JSONContent {
  const attrs = Object.fromEntries(Object.entries(n.attrs ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  return {
    type: n.type,
    ...(Object.keys(attrs).length ? { attrs } : {}),
    ...(n.text !== undefined ? { text: n.text } : {}),
    ...(n.marks?.length ? { marks: [...n.marks].map((m) => ({ type: m.type, ...(m.attrs ? { attrs: Object.fromEntries(Object.entries(m.attrs).filter(([, v]) => v !== null && v !== '')) } : {}) })).sort((a, b) => a.type.localeCompare(b.type)) } : {}),
    ...(n.content ? { content: n.content.map(simplifier) } : {}),
  };
}
