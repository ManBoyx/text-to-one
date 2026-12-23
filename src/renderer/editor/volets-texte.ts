import type { Editor } from '@tiptap/core';
import { Check, CornerDownRight, RotateCcw, Trash2, X } from 'lucide';
import { el, icône } from '../ui/dom';
import { créerVolet, type Volet } from '../ui/volet';
import { moteurDe } from './pages';
import { auteur, commentaireChoisi, listerCommentaires, listerRévisions, type CommentairePlacé, type Révision } from './relecture';

const bouton = (titre: string, i: Parameters<typeof icône>[0], faire: () => void): HTMLButtonElement => {
  const b = el('button', 'tb-btn');
  b.type = 'button';
  b.title = titre;
  b.setAttribute('aria-label', titre);
  b.append(icône(i, 15));
  b.addEventListener('click', (e) => { e.stopPropagation(); faire(); });
  return b;
};

const quand = (date: string): string => {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const jour = d.toDateString() === new Date().toDateString() ? "aujourd'hui" : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  return `${jour}, ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};

/** Le plan du document : ses titres, à gauche ; un clic y va. */
export function créerPlan(éditeur: Editor): Volet & { actualiser(): void } {
  const volet = créerVolet({ titre: 'Plan', classe: 'volet-plan', côté: 'gauche', surOuverture: () => actualiser() });
  let contenu = '';
  const actualiser = () => {
    if (!volet.ouvert) return;
    const titres = moteurDe(éditeur).titres();
    const tête = éditeur.state.selection.head;
    const courant = titres.findLastIndex((t) => t.pos <= tête);
    const clé = JSON.stringify(titres.map((t) => [t.texte, t.niveau, t.page]));
    if (clé !== contenu) {
      contenu = clé;
      const liste = el('ul', 'plan');
      for (const t of titres) {
        const b = el('button', `plan-titre niveau-${t.niveau}`);
        b.type = 'button';
        b.append(el('span', undefined, t.texte), el('span', 'plan-page', String(t.page)));
        const li = el('li');
        li.append(b);
        liste.append(li);
      }
      volet.corps.replaceChildren(titres.length ? liste : el('p', 'volet-vide', 'Les titres du document apparaîtront ici. Donne-leur un style : « Titre 1 », « Titre 2 »…'));
    }
    volet.corps.querySelectorAll<HTMLElement>('.plan-titre').forEach((b, i) => {
      b.dataset.pos = String(titres[i].pos);
      b.setAttribute('aria-current', String(i === courant));
    });
  };
  volet.corps.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.plan-titre');
    if (b) éditeur.chain().setTextSelection(Number(b.dataset.pos) + 1).focus().scrollIntoView().run();
  });
  return Object.assign(volet, { actualiser });
}

/** Les commentaires et les modifications suivies, dans l'ordre du texte. */
export function créerVoletRelecture(éditeur: Editor): Volet & { actualiser(): void } {
  const volet = créerVolet({ titre: 'Commentaires et modifications', classe: 'volet-relecture', surOuverture: () => actualiser(), surFermeture: () => { éditeur.commands.choisirCommentaire(null); } });
  let contenu = '';
  let réponseÀ: string | null = null;

  const aller = (de: number, à: number) => éditeur.chain().setTextSelection({ from: de, to: à }).scrollIntoView().run();
  const paquet = (qui: string, date: string, texte: string): HTMLElement => {
    const bloc = el('div', 'carte-message');
    const tête = el('p', 'carte-tête');
    tête.append(el('strong', undefined, qui || 'Sans nom'), el('span', undefined, quand(date)));
    bloc.append(tête, el('p', 'carte-texte', texte));
    return bloc;
  };
  const commentaire = (c: CommentairePlacé): HTMLElement => {
    const carte = el('article', `carte${c.resolu ? ' est-résolue' : ''}`);
    carte.dataset.commentaire = c.id;
    const actions = el('div', 'carte-actions');
    const changer = (f: (x: CommentairePlacé) => void) => éditeur.commands.modifierCommentaires((tous) => f(tous[c.id] as CommentairePlacé));
    actions.append(
      bouton(c.resolu ? 'Rouvrir' : 'Marquer comme réglé', c.resolu ? RotateCcw : Check, () => changer((x) => { x.resolu = !c.resolu; })),
      bouton('Supprimer le commentaire', Trash2, () => éditeur.commands.retirerCommentaire(c.id)),
    );
    carte.append(actions, el('p', 'carte-passage', c.passage.slice(0, 120)), paquet(c.auteur, c.date, c.texte));
    for (const r of c.reponses ?? []) carte.append(paquet(r.auteur, r.date, r.texte));
    if (!c.resolu) {
      const réponse = el('textarea', 'carte-réponse');
      réponse.rows = 1;
      réponse.placeholder = 'Répondre…';
      réponse.setAttribute('aria-label', 'Répondre au commentaire');
      const envoyer = () => {
        const texte = réponse.value.trim();
        réponseÀ = null;
        if (texte) changer((x) => { (x.reponses ??= []).push({ auteur: auteur(), date: new Date().toISOString().slice(0, 16), texte }); });
      };
      réponse.addEventListener('focus', () => { réponseÀ = c.id; });
      réponse.addEventListener('blur', envoyer);
      réponse.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); réponse.blur(); }
        if (e.key === 'Escape') { réponse.value = ''; réponse.blur(); }
      });
      carte.append(réponse);
    }
    carte.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('textarea, button')) return;
      éditeur.commands.choisirCommentaire(c.id);
      aller(c.de, c.à);
    });
    return carte;
  };
  const révision = (r: Révision): HTMLElement => {
    const carte = el('article', 'carte carte-révision');
    const actions = el('div', 'carte-actions');
    actions.append(
      bouton('Accepter', Check, () => éditeur.commands.trancher(true, r.de, r.à)),
      bouton('Refuser', X, () => éditeur.commands.trancher(false, r.de, r.à)),
    );
    carte.append(actions, paquet(r.auteur, r.date, ''));
    const texte = carte.querySelector('.carte-texte')!;
    texte.append(icône(CornerDownRight, 13), el('span', 'carte-genre', r.type === 'insertion' ? 'Ajout : ' : 'Suppression : '), el(r.type === 'insertion' ? 'ins' : 'del', undefined, r.texte.slice(0, 200)));
    carte.addEventListener('click', () => aller(r.de, r.à));
    return carte;
  };

  const actualiser = () => {
    if (!volet.ouvert || réponseÀ) return;
    const { doc } = éditeur.state;
    const éléments = [...listerCommentaires(doc).map((c) => ({ de: c.de, clé: c, faire: () => commentaire(c) })), ...listerRévisions(doc).map((r) => ({ de: r.de, clé: r, faire: () => révision(r) }))].sort((a, b) => a.de - b.de);
    const clé = JSON.stringify(éléments.map((e) => e.clé));
    if (clé !== contenu) {
      contenu = clé;
      volet.corps.replaceChildren(...(éléments.length ? éléments.map((e) => e.faire()) : [el('p', 'volet-vide', 'Aucun commentaire, aucune modification suivie. Sélectionne du texte puis choisis « Commenter ».')]));
    }
    const choisi = commentaireChoisi(éditeur);
    for (const c of volet.corps.querySelectorAll<HTMLElement>('.carte')) {
      const est = !!choisi && c.dataset.commentaire === choisi;
      if (est && !c.classList.contains('est-choisie')) c.scrollIntoView({ block: 'nearest' });
      c.classList.toggle('est-choisie', est);
    }
  };
  return Object.assign(volet, { actualiser });
}
