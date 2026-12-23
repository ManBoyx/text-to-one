import { estFormule, type Classeur } from '../../formats/sheet/classeur';
import { catalogue } from '../../formats/sheet/fonctions';
import { références, surLeCode, tournerDollars } from '../../formats/sheet/formula';
import { MAX_COLS, MAX_ROWS, address, citerFeuille, écrireZone, normaliserRange, uneSeule, type Range } from '../../formats/sheet/model';
import { interpréter } from '../../formats/sheet/nombres';
import { respecte, validationDe } from '../../formats/sheet/regles';
import { couleurDeRang } from '../../shared/graphiques';
import { el } from '../ui/dom';
import { demander } from '../ui/formulaire';
import { familleDe } from '../ui/polices';
import type { Grille } from './grid';
import { enPixels, largeurDe, policeDe } from './mesure';

/** Une zone de texte dont les références de cellules prennent la couleur de leur cadre sur la grille. */
export class ChampDeFormule {
  readonly element = el('div', 'cf');
  readonly champ = el('textarea');
  private readonly miroir = el('div', 'cf-miroir');
  constructor(classe: string, étiquette: string) {
    this.champ.className = classe;
    this.champ.rows = 1;
    this.champ.spellcheck = false;
    this.champ.setAttribute('aria-label', étiquette);
    this.miroir.setAttribute('aria-hidden', 'true');
    this.element.append(this.miroir, this.champ);
    this.champ.addEventListener('scroll', () => { this.miroir.scrollTop = this.champ.scrollTop; });
  }
  get valeur(): string { return this.champ.value; }
  écrire(texte: string, curseur?: number): void {
    if (this.champ.value !== texte) this.champ.value = texte;
    if (curseur !== undefined) this.champ.setSelectionRange(curseur, curseur);
    this.colorer();
  }
  colorer(): void {
    const t = this.champ.value;
    const refs = références(t);
    this.element.classList.toggle('est-formule', refs.length > 0);
    if (!refs.length) { this.miroir.replaceChildren(); return; }
    const vues: string[] = [];
    const morceaux: (Node | string)[] = [];
    let fin = 0;
    for (const r of refs) {
      const nom = t.slice(r.début, r.fin).replace(/\$/g, '').toUpperCase();
      if (!vues.includes(nom)) vues.push(nom);
      const s = el('span', '', t.slice(r.début, r.fin));
      s.style.color = couleurDeRang(vues.indexOf(nom) % 8);
      morceaux.push(t.slice(fin, r.début), s);
      fin = r.fin;
    }
    this.miroir.replaceChildren(...morceaux, `${t.slice(fin)}\u200b`);
    this.miroir.scrollTop = this.champ.scrollTop;
  }
}

export interface RappelsSaisie {
  surChangement(): void;
  /** Une autre feuille est montrée pendant l'écriture d'une formule : y revenir avant d'écrire. */
  montrerFeuille(i: number): void;
  surMode(): void;
}

/** L'écriture dans une cellule, dans la grille ou dans la barre de formule. */
export class Saisie {
  readonly barre = new ChampDeFormule('sh-input', 'Contenu de la cellule : un nombre, du texte, ou une formule qui commence par =');
  private readonly cellule = new ChampDeFormule('sg-editor', 'Saisie dans la cellule');
  private readonly boîte = el('div', 'sg-saisie');
  private readonly aide = el('div', 'sh-suggestions');
  private lieu: { r: number; c: number; feuille: number } | null = null;
  /** En « frappe », les flèches changent de cellule ; en « modification », elles déplacent le curseur. */
  private mode: 'frappe' | 'modification' = 'frappe';
  private source: ChampDeFormule = this.barre;
  /** La référence posée au clic, tant qu'on n'a rien tapé après. */
  private pointée: { début: number; fin: number; ancre: Range; zone: Range } | null = null;
  private propositions: { texte: string; détail: string; fonction: boolean }[] = [];
  private choisie = 0;
  private refermée = false;
  private refus = false;

