// ═══════════════════════════════════════════════════════
// STATE — defaults, estado vivo, persistência e share
// ═══════════════════════════════════════════════════════
import { PALS } from './palettes.js';
import { CHARSETS } from './charsets.js';
import { PRESET_INT } from './presets.js';

// Modos de interação do mouse → índice do shader
export const MOUSE_MODE_INT = { glow:0, erase:1, repel:2, attract:3, warp:4, scramble:5 };

export const DEF = {
  preset:'bioRack', charsetKey:'symbols', customChars:'·•●',
  fontSize:13, speed:0.8, density:100, fade:40, palIdx:3,
  customPal:{bg:'#0c130f',hi:'#7dc9a0',mid:'#4a8c6a',lo:'#1e3a2a',dim:'#121f18'},
  bfloor:0.58, bceil:1.0, bgamma:1.8, bcontrast:1.15,
  glr:5.6, glt:0.9,
  swFloor:0.08, swWake:0.4, swBeam:0.35,
  mouseMode:'glow', mouseStr:0.5, mouseRadius:0.25, mouseFalloff:0.5,
  mouseSmooth:0.5, mouseVel:0, rippleStr:0.6,
  heatGain:0, heatCool:2, heatSpread:0, heatScorch:0.6,
  bgOverride:'', // '' = usa o bg da paleta; '#rrggbb' = sobrepõe
};

export const C = { ...structuredClone(DEF), running:true };

// chars efetivos do estado atual (resolve charset custom)
export function chars(){
  if(C.charsetKey==='custom'){
    const a=[...new Set(Array.from(C.customChars.replace(/\s+/g,'')))];
    if(a.length>=2) return a;
  }
  return CHARSETS[C.charsetKey]||CHARSETS.symbols;
}

// paleta efetiva (palIdx -1 = custom); bgOverride sobrepõe o fundo
export function pal(){
  const base = C.palIdx<0 ? C.customPal : (PALS[C.palIdx]||PALS[3]);
  return C.bgOverride ? {...base, bg:C.bgOverride} : base;
}

// ── Persistência ───────────────────────────────────────
const KEYS=Object.keys(DEF);
const LS_KEY='ascii-editor-v1';
let saveT=0;

export function snapshot(){
  const o={};
  for(const k of KEYS) o[k]= k==='customPal' ? {...C.customPal} : C[k];
  return o;
}

export function scheduleSave(){
  clearTimeout(saveT);
  saveT=setTimeout(()=>{
    try{ localStorage.setItem(LS_KEY, JSON.stringify(snapshot())); }catch{}
  },250);
}

export function apply(o){
  if(!o||typeof o!=='object') return false;
  for(const k of KEYS){
    if(!(k in o)) continue;
    const v=o[k];
    if(typeof v!==typeof DEF[k]) continue;
    C[k]= k==='customPal' ? {...DEF.customPal, ...v} : v;
  }
  // sanity
  if(!(C.preset in PRESET_INT)) C.preset=DEF.preset;
  if(!(C.mouseMode in MOUSE_MODE_INT)) C.mouseMode=DEF.mouseMode;
  if(C.charsetKey!=='custom' && !(C.charsetKey in CHARSETS)) C.charsetKey=DEF.charsetKey;
  if(C.palIdx>=PALS.length||C.palIdx<-1) C.palIdx=DEF.palIdx;
  for(const k of ['bg','hi','mid','lo','dim'])
    if(!/^#[0-9a-fA-F]{6}$/.test(C.customPal[k])) C.customPal[k]=DEF.customPal[k];
  if(C.bgOverride && !/^#[0-9a-fA-F]{6}$/.test(C.bgOverride)) C.bgOverride='';
  return true;
}

export function loadPersisted(){
  // URL (#cfg=...) tem prioridade sobre localStorage
  const m=location.hash.match(/^#cfg=(.+)$/);
  if(m){
    try{ apply(JSON.parse(decodeURIComponent(m[1]))); return; }catch{}
  }
  try{
    const s=localStorage.getItem(LS_KEY);
    if(s) apply(JSON.parse(s));
  }catch{}
}

export function shareURL(){
  return location.origin+location.pathname+'#cfg='+encodeURIComponent(JSON.stringify(snapshot()));
}

export function resetState(){
  apply(structuredClone(DEF));
  C.running=true;
  history.replaceState(null,'',location.pathname+location.search);
  scheduleSave();
}
