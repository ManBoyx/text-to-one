/** Les positions des lignes ou des colonnes : une taille commune, et quelques exceptions. */
export class Axe {
  private readonly rangs: number[];
  private readonly cumul: number[];
  /** `tailles` : seulement celles qui diffèrent de la taille commune (0 pour une ligne masquée). */
  constructor(readonly défaut: number, private readonly tailles: Map<number, number>, readonly max: number) {
    this.rangs = [...tailles.keys()].sort((a, b) => a - b);
    let écart = 0;
    this.cumul = this.rangs.map((r) => (écart += tailles.get(r)! - défaut));
  }
  taille(i: number): number {
    return this.tailles.get(i) ?? this.défaut;
  }
  /** Le nombre d'exceptions avant `i`. */
  private avant(i: number): number {
    let [a, b] = [0, this.rangs.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.rangs[m] < i) a = m + 1;
      else b = m;
    }
    return a;
  }
  position(i: number): number {
    const n = this.avant(i);
    return i * this.défaut + (n ? this.cumul[n - 1] : 0);
  }
  /** La ligne ou la colonne qui se trouve à cette position. */
  à(position: number): number {
    if (position <= 0) return this.suivante(0);
    let [a, b] = [0, this.max - 1];
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (this.position(m) <= position) a = m;
      else b = m - 1;
    }
    while (a > 0 && !this.taille(a)) a--; // une ligne masquée n'occupe pas de place
    return a;
  }
  private suivante(i: number): number {
    while (i < this.max - 1 && !this.taille(i)) i++;
    return i;
  }
}