  constructor(private readonly c: Classeur, private readonly grille: () => Grille, private readonly rappels: RappelsSaisie) {
    this.boîte.append(this.cellule.element);
    this.boîte.hidden = true;
    this.aide.hidden = true;
    for (const champ of [this.barre, this.cellule]) {
      champ.champ.addEventListener('input', (e) => this.surFrappe(champ, e as InputEvent));
      champ.champ.addEventListener('keydown', (e) => this.surTouche(champ, e));
      champ.champ.addEventListener('focus', () => { if (!this.lieu) this.ouvrir('modification', this.barre); this.source = champ; });
      champ.champ.addEventListener('keyup', () => this.proposer());
      champ.champ.addEventListener('click', () => { this.pointée = null; this.proposer(); });
      champ.champ.addEventListener('blur', (e) => {
        // Quitter pour l'autre champ, la grille ou l'aide ne termine pas : ces cas se règlent eux-mêmes.
        const vers = e.relatedTarget as Node | null;
        if (!this.lieu || this.refus || vers === this.barre.champ || vers === this.cellule.champ || !document.hasFocus()) return;
        if (vers && this.grille().corps.contains(vers)) return;
        if (vers) this.terminer(true);
      });
    }
    document.body.append(this.aide);
  }
  dispose(): void { this.aide.remove(); }

  get active(): boolean { return this.lieu !== null; }
  get estFormule(): boolean { return this.active && this.source.valeur.startsWith('='); }
  get libellé(): string { return !this.lieu ? 'Prêt' : this.pointée ? 'Désigner' : this.mode === 'frappe' ? 'Saisie' : 'Modification'; }

  /** Montre le contenu de la cellule active dans la barre de formule. */
  refléter(): void {
    if (this.lieu) return;
    const { r, c } = this.grille().active;
    this.barre.écrire(this.c.saisie(r, c));
    this.barre.champ.scrollTop = 0;
  }

  commencer(texte?: string): void {
    if (this.lieu) return;
    this.ouvrir(texte === undefined ? 'modification' : 'frappe', this.cellule, texte);
  }
  private ouvrir(mode: 'frappe' | 'modification', source: ChampDeFormule, texte?: string): void {
    const g = this.grille();
    const { r, c } = g.active;
    this.lieu = { r, c, feuille: this.c.active };
    [this.mode, this.source, this.pointée, this.refermée] = [mode, source, null, false];
    const t = texte ?? this.c.saisie(r, c);
    g.copiée = null;
    this.placer();
    this.écrire(t, source === this.cellule ? t.length : undefined);
    if (source === this.cellule) this.cellule.champ.focus({ preventScroll: true });
    this.proposer();
    this.rappels.surMode();
  }
  /** La saisie se pose sur la cellule, avec sa police et ses couleurs ; elle s'élargit avec le texte. */
  private placer(): void {
    const g = this.grille();
    if (!this.lieu) { this.boîte.hidden = true; return; }
    if (this.c.active !== this.lieu.feuille) {
      // On désigne une cellule d'une autre feuille : la suite s'écrit dans la barre de formule.
      const { selectionStart, selectionEnd } = this.cellule.champ;
      this.boîte.hidden = true;
      if (this.source === this.cellule) {
        this.source = this.barre;
        this.barre.champ.focus({ preventScroll: true });
        this.barre.champ.setSelectionRange(selectionStart, selectionEnd);
      }
      return;
    }
    const { r, c } = this.lieu;
    if (!this.boîte.isConnected) g.vue.append(this.boîte);
    this.boîte.hidden = false;
    const b = g.dansLaVue(this.c.fusionDe(r, c) ?? { r1: r, c1: c, r2: r, c2: c });
    const s = this.c.style(r, c);
    const champ = this.cellule.champ;
    const [maxL, maxH] = [Math.max(b.l, g.vue.clientWidth - b.x - 20), Math.max(b.h, g.vue.clientHeight - b.y - 10)];
    this.boîte.style.cssText = `left:${b.x - 1}px;top:${b.y - 1}px;min-width:${b.l + 1}px;min-height:${b.h + 1}px;max-width:${maxL}px;max-height:${maxH}px;font:${s.i ? 'italic ' : ''}${s.b ? '700 ' : ''}${enPixels(s.t ?? this.c.taille)}px/1.22 ${familleDe(s.p ?? this.c.police)};color:${s.c ?? '#111'};background:${s.f ?? '#fff'};text-align:${s.a ?? 'left'};`;
    const plus = Math.max(...champ.value.split('\n').map((t) => largeurDe(t, policeDe(s, this.c)))) + 10;
    champ.style.width = `${s.w ? b.l - 3 : Math.min(maxL - 4, Math.max(b.l - 3, plus))}px`;
    champ.style.height = '0';
    champ.style.height = `${Math.min(maxH, Math.max(b.h - 3, champ.scrollHeight))}px`;
  }
  replacer(): void { if (this.lieu) this.placer(); }

