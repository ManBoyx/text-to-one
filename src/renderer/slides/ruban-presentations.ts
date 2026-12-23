import { AlignCenter, AlignLeft, AlignRight, Baseline, Bold, BringToFront, Circle, Copy, CopyPlus, Film, Image as IcôneImage, Italic, Layers, MoveDown, MoveUp, PaintBucket, Palette, Play, Plus, SendToBack, Square, Trash2, Type, Underline } from 'lucide';
import { aDuTexte, type Layout, type SlideObject, type TextStyle } from '../../formats/slides/model';
import type { MenuAction } from '../../shared/bridge';
import { fr } from '../fr';
import { TAILLES_DE_TEXTE, lireTaille } from '../ui/polices';
import type { DéfBouton, DéfCouleur, Icône, Onglet } from '../ui/ruban';
import { ouvrirThèmes } from '../ui/theme-dialog';

export interface AccèsPrésentation {
  objet(): SlideObject | null | undefined;
  styliser(patch: Partial<TextStyle>): void;
  modifier(f: (o: SlideObject) => void): void;
  fond(): string;
  changerFond(couleur: string): void;
  disposition(): Layout;
  choisirDisposition(l: Layout): void;
  rang(): { courante: number; total: number };
  faire(action: MenuAction): void;
}

/** Les onglets du ruban des présentations. */
export function ongletsPrésentation(a: AccèsPrésentation): Onglet[] {
  const t = fr.slides.toolbar;
  const style = (): TextStyle | null => {
    const o = a.objet();
    return o && aDuTexte(o) ? o.style : null;
  };
  const forme = () => {
    const o = a.objet();
    return o?.type === 'shape' ? o : null;
  };
  const bouton = (action: MenuAction, icône: Icône, titre: string, plus: Partial<DéfBouton> = {}): DéfBouton => ({ titre, icône, action, faire: () => a.faire(action), ...plus });
  const grand = (action: MenuAction, icône: Icône, titre: string, libellé: string, plus: Partial<DéfBouton> = {}): DéfBouton => bouton(action, icône, titre, { libellé, grand: true, ...plus });
  const surTexte = { disponible: () => !!style() };
  const surObjet = { disponible: () => !!a.objet() };
  const remplissage: DéfCouleur = { type: 'couleur', icône: PaintBucket, titre: t.fillColor, classe: 'tb-fill-color', aucune: t.noColor, courante: () => forme()?.fill ?? null, appliquer: (c) => a.modifier((o) => o.type === 'shape' && (o.fill = c)), disponible: () => !!forme() };
  const contour: DéfCouleur = {
    type: 'couleur', icône: Square, titre: t.strokeColor, classe: 'tb-stroke-color', aucune: t.noColor, courante: () => forme()?.stroke ?? null,
    appliquer: (c) => a.modifier((o) => o.type === 'shape' && ((o.stroke = c), (o.strokeWidth = o.strokeWidth || 2))), disponible: () => !!forme(),
  };
  return [
    {
      id: 'accueil',
      titre: 'Accueil',
      groupes: [
        {
          titre: 'Diapositives',
          icône: Plus,
          contenu: [
            grand('slides:new-slide', Plus, t.newSlide, 'Nouvelle'),
            {
              rangées: [
                [
                  {
                    type: 'liste', titre: t.layout, classe: 'sl-layout',
                    options: () => [{ valeur: 'content', libellé: t.layoutContent }, { valeur: 'title', libellé: t.layoutTitle }, { valeur: 'blank', libellé: t.layoutBlank }],
                    valeur: a.disposition, choisir: (v) => a.choisirDisposition(v as Layout),
                  },
                ],
                [
                  bouton('slides:duplicate-slide', CopyPlus, t.duplicateSlide),
                  bouton('slides:delete-slide', Trash2, t.deleteSlide),
                  bouton('slides:move-up', MoveUp, t.moveUp, { disponible: () => a.rang().courante > 0 }),
                  bouton('slides:move-down', MoveDown, t.moveDown, { disponible: () => a.rang().courante < a.rang().total - 1 }),
                ],
              ],
            },
          ],
        },
        {
          titre: 'Police',
          icône: Baseline,
          contenu: [
            {
              rangées: [
                [
                  {
                    type: 'liste', titre: t.size, classe: 'sl-size', options: () => TAILLES_DE_TEXTE.map((n) => ({ valeur: String(n), libellé: String(n) })),
                    valeur: () => String(style()?.size ?? 28), choisir: (v) => a.styliser({ size: Number(v) }), disponible: () => !!style(),
                    libre: (saisie) => {
                      const n = lireTaille(saisie);
                      return n === null ? null : String(n);
                    },
                  },
                  { type: 'couleur', icône: Baseline, titre: t.textColor, classe: 'tb-text-color', aucune: null, courante: () => style()?.color ?? null, appliquer: (c) => c && a.styliser({ color: c }), ...surTexte },
                ],
                [
                  bouton('format:bold', Bold, t.bold, { actif: () => !!style()?.bold, ...surTexte }),
                  bouton('format:italic', Italic, t.italic, { actif: () => !!style()?.italic, ...surTexte }),
                  bouton('format:underline', Underline, t.underline, { actif: () => !!style()?.underline, ...surTexte }),
                  bouton('format:align-left', AlignLeft, t.alignLeft, { actif: () => style()?.align === 'left', ...surTexte }),
                  bouton('format:align-center', AlignCenter, t.alignCenter, { actif: () => style()?.align === 'center', ...surTexte }),
                  bouton('format:align-right', AlignRight, t.alignRight, { actif: () => style()?.align === 'right', ...surTexte }),
                ],
              ],
            },
          ],
        },
        {
          titre: 'Dessin',
          icône: Layers,
          contenu: [
            {
              rangées: [
                [remplissage, contour],
                [bouton('slides:bring-front', BringToFront, t.bringFront, surObjet), bouton('slides:send-back', SendToBack, t.sendBack, surObjet), bouton('slides:duplicate-object', Copy, t.duplicateObject, surObjet), bouton('slides:delete-object', Trash2, t.deleteObject, surObjet)],
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'insertion',
      titre: 'Insertion',
      groupes: [
        { titre: 'Texte', contenu: [grand('slides:insert-text', Type, t.insertText, 'Zone de texte')] },
        { titre: 'Formes', contenu: [grand('slides:insert-rect', Square, t.insertRect, 'Rectangle'), grand('slides:insert-ellipse', Circle, t.insertEllipse, 'Ellipse')] },
        { titre: 'Médias', contenu: [grand('slides:insert-image', IcôneImage, t.insertImage, 'Image'), grand('slides:insert-media', Film, t.insertMedia, 'Son ou vidéo')] },
      ],
    },
    {
      id: 'conception',
      titre: 'Conception',
      groupes: [{ titre: 'Arrière-plan', contenu: [{ type: 'couleur', icône: Layers, titre: t.background, classe: 'tb-background', aucune: 'Blanc', courante: a.fond, appliquer: (c) => a.changerFond(c ?? '#ffffff') }] }],
    },
    { id: 'diaporama', titre: 'Diaporama', groupes: [{ titre: 'Démarrer', contenu: [grand('slides:present', Play, t.present, 'Présenter', { raccourci: 'F5' })] }] },
    { id: 'affichage', titre: 'Affichage', groupes: [{ titre: 'Apparence', contenu: [{ titre: 'Choisir un thème', libellé: 'Thèmes', icône: Palette, grand: true, faire: () => void ouvrirThèmes() }] }] },
  ];
}
