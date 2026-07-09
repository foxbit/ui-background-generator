// ═══════════════════════════════════════════════════════
// MAIN — boot + loop de animação
// ═══════════════════════════════════════════════════════
import { C, loadPersisted } from './state.js';
import { initGL, render, getCanvas } from './renderer.js';
import { initPerf, tickPerf } from './perf.js';
import { initUI } from './ui.js';

let t=0, lastT=0;

function frame(now){
  if(!C.running){ lastT=0; requestAnimationFrame(frame); return; }

  // tempo desacoplado do framerate
  const dt = lastT ? (now - lastT) / 1000 : 0;
  lastT = now;
  t += C.speed * dt;

  const fs=performance.now();
  render(t, dt);
  const fms=performance.now()-fs;

  tickPerf(now, fms, getCanvas(), C.fontSize);
  requestAnimationFrame(frame);
}

try{
  loadPersisted();
  if(!initGL(document.getElementById('gl-canvas'), document.getElementById('cw')))
    throw new Error('WebGL init failed');
  initPerf();
  initUI();
  requestAnimationFrame(frame);
}catch(e){
  document.getElementById('cw').innerHTML=
    `<div style="color:#c97d7d;padding:20px;font-family:monospace;font-size:12px">
    WebGL error: ${e.message}<br><br>Try a different browser (Chrome/Firefox/Safari all support WebGL).
    </div>`;
  console.error(e);
}