  private écrire(t: string, curseur?: number): void {
    for (const champ of [this.barre, this.cellule]) champ.écrire(t, champ === this.source ? curseur : undefined);
    this.placer();
    this.repérer();
  }
  /** Entoure sur la grille les cellules citées par la formule. */
  private repérer(): void {
    const g = this.grille();
    const t = this.source.valeur;
    const vues: string[] = [];
    g.repères = !this.lieu ? [] : références(t).flatMap((r) => {
      const nom = t.slice(r.début, r.fin).replace(/\$/g, '').toUpperCase();
      if (!vues.includes(nom)) vues.push(nom);
      const feuille = r.feuille ?? this.c.feuilles[this.lieu!.feuille]?.nom;
      return feuille?.toLowerCase() === this.c.f.nom.toLowerCase() ? [{ zone: r.zone, rang: vues.indexOf(nom) }] : [];
    });
    g.placerSélection();
  }

  private surFrappe(champ: ChampDeFormule, e: InputEvent): void {
    this.source = champ;
    this.pointée = null;
    this.refermée = false;
    let t = champ.valeur;
    const fin = champ.champ.selectionStart ?? t.length;
    // Comme Excel, un texte déjà présent dans la colonne se complète tout seul.
    if (e.inputType === 'insertText' && fin === t.length && t && !/^[=+\-\d'"]/.test(t) && !t.includes('\n')) {
      const suite = this.déjàÉcrit(t);
      if (suite) {
        t += suite;
        this.écrire(t);
        champ.champ.setSelectionRange(fin, t.length);
        return;
      }
    }
    this.écrire(t, fin);
    this.proposer();
    this.rappels.surMode();
  }
  private déjàÉcrit(t: string): string | null {
    const { r, c } = this.lieu!;
    const f = this.c.feuilles[this.lieu!.feuille];
    const bas = t.toLowerCase();
    const trouvés = new Set<string>();
    for (const sens of [-1, 1]) for (let i = r + sens, n = 0; i >= 0 && i < MAX_ROWS && n < 1000; i += sens, n++) {
      const v = f.cellules.get(i * MAX_COLS + c);
      if (v === undefined) break;
      if (typeof v === 'string' && !v.startsWith('=') && v.length > t.length && v.toLowerCase().startsWith(bas) && !v.includes('\n')) trouvés.add(v);
    }
    return trouvés.size === 1 ? [...trouvés][0].slice(t.length) : null;
  }

  // ---------- Désigner des cellules ----------

  /** Vrai si une référence peut s'écrire là où est le curseur. */
  private peutDésigner(): boolean {
    if (!this.estFormule) return false;
    if (this.pointée) return true;
    const { value, selectionStart } = this.source.champ;
    const avant = value.slice(0, selectionStart ?? value.length);
    if ((avant.match(/"/g)?.length ?? 0) % 2) return false;
    return /[=+\-*/^&(;:<>{,]\s*$/.test(avant);
  }
  désigner(z: Range, début: boolean): boolean {
    if (!this.peutDésigner()) return false;
    const champ = this.source.champ;
    const [a, b] = this.pointée ? [this.pointée.début, this.pointée.fin] : [champ.selectionStart ?? champ.value.length, champ.selectionEnd ?? champ.value.length];
    const ailleurs = this.c.active !== this.lieu!.feuille;
    const m = uneSeule(z) ? this.c.fusionDe(z.r1, z.c1) : null;
    const ref = `${ailleurs ? `${citerFeuille(this.c.f.nom)}!` : ''}${m ? address(m.r1, m.c1) : écrireZone(z)}`;
    const t = champ.value.slice(0, a) + ref + champ.value.slice(b);
    this.pointée = { début: a, fin: a + ref.length, ancre: début ? z : (this.pointée?.ancre ?? z), zone: z };
    champ.focus({ preventScroll: true });
    this.écrire(t, a + ref.length);
    this.aide.hidden = true;
    this.rappels.surMode();
    return true;
  }
  /** Les flèches désignent aussi une cellule pendant qu'on tape une formule. */
  private désignerAuClavier(dr: number, dc: number, étendre: boolean): boolean {
    if (this.mode !== 'frappe' || !this.peutDésigner()) return false;
    const { r, c } = this.lieu!;
    const depuis = this.pointée?.zone ?? { r1: r, c1: c, r2: r, c2: c };
    const ancre = this.pointée?.ancre ?? depuis;
    const tête = { r: étendre && depuis.r1 < ancre.r1 ? depuis.r1 : depuis.r2, c: étendre && depuis.c1 < ancre.c1 ? depuis.c1 : depuis.c2 };
    const p = { r: Math.max(0, Math.min(MAX_ROWS - 1, tête.r + dr)), c: Math.max(0, Math.min(MAX_COLS - 1, tête.c + dc)) };
    const z = étendre ? normaliserRange(ancre.r1, ancre.c1, p.r, p.c) : normaliserRange(p.r, p.c, p.r, p.c);
    this.désigner(z, !étendre);
    if (étendre && this.pointée) this.pointée.ancre = ancre;
    this.grille().montrer(p);
    this.grille().programmer();
    return true;
  }

  // ---------- Clavier ----------

  private surTouche(champ: ChampDeFormule, e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.isComposing) return;
    const flèche = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!this.aide.hidden && this.propositions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.choisie = (this.choisie + (e.key === 'ArrowDown' ? 1 : -1) + this.propositions.length) % this.propositions.length; this.dessinerAide(); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.altKey)) { e.preventDefault(); this.accepter(this.choisie); return; }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!this.aide.hidden && this.propositions.length) { this.refermée = true; this.aide.hidden = true; return; }
      this.annuler();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.altKey) { this.insérer('\n'); return; }
      if (e.ctrlKey) { this.remplirSélection(); return; }
      if (this.terminer(true)) this.grille().avancer(e.shiftKey ? -1 : 1, 0);
      return;
    }
    if (e.key === 'Tab') { e.preventDefault(); if (this.terminer(true)) this.grille().avancer(0, e.shiftKey ? -1 : 1); return; }
    if (e.key === 'F2') { e.preventDefault(); this.mode = this.mode === 'frappe' ? 'modification' : 'frappe'; this.rappels.surMode(); return; }
    if (e.key === 'F4' && this.estFormule) {
      e.preventDefault();
      const r = tournerDollars(champ.valeur, champ.champ.selectionStart ?? 0);
      if (r) { this.pointée = null; this.écrire(r.formule, r.curseur); }
      return;
    }
    if (flèche && !e.ctrlKey && !e.altKey) {
      if (this.désignerAuClavier(...flèche, e.shiftKey)) { e.preventDefault(); return; }
      if (this.mode === 'frappe' && champ === this.cellule && !e.shiftKey) { e.preventDefault(); if (this.terminer(true)) this.grille().déplacer(...flèche); }
    }
  }
  insérer(texte: string, retour = 0): void {
    const champ = this.source.champ;
    const [a, b] = [champ.selectionStart ?? champ.value.length, champ.selectionEnd ?? champ.value.length];
    this.pointée = null;
    this.écrire(champ.value.slice(0, a) + texte + champ.value.slice(b), a + texte.length - retour);
    this.proposer();
  }

