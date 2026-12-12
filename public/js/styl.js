// Vzhled „kreslená mapa“ (styl C): barvy, vzory a ikony.
export const C = {
  papir: '#fbf3df', ink: '#4a3628', hneda: '#6b4f3a', acc: '#d9653b', modra: '#3e7cb1',
  vlak: '#8e5db8', bus: '#f2b134', mhd: '#3e7cb1',
  Z: '#f3e6c0', G: '#e2edc0', L: '#f6e4c6', U: '#f2e0cc', I: '#e9dfcb', P: '#d3e7ae', Pl: '#a7c487',
  F: '#c3dea1', Fl: '#92b574', A: '#b3dcec', Al: '#7fb7d3', w: '#8cc4de',
  okraj: '#a8896a', M: '#ffe3a0', T: '#fff1d0', R: '#fffbf2', s: '#fffbf2', f: '#c9ab84',
  koleje: '#6b4f3a', prazce: '#9b7a5e', hranice: '#b07aa1', stin: '#e2d0ac', zed: '#fdf6e8',
  strechy: ['#e8967a', '#f0c882', '#a0bed2', '#c8aac8', '#aac896'],
};

function pat(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c;
}
// vzory se kreslí jednou a pak se jen opakují
export function patterns(ctx) {
  const les = ctx.createPattern(pat(26, 26, g => {
    for (const [x, y, r] of [[7, 8, 5], [19, 19, 5.5]]) {
      g.fillStyle = '#9cc47e'; g.strokeStyle = C.Fl; g.lineWidth = 1.2;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#b9d99a'; g.beginPath(); g.arc(x - 1.5, y - 1.5, r * 0.45, 0, 7); g.fill();
    }
  }), 'repeat');
  const pole = ctx.createPattern(pat(10, 10, g => { g.strokeStyle = 'rgba(160,130,80,.22)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 10); g.lineTo(10, 0); g.stroke(); }), 'repeat');
  const papir = ctx.createPattern(pat(128, 128, g => {
    const d = g.createImageData(128, 128);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 10; }
    g.putImageData(d, 0, 0);
  }), 'repeat');
  return { les, pole, papir };
}

// ikony míst (SVG cesty 24×24, kreslí se bíle do barevného kolečka)
export const POI = {
  skola: ['Škola', '#e07a3a', 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5'],
  skolka: ['Školka', '#e8a23a', 'M12 3l3 5h-6zM7 10h10v10H7zM10 20v-5h4v5'],
  divadlo: ['Divadlo', '#c0508a', 'M4 4h16v7a8 8 0 0 1-16 0zM8 9h2M14 9h2M9 14q3 2 6 0'],
  kino: ['Kino', '#c0508a', 'M3 7h18v12H3zM8 2l4 4 4-4'],
  obchod: ['Obchod', '#3f9a8a', 'M4 8h16l-2 12H6zM9 8V6a3 3 0 0 1 6 0v2'],
  nadrazi: ['Nádraží', '#8e5db8', 'M7 3h10a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10h14M8 21l2-3M16 21l-2-3'],
  nemocnice: ['Nemocnice', '#d24a4a', 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z'],
  urad: ['Úřad', '#7a6a5a', 'M3 9l9-5 9 5zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18'],
  posta: ['Pošta', '#d9a12c', 'M3 6h18v12H3zM3 6l9 7 9-7'],
  knihovna: ['Knihovna', '#2f8aa0', 'M4 4h6v16H4zM14 4h6v16h-6z'],
  hriste: ['Hřiště', '#4aa35a', 'M5 20V8l7-4 7 4v12M9 20v-6h6v6'],
  sportoviste: ['Sportoviště', '#4aa35a', 'M12 3a9 9 0 1 0 .1 0zM3 12h18M12 3c3 3 3 15 0 18'],
  koupaliste: ['Koupaliště', '#3e7cb1', 'M3 17q3-3 6 0t6 0 6 0M3 12q3-3 6 0t6 0 6 0'],
  kostel: ['Kostel', '#9a7a4a', 'M12 2v5M10 4h4M6 21V12l6-5 6 5v9zM10 21v-4h4v4'],
  pamatka: ['Památka', '#b0874a', 'M4 21h16M6 21V9h12v12M6 9l6-5 6 5M10 21v-5h4v5'],
  muzeum: ['Muzeum', '#b0874a', 'M3 9l9-5 9 5zM5 10v9M19 10v9M9 10v9M15 10v9M3 20h18'],
  cukrarna: ['Cukrárna / kavárna', '#e86a9a', 'M7 10a5 5 0 0 1 10 0zM7 10l5 11 5-11'],
  restaurace: ['Restaurace', '#c2693a', 'M7 3v18M5 3v5a2 2 0 0 0 4 0V3M16 3c-2 2-2 7 0 8v10'],
  lekarna: ['Lékárna', '#2f9a5a', 'M12 3a9 9 0 1 0 .1 0zM12 8v8M8 12h8'],
  hasici: ['Hasiči', '#d2452a', 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-2 1-4 3-6 0 2 1 3 2 3 0-3 0-5 1-8z'],
  policie: ['Policie', '#2f5d9e', 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z'],
  park: ['Park', '#4a8a3a', 'M12 3a5 5 0 0 1 5 5 4 4 0 0 1-2 7H9a4 4 0 0 1-2-7 5 5 0 0 1 5-5zM12 15v6'],
  rozhledna: ['Rozhledna / vyhlídka', '#8a6a4a', 'M9 21l2-14h2l2 14M8 7h8M10 3h4v4h-4M9.5 14h5'],
  zoo: ['Zoo / zvířata', '#c98a2a', 'M7 8a2 2 0 1 0 .1 0zM12 5a2 2 0 1 0 .1 0zM17 8a2 2 0 1 0 .1 0zM8 17c0-4 8-4 8 0 0 3-8 3-8 0z'],
};
// pořadí důležitosti: při oddálené mapě se ukážou nejdřív místa, kam děti jezdí nejčastěji
export const POI_PORADI = ['nadrazi', 'skola', 'zoo', 'koupaliste', 'muzeum', 'pamatka', 'hriste', 'kino', 'divadlo', 'nemocnice', 'rozhledna', 'park', 'sportoviste', 'cukrarna', 'knihovna', 'skolka', 'obchod', 'lekarna', 'hasici', 'restaurace', 'posta', 'urad', 'policie', 'kostel'];
const P2D = new Map();
export const iconPath = t => { let p = P2D.get(t); if (!p) P2D.set(t, p = new Path2D(POI[t][2])); return p; };
