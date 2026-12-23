import { Minus, Plus } from 'lucide';
import { fr } from '../fr';
import { el, icône } from './dom';

export interface Zoom {
  element: HTMLElement;
  readonly valeur: number;
  /** Change le zoom : un écart en points, une valeur exacte, ou « reset » pour 100 %. */
  changer(quoi: number | 'reset' | { exact: number }): void;
}

/** Le zoom de la barre d'état : moins, curseur, plus, et le pourcentage (un clic revient à 100 %). */
export function créerZoom(o: { min?: number; max?: number; départ?: number; appliquer: (pourcent: number) => void }): Zoom {
  const min = o.min ?? 50;
  const max = o.max ?? 200;
  let valeur = o.départ ?? 100;
  const element = el('div', 'status-zoom');
  const bouton = (classe: string, titre: string, contenu: Node): HTMLButtonElement => {
    const b = el('button', `tb-btn ${classe}`);
    b.type = 'button';
    b.title = titre;
    b.setAttribute('aria-label', titre);
    b.append(contenu);
    return b;
  };
  const moins = bouton('zoom-out', fr.status.zoomOut, icône(Minus, 14));
  const plus = bouton('zoom-in', fr.status.zoomIn, icône(Plus, 14));
  const curseur = el('input', 'zoom-curseur');
  curseur.type = 'range';
  curseur.min = String(min);
  curseur.max = String(max);
  curseur.step = '5';
  curseur.setAttribute('aria-label', 'Zoom');
  const libellé = el('button', 'zoom-label', '100 %');
  libellé.type = 'button';
  libellé.title = fr.status.zoomReset;
  const zoom: Zoom = {
    element,
    get valeur() {
      return valeur;
    },
    changer(quoi) {
      const cible = quoi === 'reset' ? 100 : typeof quoi === 'number' ? valeur + quoi : quoi.exact;
      valeur = Math.round(Math.min(max, Math.max(min, cible)));
      curseur.value = String(valeur);
      libellé.textContent = `${valeur} %`;
      o.appliquer(valeur);
    },
  };
  moins.addEventListener('click', () => zoom.changer(-10));
  plus.addEventListener('click', () => zoom.changer(10));
  curseur.addEventListener('input', () => zoom.changer({ exact: Number(curseur.value) }));
  libellé.addEventListener('click', () => zoom.changer('reset'));
  element.append(moins, curseur, plus, libellé);
  zoom.changer({ exact: valeur });
  return zoom;
}

/** Ctrl + molette sur le document : change le zoom. */
export function zoomerÀLaMolette(zone: HTMLElement, zoom: () => Zoom): void {
  zone.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoom().changer(e.deltaY < 0 ? 10 : -10);
    },
    { passive: false },
  );
}
