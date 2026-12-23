import { nouvelleDiapo, zoneDeTexte, type SlidesDoc } from '../formats/slides/model';
import { miniature } from '../renderer/slides/render';
import type { Modèle } from './index';

export function aperçuPrésentation(doc: SlidesDoc): HTMLElement {
  const cadre = document.createElement('div');
  cadre.className = 'aperçu aperçu-diapo';
  cadre.append(miniature(doc.slides[0], 168));
  return cadre;
}

const faire = (id: string, titre: string, catégorie: string, créer: () => SlidesDoc): Modèle => ({ id, app: 'slides', titre, catégorie, créer, aperçu: () => aperçuPrésentation(créer()) });

const modèles: Modèle[] = [
  faire('expose', 'Exposé', 'Études', () => {
    const titre = nouvelleDiapo('title');
    const plan = nouvelleDiapo('content');
    plan.objects = [zoneDeTexte(60, 40, 840, 90, 'Plan', { size: 42, bold: true }), zoneDeTexte(60, 150, 840, 340, '• Introduction\n• Première partie\n• Deuxième partie\n• Conclusion', { size: 30 })];
    return { slides: [titre, plan, nouvelleDiapo('content')] };
  }),
];

export default modèles;
