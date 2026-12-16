// The Primpac crest, drawn as SVG so it stays sharp on screen, in print and in saved images:
// the "PRIMPAC SCHOOLS" banner over a shield, the motto ring and an open book in a triangle.

let n = 0;
export const SCHOOL = {
  name: "Primpac College",
  address: "Laaga, Elepe, Ikorodu, Lagos",
  motto: "Knowledge is the best seed",
};

export function crestSVG({ size = 64, ink = "#13315c", gold = "#c8962c" } = {}) {
  const id = `crest-arc-${++n}`;
  return `<svg class="crest" viewBox="0 0 120 132" width="${size}" height="${Math.round(size * 1.1)}" role="img" aria-label="Primpac Schools crest">
    <path d="M10 22 Q60 6 110 22 L110 70 Q110 112 60 128 Q10 112 10 70 Z" fill="#fff" stroke="${ink}" stroke-width="4"/>
    <path d="M4 14 Q32 4 60 10 Q88 4 116 14 L112 42 Q60 34 8 42 Z" fill="${ink}"/>
    <text x="60" y="25" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="13" fill="#fff" letter-spacing="0.5">PRIMPAC</text>
    <text x="60" y="37" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="9" fill="${gold}" letter-spacing="2">SCHOOLS</text>
    <circle cx="60" cy="82" r="34" fill="none" stroke="${ink}" stroke-width="1.6"/>
    <circle cx="60" cy="82" r="23" fill="none" stroke="${ink}" stroke-width="1"/>
    <defs><path id="${id}" d="M31 82 A29 29 0 0 1 89 82"/></defs>
    <text font-family="Arial, sans-serif" font-weight="700" font-size="6.4" fill="${ink}" letter-spacing="0.6">
      <textPath href="#${id}" startOffset="50%" text-anchor="middle">KNOWLEDGE IS THE BEST SEED</textPath></text>
    <path d="M60 64 L77 94 L43 94 Z" fill="${gold}"/>
    <path d="M45 90 Q52 84 60 89 Q68 84 75 90 L75 97 Q68 92 60 97 Q52 92 45 97 Z" fill="${ink}"/>
    <path d="M60 89 L60 97" stroke="#fff" stroke-width="1"/>
    <circle cx="60" cy="76" r="3.2" fill="#fff"/>
  </svg>`;
}
