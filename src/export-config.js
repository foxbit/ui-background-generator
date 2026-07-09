// ═══════════════════════════════════════════════════════
// EXPORT: config object
// ═══════════════════════════════════════════════════════
import { C, pal, chars } from './state.js';

const r=(v,d)=>parseFloat(v.toFixed(d));

export function buildConfig(){
  const p=pal();
  return {
    preset:C.preset, chars:chars().join(''), fontSize:C.fontSize,
    speed:C.speed, density:C.density, fade:C.fade,
    palette:{bg:p.bg,hi:p.hi,mid:p.mid,lo:p.lo,dim:p.dim},
    brightness:{floor:r(C.bfloor,2),ceil:r(C.bceil,2),gamma:r(C.bgamma,2),contrast:r(C.bcontrast,2)},
    glow:{radius:r(C.glr,1),threshold:r(C.glt,2)},
    sweep:{floor:r(C.swFloor,2),wake:r(C.swWake,2),beam:r(C.swBeam,2)},
    mouse:{mode:C.mouseMode,strength:r(C.mouseStr,2),radius:r(C.mouseRadius,2),
      falloff:r(C.mouseFalloff,2),smooth:r(C.mouseSmooth,2),velocity:r(C.mouseVel,2),
      ripple:r(C.rippleStr,2)},
    heat:{gain:r(C.heatGain,2),cooling:r(C.heatCool,1),spread:r(C.heatSpread,2),scorch:r(C.heatScorch,2)},
  };
}

export function generateConfigCode(){
  return `// ASCII Loading Editor — config\nexport const asciiConfig = ${JSON.stringify(buildConfig(),null,2)};\n`;
}
