import type { Editor } from '@tiptap/core';
import type { Notice } from '../document-controller';

/** Coupe un texte en phrases : les voix du système s'arrêtent sur les textes trop longs. */
export function phrases(texte: string): { de: number; à: number }[] {
  const sortie: { de: number; à: number }[] = [];
  const motif = /[^.!?…\n]*(?:[.!?…]+(?=\s|$|[»"”])[»"”\s]*|\n|$)/g;
  for (let m = motif.exec(texte); m && m[0]; m = motif.exec(texte)) {
    const début = m.index + (m[0].length - m[0].trimStart().length);
    const fin = m.index + m[0].trimEnd().length;
    if (fin > début && /[\p{L}\p{N}]/u.test(m[0])) sortie.push({ de: début, à: fin });
  }
  return sortie;
}

/** La lecture à voix haute, phrase par phrase, avec la voix du système. */
export class Lecture {
  private file: { de: number; à: number; texte: string }[] = [];
  private jeton = 0;
  constructor(private éditeur: Editor, private notify: (n: Notice) => void, private surChangement: () => void) {}
  get active(): boolean { return this.file.length > 0; }

  basculer(): void {
    if (this.active) this.arrêter();
    else void this.lire();
  }
  arrêter(): void {
    if (!this.active) return;
    this.jeton++;
    this.file = [];
    speechSynthesis.cancel();
    this.surChangement();
  }

  private async voix(): Promise<SpeechSynthesisVoice[]> {
    const déjà = speechSynthesis.getVoices();
    if (déjà.length) return déjà;
    // La liste des voix arrive un peu après la première demande.
    return new Promise((fini) => {
      const répondre = () => { clearTimeout(minuterie); fini(speechSynthesis.getVoices()); };
      const minuterie = setTimeout(répondre, 1200);
      speechSynthesis.addEventListener('voiceschanged', répondre, { once: true });
    });
  }

  private async lire(): Promise<void> {
    const jeton = ++this.jeton;
    const voix = typeof speechSynthesis === 'undefined' ? [] : await this.voix();
    if (jeton !== this.jeton) return;
    if (!voix.length) return this.notify({ kind: 'info', text: "Aucune voix n'est installée sur cet ordinateur : la lecture à voix haute n'est pas possible." });
    const { from, to, empty } = this.éditeur.state.selection;
    const fin = empty ? this.éditeur.state.doc.content.size : to;
    this.éditeur.state.doc.nodesBetween(from, fin, (n, pos) => {
      if (!n.isTextblock) return true;
      const texte = n.textBetween(0, n.content.size, undefined, ' ');
      for (const p of phrases(texte)) {
        const [de, à] = [pos + 1 + p.de, pos + 1 + p.à];
        if (à > from && de < fin) this.file.push({ de, à, texte: texte.slice(p.de, p.à) });
      }
      return false;
    });
    if (!this.file.length) return this.notify({ kind: 'info', text: "Il n'y a rien à lire après le curseur." });
    const française = voix.find((v) => v.lang.toLowerCase().startsWith('fr'));
    this.surChangement();
    const suivante = () => {
      if (jeton !== this.jeton) return;
      const phrase = this.file[0];
      if (!phrase) return this.surChangement();
      const taille = this.éditeur.state.doc.content.size;
      if (phrase.à <= taille) this.éditeur.chain().setTextSelection({ from: phrase.de, to: phrase.à }).scrollIntoView().run();
      const annonce = new SpeechSynthesisUtterance(phrase.texte);
      annonce.lang = 'fr-FR';
      if (française) annonce.voice = française;
      annonce.onend = () => { if (jeton === this.jeton) { this.file.shift(); suivante(); } };
      annonce.onerror = () => { if (jeton === this.jeton) { this.arrêter(); this.notify({ kind: 'warning', text: 'La voix du système a cessé de répondre.' }); } };
      speechSynthesis.speak(annonce);
    };
    suivante();
  }
}