  // ---------- Fin ----------

  annuler(): void {
    this.fermer();
    this.refléter();
    this.grille().focaliser();
  }
  private fermer(): void {
    const l = this.lieu;
    this.lieu = null;
    this.pointée = null;
    this.boîte.hidden = true;
    this.aide.hidden = true;
    this.grille().repères = [];
    if (l && l.feuille !== this.c.active) this.rappels.montrerFeuille(l.feuille);
    this.grille().placerSélection();
    this.rappels.surMode();
  }
  /** Ferme les parenthèses oubliées, comme Excel. */
  private compléter(t: string): string {
    if (!estFormule(t)) return t;
    let n = 0;
    surLeCode(t, (x) => { for (const s of x) n += s === '(' ? 1 : s === ')' ? -1 : 0; return x; });
    return n > 0 && n < 20 ? t + ')'.repeat(n) : t;
  }
  /** Écrit la saisie dans la cellule. Faux si la cellule la refuse : la saisie reste ouverte. */
  terminer(valider: boolean): boolean {
    if (!this.lieu) return true;
    if (!valider) { this.annuler(); return true; }
    const { r, c, feuille } = this.lieu;
    const f = this.c.feuilles[feuille];
    const t = this.compléter(this.source.valeur);
    if (t === this.c.saisie(r, c, f)) { this.fermer(); this.refléter(); this.grille().focaliser(); return true; }
    this.c.saisir(r, c, t, f);
    const v = validationDe(f, r, c);
    if (v && t !== '' && !respecte(this.c, f, v, r, c)) {
      const message = v.erreur || (v.type === 'liste' ? 'Cette cellule n’accepte que les valeurs de sa liste.' : 'Cette valeur ne respecte pas la règle de la cellule.');
      this.refus = true;
      if (!v.souple) this.c.abandonner();
      void demander({ titre: v.souple ? 'Valeur inattendue' : 'Valeur refusée', texte: message, boutons: v.souple ? [{ id: 'garder', libellé: 'Garder quand même' }, { id: 'corriger', libellé: 'Corriger', principal: true }] : [{ id: 'annuler', libellé: 'Annuler' }, { id: 'corriger', libellé: 'Corriger', principal: true }] }).then((choix) => {
        this.refus = false;
        if (choix === 'garder') { this.fermer(); this.rappels.surChangement(); this.grille().focaliser(); return; }
        if (v.souple) this.c.abandonner();
        if (choix === 'corriger') { this.grille().actualiser(); this.placer(); this.source.champ.focus(); this.source.champ.select(); } else this.annuler();
      });
      return false;
    }
    this.fermer();
    this.rappels.surChangement();
    this.grille().focaliser();
    return true;
  }
  /** Ctrl+Entrée : la même saisie dans toute la sélection, formules décalées. */
  private remplirSélection(): void {
    const { r, c } = this.lieu!;
    const t = this.compléter(this.source.valeur);
    const zones = this.grille().zones.map((z) => this.c.borner(z));
    this.fermer();
    this.c.enBloc(() => {
      this.c.saisir(r, c, t);
      const v = this.c.contenu(r, c);
      for (const z of zones) for (let i = z.r1; i <= z.r2; i++) for (let k = z.c1; k <= z.c2; k++) if (i !== r || k !== c) { if (typeof v === 'string' && estFormule(v)) this.c.poser(i, k, this.c.copierCellule(v, i - r, k - c)); else this.c.saisir(i, k, t); }
    });
    this.rappels.surChangement();
    this.grille().focaliser();
  }

