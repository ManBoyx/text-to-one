import type { Anim, AnimEffect, Direction, Transition } from './model';

/** Les transitions et animations écrites comme PowerPoint les attend. */

const P14 = 'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"';
export function écrireTransition(t: Transition | undefined): string {
  if (!t) return '';
  const dir = t.dir ?? 'l';
  const effets: Record<string, [string, string?]> = {
    fade: ['<p:fade/>'], cut: ['<p:cut/>'], push: [`<p:push dir="${dir}"/>`], wipe: [`<p:wipe dir="${dir}"/>`], cover: [`<p:cover dir="${dir}"/>`], uncover: [`<p:pull dir="${dir}"/>`], split: ['<p:split orient="vert" dir="out"/>'],
    zoom: ['<p:zoom dir="in"/>'], dissolve: ['<p:dissolve/>'], circle: ['<p:circle/>'], blinds: ['<p:blinds dir="horz"/>'], random: ['<p:random/>'], flip: ['<p:fade/>', `<p14:flip dir="${dir === 'r' ? 'r' : 'l'}"/>`],
  };
  const [repli, moderne] = (t.type && effets[t.type]) || [''];
  const attributs = `spd="${t.duration <= 450 ? 'fast' : t.duration <= 850 ? 'med' : 'slow'}"${t.noClick ? ' advClick="0"' : ''}${t.after !== undefined ? ` advTm="${Math.round(t.after)}"` : ''}`;
  if (!t.type) return `<p:transition ${attributs}/>`;
  return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice ${P14} Requires="p14"><p:transition ${attributs} p14:dur="${Math.round(t.duration)}">${moderne ?? repli}</p:transition></mc:Choice><mc:Fallback><p:transition ${attributs}>${repli}</p:transition></mc:Fallback></mc:AlternateContent>`;
}

const ENTRÉES: Partial<Record<AnimEffect, number>> = { appear: 1, fly: 2, fade: 10, split: 16, wipe: 22, zoom: 23, bounce: 26, float: 42, spin: 49 };
const ACCENTS: Partial<Record<AnimEffect, number>> = { grow: 6, spin: 8, color: 19, pulse: 26, teeter: 32, blink: 35 };
const CÔTÉS: Record<Direction, number> = { u: 1, r: 2, d: 4, l: 8 };

export interface MédiaAnimé { spid: number; vidéo: boolean; auto?: boolean; boucle?: boolean }

export function écrireAnimations(anims: Anim[], numéros: Map<string, number>, paragraphes: (id: string) => number, médias: MédiaAnimé[]): string {
  const connues = anims.filter((a) => numéros.has(a.target));
  if (!connues.length && !médias.length) return '';
  let n = 2;
  const id = (): number => ++n;

  const effet = (a: Anim, déclenche: string, par: number | null, délai: number): string => {
    const spid = numéros.get(a.target)!;
    const cible = `<p:tgtEl><p:spTgt spid="${spid}">${par === null ? '' : `<p:txEl><p:pRg st="${par}" end="${par}"/></p:txEl>`}</p:spTgt></p:tgtEl>`;
    const d = Math.max(1, Math.round(a.duration));
    const sortie = a.kind === 'exit';
    const comportement = (durée: number, attributs = '', props = '', dans = ' fill="hold"'): string => `<p:cBhvr${props}><p:cTn id="${id()}" dur="${durée}"${dans}/>${cible}${attributs ? `<p:attrNameLst>${attributs.split(',').map((x) => `<p:attrName>${x}</p:attrName>`).join('')}</p:attrNameLst>` : ''}</p:cBhvr>`;
    const visible = (valeur: string, retard: number): string => `<p:set><p:cBhvr><p:cTn id="${id()}" dur="1" fill="hold"><p:stCondLst><p:cond delay="${retard}"/></p:stCondLst></p:cTn>${cible}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${valeur}"/></p:to></p:set>`;
    const filtre = (f: string): string => `<p:animEffect transition="${sortie ? 'out' : 'in'}" filter="${f}">${comportement(d, '', '', '')}</p:animEffect>`;
    const mouvement = (attribut: string, de: string, à: string): string => {
      const [x, y] = sortie ? [à, de] : [de, à];
      return `<p:anim calcmode="lin" valueType="num">${comportement(d, attribut, ' additive="base"')}<p:tavLst><p:tav tm="0"><p:val><p:strVal val="${x}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${y}"/></p:val></p:tav></p:tavLst></p:anim>`;
    };
    const tourner = (degrés: number, durée = d, extra = ' fill="hold"'): string => `<p:animRot by="${Math.round(degrés * 60000)}">${comportement(durée, 'r', '', extra)}</p:animRot>`;
    const grandir = (pct: number, extra = ' fill="hold"'): string => `<p:animScale>${comportement(d, '', '', extra)}<p:by x="${pct * 1000}" y="${pct * 1000}"/></p:animScale>`;
    const dir = a.dir ?? 'd';
    let corps: string;
    let preset: number;
    if (a.kind === 'emph') {
      preset = ACCENTS[a.effect] ?? 26;
      corps = preset === 6 ? grandir(150) : preset === 8 ? tourner(360) : preset === 32 ? tourner(6, Math.round(d / 4), ' autoRev="1" repeatCount="2000" fill="hold"') : preset === 35 ? `<p:anim calcmode="discrete" valueType="str">${comportement(d, 'style.visibility')}<p:tavLst><p:tav tm="0"><p:val><p:strVal val="hidden"/></p:val></p:tav><p:tav tm="50000"><p:val><p:strVal val="visible"/></p:val></p:tav></p:tavLst></p:anim>`
        : preset === 19 ? `<p:animClr clrSpc="rgb" dir="cw">${comportement(d, 'style.color')}<p:to><a:schemeClr val="accent2"/></p:to></p:animClr>` : grandir(105, ' autoRev="1" fill="hold"');
    } else {
      preset = ENTRÉES[a.effect] ?? 10;
      const bord = { l: ['ppt_x', '0-#ppt_w/2', '#ppt_x'], r: ['ppt_x', '1+#ppt_w/2', '#ppt_x'], u: ['ppt_y', '0-#ppt_h/2', '#ppt_y'], d: ['ppt_y', '1+#ppt_h/2', '#ppt_y'] }[dir] as [string, string, string];
      corps = a.effect === 'appear' ? '' : a.effect === 'fly' ? mouvement(...bord) : a.effect === 'wipe' ? filtre(`wipe(${{ l: 'left', r: 'right', u: 'up', d: 'down' }[dir]})`) : a.effect === 'split' ? filtre('barn(inVertical)')
        : a.effect === 'zoom' ? mouvement('ppt_w', '0', '#ppt_w') + mouvement('ppt_h', '0', '#ppt_h') : a.effect === 'float' ? filtre('fade') + mouvement('ppt_y', dir === 'u' ? '#ppt_y-.1' : '#ppt_y+.1', '#ppt_y')
          : a.effect === 'bounce' ? filtre('fade') + mouvement('ppt_y', '#ppt_y-.2', '#ppt_y') : a.effect === 'spin' ? filtre('fade') + tourner(360) : filtre('fade');
      corps = sortie ? corps + visible('hidden', a.effect === 'appear' ? 0 : d - 1) : visible('visible', 0) + corps;
    }
    const sous = /^(fly|wipe|float)$/.test(a.effect) ? CÔTÉS[dir] : a.effect === 'split' ? 21 : 0;
    return `<p:par><p:cTn id="${id()}" presetID="${preset}" presetClass="${a.kind}" presetSubtype="${sous}" fill="hold" ${a.byParagraph || a.kind !== 'emph' ? 'grpId="0" ' : ''}nodeType="${déclenche}Effect"><p:stCondLst><p:cond delay="${Math.round(délai)}"/></p:stCondLst><p:childTnLst>${corps}</p:childTnLst></p:cTn></p:par>`;
  };

  // Un « clic » contient des blocs qui se suivent (« après »), chacun fait d'effets simultanés (« avec »).
  type Bloc = { début: number; fin: number; xml: string[] };
  const clics: { auto: boolean; blocs: Bloc[] }[] = [];
  const poser = (a: Anim, déclenche: Anim['trigger'], par: number | null): void => {
    if (déclenche === 'click' || !clics.length) clics.push({ auto: déclenche !== 'click', blocs: [{ début: 0, fin: 0, xml: [] }] });
    const clic = clics[clics.length - 1];
    let bloc = clic.blocs[clic.blocs.length - 1];
    if (déclenche === 'after' && bloc.xml.length) clic.blocs.push((bloc = { début: bloc.fin, fin: bloc.fin, xml: [] }));
    bloc.xml.push(effet(a, déclenche, par, a.delay ?? 0));
    bloc.fin = Math.max(bloc.fin, bloc.début + (a.delay ?? 0) + a.duration);
  };
  for (const a of connues) {
    const total = a.byParagraph ? paragraphes(a.target) : 0;
    if (!total) poser(a, a.trigger, null);
    else for (let i = 0; i < total; i++) poser(a, i && a.trigger === 'with' ? 'after' : a.trigger, i);
  }
  for (const m of médias) {
    if (!m.auto) continue;
    const commande = `<p:par><p:cTn id="${id()}" presetID="1" presetClass="mediacall" presetSubtype="0" fill="hold" nodeType="${clics.length ? 'with' : 'after'}Effect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn id="${id()}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${m.spid}"/></p:tgtEl></p:cBhvr></p:cmd></p:childTnLst></p:cTn></p:par>`;
    if (!clics[0]?.auto) clics.unshift({ auto: true, blocs: [{ début: 0, fin: 0, xml: [] }] });
    clics[0].blocs[0].xml.push(commande);
  }
  const séquence = clics.map((c) => `<p:par><p:cTn id="${id()}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${c.auto ? '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>' : ''}</p:stCondLst><p:childTnLst>${c.blocs.map((b) => `<p:par><p:cTn id="${id()}" fill="hold"><p:stCondLst><p:cond delay="${Math.round(b.début)}"/></p:stCondLst><p:childTnLst>${b.xml.join('')}</p:childTnLst></p:cTn></p:par>`).join('')}</p:childTnLst></p:cTn></p:par>`).join('');
  const suite = séquence ? `<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${séquence}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>` : '';
  const lecteurs = médias.map((m) => { const b = m.vidéo ? 'video' : 'audio'; return `<p:${b}><p:cMediaNode vol="80000"><p:cTn id="${id()}"${m.boucle ? ' repeatCount="indefinite"' : ''} fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${m.spid}"/></p:tgtEl></p:cMediaNode></p:${b}>`; }).join('');
  const construits = [...new Map(connues.filter((a) => a.kind !== 'emph' && paragraphes(a.target)).map((a) => [a.target, a])).values()].map((a) => `<p:bldP spid="${numéros.get(a.target)}" grpId="0"${a.byParagraph ? ' build="p"' : ' animBg="1"'}/>`).join('');
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${suite}${lecteurs}</p:childTnLst></p:cTn></p:par></p:tnLst>${construits ? `<p:bldLst>${construits}</p:bldLst>` : ''}</p:timing>`;
}

// ---------- Lecture ----------

const ENTRÉES_LUES: Record<number, AnimEffect> = { 1: 'appear', 2: 'fly', 3: 'split', 10: 'fade', 16: 'split', 22: 'wipe', 23: 'zoom', 26: 'bounce', 31: 'zoom', 42: 'float', 47: 'float', 37: 'float', 53: 'zoom', 12: 'fly', 18: 'wipe', 21: 'wipe', 45: 'zoom', 49: 'spin' };
const ACCENTS_LUS: Record<number, AnimEffect> = { 6: 'grow', 8: 'spin', 26: 'pulse', 32: 'teeter', 35: 'blink', 1: 'color', 3: 'color', 7: 'color', 19: 'color', 21: 'color', 27: 'color' };
/** L'effet que désigne un numéro de PowerPoint ; les moins courants deviennent le plus proche des nôtres. */
export const animationDe = (kind: Anim['kind'], n: number): AnimEffect => (kind === 'emph' ? (ACCENTS_LUS[n] ?? 'pulse') : (ENTRÉES_LUES[n] ?? 'fade'));
/** Le côté d'où vient un objet, d'après sa variante. */
export const CÔTÉS_D_ANIMATION: Record<number, Anim['dir']> = { 1: 'u', 2: 'r', 4: 'd', 8: 'l', 3: 'r', 6: 'd', 9: 'u', 12: 'l' };
