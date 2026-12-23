import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, Baseline, BetweenHorizontalStart, BetweenVerticalStart, Bold, Columns3, Eraser, Film, Italic, PaintBucket, Palette, Rows3 } from 'lucide';
import type { NumberFormat } from '../../formats/sheet/model';
import type { MenuAction } from '../../shared/bridge';
import { fr } from '../fr';
import type { DéfBouton, Icône, Onglet } from '../ui/ruban';
import { ouvrirThèmes } from '../ui/theme-dialog';
import type { Grille } from './grid';

const FORMATS: [NumberFormat, string][] = [
  ['general', fr.sheet.toolbar.formatGeneral],
  ['int', fr.sheet.toolbar.formatInt],
  ['dec2', fr.sheet.toolbar.formatDec2],
  ['percent', fr.sheet.toolbar.formatPercent],
  ['eur', fr.sheet.toolbar.formatEur],
];

/** Les onglets du ruban du tableur. */
export function ongletsTableur(grille: () => Grille, faire: (action: MenuAction) => void): Onglet[] {
  const t = fr.sheet.toolbar;
  const bouton = (action: MenuAction, icône: Icône, titre: string, actif?: () => boolean, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, action, actif, faire: () => faire(action), ...plus });
  const avec = (action: MenuAction, icône: Icône, titre: string, libellé: string): DéfBouton => bouton(action, icône, titre, undefined, { libellé });
  return [
    {
      id: 'accueil',
      titre: 'Accueil',
      groupes: [
        {
          titre: 'Police',
          icône: Bold,
          contenu: [
            {
              rangées: [
                [bouton('format:bold', Bold, t.bold, () => grille().estGras()), bouton('format:italic', Italic, t.italic, () => grille().estItalique())],
                [
                  { type: 'couleur', icône: Baseline, titre: t.textColor, classe: 'tb-text-color', aucune: t.noColor, courante: () => grille().styleActif().c ?? null, appliquer: (c) => grille().colorerTexte(c) },
                  { type: 'couleur', icône: PaintBucket, titre: t.fillColor, classe: 'tb-fill-color', aucune: t.noColor, courante: () => grille().styleActif().f ?? null, appliquer: (c) => grille().colorerFond(c) },
                ],
              ],
            },
          ],
        },
        {
          titre: 'Alignement',
          contenu: [
            bouton('format:align-left', AlignLeft, t.alignLeft, () => grille().styleActif().a === 'left'),
            bouton('format:align-center', AlignCenter, t.alignCenter, () => grille().styleActif().a === 'center'),
            bouton('format:align-right', AlignRight, t.alignRight, () => grille().styleActif().a === 'right'),
          ],
        },
        {
          titre: 'Nombre',
          contenu: [
            {
              type: 'liste',
              titre: t.format,
              classe: 'sh-format',
              options: () => FORMATS.map(([valeur, libellé]) => ({ valeur, libellé })),
              valeur: () => grille().styleActif().n ?? 'general',
              choisir: (v) => {
                grille().formater(v as NumberFormat);
                grille().focaliser();
              },
            },
          ],
        },
        {
          titre: 'Cellules',
          icône: Rows3,
          contenu: [
            {
              rangées: [
                [avec('sheet:insert-row', BetweenHorizontalStart, t.insertRow, 'Insérer une ligne'), avec('sheet:delete-row', Rows3, t.deleteRow, 'Supprimer la ligne')],
                [avec('sheet:insert-col', BetweenVerticalStart, t.insertCol, 'Insérer une colonne'), avec('sheet:delete-col', Columns3, t.deleteCol, 'Supprimer la colonne')],
              ],
            },
          ],
        },
        {
          titre: 'Édition',
          icône: Eraser,
          contenu: [{ rangées: [[avec('sheet:clear', Eraser, t.clear, 'Effacer')], [{ titre: t.fillDown, libellé: 'Recopier en bas', icône: ArrowDownToLine, action: 'sheet:fill-down', faire: () => grille().recopierVersLeBas() }]] }],
        },
      ],
    },
    { id: 'insertion', titre: 'Insertion', groupes: [{ titre: 'Illustrations', contenu: [bouton('sheet:insert-media', Film, t.media, () => grille().médiaActif() !== undefined, { grand: true, libellé: 'Son ou vidéo' })] }] },
    { id: 'affichage', titre: 'Affichage', groupes: [{ titre: 'Apparence', contenu: [{ titre: 'Choisir un thème', libellé: 'Thèmes', icône: Palette, grand: true, faire: () => void ouvrirThèmes() }] }] },
  ];
}
