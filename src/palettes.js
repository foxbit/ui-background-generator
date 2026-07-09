// ═══════════════════════════════════════════════════════
// PALETTES — bg / hi / mid / lo / dim
// ═══════════════════════════════════════════════════════
export const PALS = [
  // sage greens (originais)
  {bg:'#0c130f',hi:'#7dc9a0',mid:'#4a8c6a',lo:'#1e3a2a',dim:'#121f18'},
  {bg:'#0d1412',hi:'#9fd0be',mid:'#7abfa0',lo:'#1d3830',dim:'#141f1d'},
  {bg:'#0f1513',hi:'#b0c8c0',mid:'#8ab0a0',lo:'#20362e',dim:'#161f1d'},
  {bg:'#0e1210',hi:'#9aad96',mid:'#6b7c6a',lo:'#1e2c1c',dim:'#141a13'},
  {bg:'#0e1412',hi:'#b8d8c8',mid:'#a0c8b0',lo:'#1f3a2a',dim:'#152820'},
  {bg:'#111510',hi:'#dce8cc',mid:'#c8d4b8',lo:'#252e1c',dim:'#181d14'},
  // terminal retrô
  {bg:'#140f06',hi:'#ffc46b',mid:'#c9903d',lo:'#4a3416',dim:'#211808'}, // âmbar
  {bg:'#081114',hi:'#7bdce8',mid:'#3d9aaa',lo:'#16404a',dim:'#0a1e24'}, // ciano
  {bg:'#130810',hi:'#e87bc4',mid:'#a43d84',lo:'#47163a',dim:'#22081c'}, // magenta
  {bg:'#0d0d0d',hi:'#e8e8e8',mid:'#9a9a9a',lo:'#3a3a3a',dim:'#1c1c1c'}, // mono
  // light — modelo de tinta: bg off-white, intensidade = escuridão/saturação
  {bg:'#f8f9fc',hi:'#2b50c4',mid:'#7b8ab0',lo:'#c3cadb',dim:'#e3e6ee'}, // ink blue
  {bg:'#fbf8fa',hi:'#a62c7d',mid:'#c084a8',lo:'#e0c7d6',dim:'#f0e5ec'}, // ink magenta
  {bg:'#f7f7f5',hi:'#2e2e2c',mid:'#77776f',lo:'#c2c2ba',dim:'#e6e6e1'}, // grafite
];

// luminância relativa (0 = preto, 1 = branco) para decidir dark/light mode
export function luminance(hex){
  const [r,g,b]=hexToVec3(hex);
  return 0.2126*r+0.7152*g+0.0722*b;
}

export function hexToVec3(h){const n=parseInt(h.slice(1),16);return[(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];}
