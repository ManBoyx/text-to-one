import type { Slide, SlidesDoc } from '../../formats/slides/model';
import type { Bridge, MenuAction } from '../../shared/bridge';
import type { Notice } from '../document-controller';
import type { Scène } from './scene';

/** Ce qu'une action a touché : la diapositive affichée, plusieurs, ou l'aspect de tous les textes (thème, taille). */
export type Étendue = 'diapo' | 'tout' | 'textes';

/** Ce que la session prête aux volets, aux fenêtres et au ruban. */
export interface Atelier {
  readonly doc: SlidesDoc;
  readonly diapo: Slide;
  readonly courante: number;
  readonly scène: Scène;
  readonly bridge: Bridge;
  /** Les diapositives choisies dans les vignettes, dans l'ordre ; toujours au moins la courante. */
  choisies(): number[];
  choisir(rangs: number[], courante?: number): void;
  aller(rang: number): void;
  /** Fait un changement, redessine et le garde dans l'historique. */
  changer(f: () => void, étendue?: Étendue): void;
  notifier(notice: Notice): void;
  faire(action: MenuAction): void;
}
