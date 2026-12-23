import { Extension } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    lineSpacing: {
      /** Règle l'interligne des paragraphes et titres sélectionnés (« 1.5 » par exemple). */
      setLineHeight: (value: string) => ReturnType;
      unsetLineHeight: () => ReturnType;
    };
  }
}

/** Un interligne « simple » de Word vaut à peu près 1,2 fois la taille du texte : c'est ainsi que Google Docs l'écrit en CSS. */
const SIMPLE = 1.2;
export const interligneEnCss = (n: number): number => Math.round((Number.isFinite(n) && n > 0 ? n : 1) * SIMPLE * 1000) / 1000;
export function interligneDepuisCss(css: string): string | null {
  const m = /^([\d.]+)(%?)$/.exec(css.trim());
  if (!m) return null;
  const n = Math.round((Number(m[1]) / (m[2] ? 100 : 1) / SIMPLE) * 20) / 20;
  return n > 0 && n !== 1 ? String(n) : null;
}

/** L'interligne appartient au paragraphe, comme dans Word, et non au texte. */
export const LineSpacing = Extension.create<{ types: string[] }>({
  name: 'lineSpacing',

  addOptions() {
    return { types: ['paragraph', 'heading'] };
  },

  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => element.dataset.interligne ?? interligneDepuisCss(element.style.lineHeight),
            renderHTML: (attributes) => (attributes.lineHeight ? { 'data-interligne': attributes.lineHeight, style: `line-height: ${interligneEnCss(Number(attributes.lineHeight))}` } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setLineHeight: (value) => ({ commands }) =>
        this.options.types.map((type) => commands.updateAttributes(type, { lineHeight: value })).some(Boolean),
      unsetLineHeight: () => ({ commands }) =>
        this.options.types.map((type) => commands.resetAttributes(type, 'lineHeight')).some(Boolean),
    };
  },
});
