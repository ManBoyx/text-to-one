import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { el } from '../ui/dom';
import { moteurDe } from './pages';

/** Les poignées autour de l'image (ou de la zone de texte) choisie : on tire un coin pour changer sa taille. */
export function créerPoignées(éditeur: Editor, feuille: HTMLElement): { actualiser(): void } {
  const cadre = el('div', 'poignées');
  cadre.hidden = true;
  for (const coin of ['hg', 'hd', 'bg', 'bd', 'd', 'b', 'g', 'h']) {
    const p = el('span', `poignée poignée-${coin}`);
    p.dataset.coin = coin;
    cadre.append(p);
  }
  const taille = el('span', 'poignées-taille');
  cadre.append(taille);
  feuille.append(cadre);

  const cible = (): { pos: number; type: string; dom: HTMLElement } | null => {
    const s = éditeur.state.selection;
    if (s instanceof NodeSelection && (s.node.type.name === 'image' || s.node.type.name === 'zoneTexte')) {
      const dom = éditeur.view.nodeDOM(s.from) as HTMLElement | null;
      return dom ? { pos: s.from, type: s.node.type.name, dom } : null;
    }
    // Le curseur dans une zone de texte : on peut aussi la redimensionner.
    const { $from } = s;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name !== 'zoneTexte') continue;
      const dom = éditeur.view.nodeDOM($from.before(d)) as HTMLElement | null;
      return dom ? { pos: $from.before(d), type: 'zoneTexte', dom } : null;
    }
    return null;
  };
  const actualiser = () => {
    const c = éditeur.isEditable ? cible() : null;
    cadre.hidden = !c;
    if (!c) return;
    const z = moteurDe(éditeur).zoom;
    const [f, r] = [feuille.getBoundingClientRect(), c.dom.getBoundingClientRect()];
    Object.assign(cadre.style, { left: `${(r.left - f.left) / z}px`, top: `${(r.top - f.top) / z}px`, width: `${r.width / z}px`, height: `${r.height / z}px` });
    cadre.dataset.type = c.type;
  };

  cadre.addEventListener('pointerdown', (e) => {
    const coin = (e.target as HTMLElement).dataset.coin;
    const c = cible();
    if (!coin || !c || e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const poignée = e.target as HTMLElement;
    poignée.setPointerCapture(e.pointerId);
    const z = moteurDe(éditeur).zoom;
    const départ = c.dom.getBoundingClientRect();
    const [l0, h0] = [départ.width / z, départ.height / z];
    const parent = (c.dom.parentElement as HTMLElement).getBoundingClientRect().width / z;
    const largeurMax = (feuille.getBoundingClientRect().width / z);
    let [l, h] = [l0, h0];
    const bouger = (m: PointerEvent) => {
      const dx = ((m.clientX - e.clientX) / z) * (coin.includes('g') ? -1 : 1);
      const dy = ((m.clientY - e.clientY) / z) * (coin.includes('h') ? -1 : 1);
      if (coin.length === 2) {
        // Un coin garde les proportions, sauf avec Maj.
        const k = Math.max((l0 + dx) / l0, 24 / l0);
        [l, h] = m.shiftKey ? [l0 + dx, h0 + dy] : [l0 * k, h0 * k];
      } else if (/[gd]/.test(coin)) l = l0 + dx;
      else h = h0 + dy;
      [l, h] = [Math.min(largeurMax, Math.max(16, l)), Math.max(16, h)];
      if (coin.length === 2 && !m.shiftKey) h = (l * h0) / l0;
      Object.assign(cadre.style, { width: `${l}px`, height: `${h}px` });
      taille.textContent = `${((l * 2.54) / 96).toFixed(1).replace('.', ',')} × ${((h * 2.54) / 96).toFixed(1).replace('.', ',')} cm`;
      cadre.classList.add('est-tirée');
    };
    const finir = () => {
      poignée.removeEventListener('pointermove', bouger);
      cadre.classList.remove('est-tirée');
      if (Math.abs(l - l0) + Math.abs(h - h0) < 1) return;
      const { tr, doc } = éditeur.state;
      if (doc.nodeAt(c.pos)?.type.name !== c.type) return;
      if (c.type === 'image') tr.setNodeAttribute(c.pos, 'width', Math.round(l)).setNodeAttribute(c.pos, 'height', Math.round(h));
      else tr.setNodeAttribute(c.pos, 'largeur', Math.min(100, Math.max(10, Math.round((l / parent) * 100))));
      if (éditeur.state.selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, c.pos));
      éditeur.view.dispatch(tr);
      requestAnimationFrame(actualiser);
    };
    poignée.addEventListener('pointermove', bouger);
    poignée.addEventListener('pointerup', finir, { once: true });
    poignée.addEventListener('pointercancel', () => { poignée.removeEventListener('pointermove', bouger); cadre.classList.remove('est-tirée'); actualiser(); }, { once: true });
  });
  return { actualiser };
}
