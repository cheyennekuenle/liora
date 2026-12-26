// Palette per theme. Colours are sRGB hex and mirror design-preview/public/assets/css/themes.css.
export const SKIES = {
  elysian:   { zenith:"#c3b8e0", mid:"#e0d2ea", horizon:"#fbe6cb", lit:"#fffaf1", shade:"#d3c6e0", deep:"#a596c4", glow:"#fff0cf", sun:[.62,.17,1.0], stars:0,   wisps:.9, cover:.10, seed:3.1 },
  midnight:  { zenith:"#0e0828", mid:"#1f1548", horizon:"#574678", lit:"#b3a6cf", shade:"#3b2e66", deep:"#150d36", glow:"#ecd8b6", sun:[.55,.34,.5], stars:.95, wisps:.28, cover:.05, seed:7.4 },
  rosewater: { zenith:"#d9aebf", mid:"#eecbd0", horizon:"#fbdfd0", lit:"#fff4ee", shade:"#e3b8c3", deep:"#bd8aa0", glow:"#ffe9d6", sun:[-.5,.14,1.0], stars:0,  wisps:1., cover:.12, seed:12.8 },
  grove:     { zenith:"#051817", mid:"#0d2e2b", horizon:"#36594d", lit:"#93a98c", shade:"#234840", deep:"#081f1d", glow:"#e3d8a4", sun:[.3,.2,.6],  stars:.55, wisps:.3, cover:.1, seed:21.3 },
  pearl:     { zenith:"#aab6c6", mid:"#cbd4de", horizon:"#ebebe8", lit:"#ffffff", shade:"#c0cad6", deep:"#8e9db0", glow:"#fffaf0", sun:[.1,.42,.6],  stars:0,   wisps:1., cover:.16, seed:30.6 },
  crimson:   { zenith:"#100509", mid:"#2a0b13", horizon:"#64262a", lit:"#c47c62", shade:"#4b1a22", deep:"#19070c", glow:"#f2a56c", sun:[.6,.22,.75],  stars:.6,  wisps:.3, cover:.05, seed:44.2 }
};
// My Universe's larger cloudscape (heaven.html) starts from the same palettes, with these refinements.
export const HEAVENS = Object.fromEntries(Object.entries({
  elysian: { zenith:"#b9add9", mid:"#dccfe9", horizon:"#f7e3d3", lit:"#fffdfa", shade:"#d6cbe6", deep:"#a99bc9", glow:"#fff0d6", sun:[.62,.2,.9] },
  midnight: { sun:[.62,.36,.42] }, rosewater: { sun:[.6,.2,.9] }, grove: { sun:[.6,.3,.5] }, pearl: { sun:[.6,.3,.7] }, crimson: { sun:[.62,.26,.6] }
}).map(([id, more]) => [id, { ...SKIES[id], ...more }]));