  // ---------- Aide aux fonctions ----------

  private proposer(): void {
    if (!this.estFormule || this.refermée) { this.aide.hidden = true; return; }
    const champ = this.source.champ;
    const avant = champ.value.slice(0, champ.selectionStart ?? champ.value.length);
    const mot = (avant.match(/"/g)?.length ?? 0) % 2 ? null : /(?:^|[^\wÀ-ÿ.!'$])([A-Za-zÀ-ÿ_][\wÀ-ÿ.]*)$/.exec(avant)?.[1];
    this.propositions = [];
    if (mot && !this.pointée) {
      const haut = mot.toUpperCase();
      this.propositions = [
        ...this.c.noms.filter((n) => n.nom.toUpperCase().startsWith(haut) && n.nom.toUpperCase() !== haut).map((n) => ({ texte: n.nom, détail: n.ref, fonction: false })),
        ...catalogue().filter((f) => f.nom.startsWith(haut)).map((f) => ({ texte: f.nom, détail: f.aide, fonction: true })),
      ].slice(0, 9);
      if (this.choisie >= this.propositions.length) this.choisie = 0;
    }
    this.dessinerAide();
  }
  private dessinerAide(): void {
    const ligne = (p: (typeof this.propositions)[number], i: number): HTMLElement => {
      const l = el('div', `sh-suggestion${i === this.choisie ? ' est-choisie' : ''}`);
      l.append(el('strong', '', p.texte), el('span', '', p.détail));
      l.addEventListener('mousedown', (e) => { e.preventDefault(); this.accepter(i); });
      return l;
    };
    const fiche = this.propositions.length ? null : this.fonctionCourante();
    this.aide.classList.toggle('est-fiche', !!fiche);
    if (fiche) {
      const f = catalogue().find((x) => x.nom === fiche.nom);
      if (!f?.aide) { this.aide.hidden = true; return; }
      const signature = el('div', 'sh-signature');
      const args = f.arguments.split(';');
      signature.append(`${f.nom}(`);
      args.forEach((a, i) => { if (i) signature.append(' ; '); signature.append(el(i === Math.min(fiche.rang, args.length - 1) ? 'strong' : 'span', '', a)); });
      signature.append(')');
      this.aide.replaceChildren(signature, el('div', 'sh-aide-texte', f.aide));
    } else this.aide.replaceChildren(...this.propositions.map(ligne));
    this.aide.hidden = !fiche && !this.propositions.length;
    if (this.aide.hidden) return;
    const b = this.source.champ.getBoundingClientRect();
    const h = this.aide.offsetHeight;
    this.aide.style.left = `${Math.max(8, Math.min(b.left, window.innerWidth - this.aide.offsetWidth - 8))}px`;
    this.aide.style.top = `${b.bottom + 6 + h > window.innerHeight ? Math.max(8, b.top - h - 6) : b.bottom + 6}px`;
  }
  /** La fonction dans laquelle se trouve le curseur, et le rang de l'argument. */
  private fonctionCourante(): { nom: string; rang: number } | null {
    const champ = this.source.champ;
    const avant = champ.value.slice(0, champ.selectionStart ?? champ.value.length).replace(/"(?:[^"]|"")*"?/g, (t) => ' '.repeat(t.length));
    let [niveau, rang] = [0, 0];
    for (let i = avant.length - 1; i > 0; i--) {
      const s = avant[i];
      if (s === ')' || s === '}') niveau++;
      else if (s === '{') niveau--;
      else if (s === ';' && !niveau) rang++;
      else if (s === '(' && niveau-- === 0) {
        const nom = /([A-Za-zÀ-ÿ_][\wÀ-ÿ.]*)$/.exec(avant.slice(0, i))?.[1];
        if (nom) return { nom: nom.toUpperCase(), rang };
        [niveau, rang] = [0, 0];
      }
    }
    return null;
  }
  private accepter(i: number): void {
    const p = this.propositions[i];
    const champ = this.source.champ;
    const fin = champ.selectionStart ?? champ.value.length;
    const avant = champ.value.slice(0, fin).replace(/[A-Za-zÀ-ÿ_][\wÀ-ÿ.]*$/, '');
    const suite = champ.value.slice(fin);
    const ajout = p.fonction && !suite.startsWith('(') ? `${p.texte}(` : p.texte;
    champ.focus({ preventScroll: true });
    this.choisie = 0;
    this.écrire(avant + ajout + suite, avant.length + ajout.length);
    this.proposer();
  }
  /** Commence (ou continue) une formule avec cette fonction. */
  insérerFonction(nom: string): void {
    if (!this.active) this.commencer('=');
    else if (!this.source.valeur.startsWith('=')) this.écrire('=', 1);
    this.source.champ.focus({ preventScroll: true });
    this.insérer(`${nom}(`);
  }
}

/** Une valeur choisie dans une liste s'écrit comme si on l'avait tapée. */
export const commeSaisie = (t: string): string => (typeof interpréter(t).valeur === 'string' && t.startsWith('=') ? `'${t}` : t);
