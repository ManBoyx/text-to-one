import type { InfosDeColonne, InfosDeLigne, Style, TraitDeBordure } from './model';

// L'allure des anciens classeurs Excel 97-2003 (BIFF8) : polices, couleurs, bordures, tailles. Les valeurs et les formules sont lues par SheetJS.

export interface AllureDeFeuille { nom: string; cachée: boolean; formats: Map<string, number>; colonnes: Record<string, InfosDeColonne>; lignes: Record<string, InfosDeLigne>; figer?: { l: number; c: number }; sansQuadrillage?: true; zoom?: number; largeurDefaut?: number; hauteurDefaut?: number; dessins: boolean }
export interface AllureXls { styles: Style[]; feuilles: AllureDeFeuille[]; police?: string; taille?: number }

const TRAITS: (TraitDeBordure | undefined)[] = [undefined, 'thin', 'medium', 'dashed', 'dotted', 'thick', 'double', 'dotted', 'dashed', 'dashed', 'dashed', 'dashed', 'dashed', 'dashed'];
const HORIZONTAL: (Style['a'] | undefined)[] = [undefined, 'left', 'center', 'right', undefined, 'justify', 'center', 'justify'];

export function lireAllureXls(flux: Uint8Array, palette: string[], internes: Record<number, string>, nommer: (r: number, c: number) => string): AllureXls | null {
  const v = new DataView(flux.buffer, flux.byteOffset, flux.byteLength);
  const u16 = (p: number) => (p + 2 <= flux.length ? v.getUint16(p, true) : 0);
  const u32 = (p: number) => (p + 4 <= flux.length ? v.getUint32(p, true) : 0);
  if (u16(0) !== 0x809 || u16(4) !== 0x600) return null;
  const texte = (p: number, longueur: number, large: boolean): string => { let s = ''; for (let i = 0; i < longueur; i++) s += String.fromCharCode(large ? u16(p + 2 * i) : (flux[p + i] ?? 0)); return s; };
  const couleurs = [...palette];
  const polices: { s: Style; icv: number }[] = [];
  const codes = new Map<number, string>();
  const xfs: { p: number }[] = [];
  const feuilles: { nom: string; début: number; cachée: boolean }[] = [];
  const parcourir = (début: number, voir: (type: number, p: number, l: number) => void) => {
    let niveau = 0;
    for (let p = début; p + 4 <= flux.length; ) {
      const [type, l] = [u16(p), u16(p + 2)];
      if (type === 0x809) niveau++;
      else if (type === 0x0a && --niveau <= 0) return;
      else if (niveau === 1) voir(type, p + 4, l);
      p += 4 + l;
    }
  };
  parcourir(0, (type, p, l) => {
    if (type === 0x85 && flux[p + 5] === 0) feuilles.push({ début: u32(p), cachée: (flux[p + 4] & 3) !== 0, nom: texte(p + 8, flux[p + 6], (flux[p + 7] & 1) === 1) });
    else if (type === 0x92) for (let i = 0; i < u16(p); i++) couleurs[8 + i] = `#${[0, 1, 2].map((k) => flux[p + 2 + 4 * i + k].toString(16).padStart(2, '0')).join('')}`;
    else if (type === 0x31) {
      const [drapeaux, u] = [u16(p + 2), flux[p + 10]];
      const nom = texte(p + 16, flux[p + 14], (flux[p + 15] & 1) === 1);
      polices.push({ icv: u16(p + 4), s: { ...(u16(p + 6) >= 600 ? { b: true } : {}), ...(drapeaux & 2 ? { i: true } : {}), ...(drapeaux & 8 ? { s: true } : {}), ...(u ? { u: u & 2 ? 'double' : 'simple' } : {}), p: nom, t: u16(p) / 20 } });
    } else if (type === 0x41e) codes.set(u16(p), texte(p + 5, u16(p + 2), (flux[p + 4] & 1) === 1));
    else if (type === 0xe0 && l >= 20) xfs.push({ p });
  });
  if (!polices.length || !feuilles.length) return null;
  const base = polices[0].s;
  const couleur = (icv: number): string | undefined => (icv >= 8 && icv < 64 ? couleurs[icv] : icv < 8 ? palette[icv] : undefined);
  const styles: Style[] = [{}];
  const connus = new Map<string, number>([['{}', 0]]);
  const rangs = xfs.map(({ p }): number => {
    const n = u16(p);
    const police = polices[n > 4 ? n - 1 : n];
    const s: Style = { ...police?.s };
    if (s.p === base.p) delete s.p;
    if (s.t === base.t) delete s.t;
    const encre = police && couleur(police.icv);
    if (encre && encre !== '#000000') s.c = encre;
    const code = codes.get(u16(p + 2)) ?? internes[u16(p + 2)];
    if (code && !/^general$/i.test(code)) s.n = code;
    const [a, angle, retrait] = [flux[p + 6], flux[p + 7], flux[p + 8] & 15];
    if (HORIZONTAL[a & 7]) s.a = HORIZONTAL[a & 7];
    if (a & 8) s.w = true;
    const vertical = (a >> 4) & 7;
    if (vertical === 0) s.v = 'top'; else if (vertical === 1) s.v = 'middle';
    if (angle && angle <= 180) s.r = angle <= 90 ? angle : 90 - angle;
    if (retrait) s.d = retrait;
    const [b1, b2, fond] = [u32(p + 10), u32(p + 14), u16(p + 18)];
    const g: NonNullable<Style['g']> = {};
    for (const [k, t, c] of [['g', b1 & 15, (b1 >> 16) & 127], ['d', (b1 >> 4) & 15, (b1 >> 23) & 127], ['h', (b1 >> 8) & 15, b2 & 127], ['b', (b1 >> 12) & 15, (b2 >> 7) & 127]] as const) { const trait = TRAITS[t]; const teinte = couleur(c); if (trait) g[k] = { t: trait, ...(teinte && teinte !== '#000000' ? { c: teinte } : {}) }; }
    if (Object.keys(g).length) s.g = g;
    const motif = (b2 >>> 26) & 63;
    const plein = motif ? couleur(motif === 1 ? fond & 127 : (fond >> 7) & 127) : undefined;
    if (plein) s.f = plein;
    const k = JSON.stringify(s);
    let r = connus.get(k);
    if (r === undefined) connus.set(k, (r = styles.push(s) - 1));
    return r;
  });
  return {
    styles, police: base.p, taille: base.t,
    feuilles: feuilles.map(({ nom, début, cachée }): AllureDeFeuille => {
      const f: AllureDeFeuille = { nom, cachée, formats: new Map(), colonnes: {}, lignes: {}, dessins: false };
      const poser = (r: number, c: number, x: number) => { f.formats.set(nommer(r, c), rangs[x] ?? 0); };
      let gelé = false;
      parcourir(début, (type, p, l) => {
        switch (type) {
          case 0x06: case 0x203: case 0x204: case 0x205: case 0x27e: case 0x201: case 0xfd: case 0xd6: poser(u16(p), u16(p + 2), u16(p + 4)); break;
          case 0xbd: for (let c = u16(p + 2), q = p + 4; q + 6 <= p + l - 2; c++, q += 6) poser(u16(p), c, u16(q)); break;
          case 0xbe: for (let c = u16(p + 2), q = p + 4; q + 2 <= p + l - 2; c++, q += 2) poser(u16(p), c, u16(q)); break;
          case 0x7d: {
            const infos: InfosDeColonne = { l: Math.max(8, Math.round((u16(p + 4) / 256) * 7)), ...(rangs[u16(p + 6)] ? { s: rangs[u16(p + 6)] } : {}), ...(u16(p + 8) & 1 ? { m: true as const } : {}) };
            for (let c = u16(p); c <= Math.min(255, u16(p + 2)); c++) f.colonnes[c] = infos;
            break;
          }
          case 0x208: {
            const drapeaux = u16(p + 12);
            const s = drapeaux & 0x80 ? rangs[u16(p + 14) & 0xfff] : 0;
            const infos: InfosDeLigne = { ...(drapeaux & 0x40 ? { h: Math.max(4, Math.round(((u16(p + 6) & 0x7fff) / 20) * (96 / 72))) } : {}), ...(s ? { s } : {}), ...(drapeaux & 0x20 ? { m: true as const } : {}) };
            if (Object.keys(infos).length) f.lignes[u16(p)] = infos;
            break;
          }
          case 0x225: f.hauteurDefaut = Math.round((u16(p + 2) / 20) * (96 / 72)); break;
          case 0x55: f.largeurDefaut ??= Math.round((u16(p) + 0.71) * 7); break;
          case 0x99: f.largeurDefaut = Math.round((u16(p) / 256) * 7); break;
          case 0x23e: gelé = (u16(p) & 8) !== 0; if (!(u16(p) & 2)) f.sansQuadrillage = true; break;
          case 0xa0: { const z = Math.round((u16(p) / (u16(p + 2) || 1)) * 100); if (z !== 100 && z >= 10 && z <= 400) f.zoom = z; break; }
          case 0x41: if (gelé && (u16(p) || u16(p + 2))) f.figer = { l: u16(p + 2), c: u16(p) }; break;
          case 0xec: f.dessins = true; break;
        }
      });
      return f;
    }),
  };
}
