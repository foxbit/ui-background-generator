// ═══════════════════════════════════════════════════════
// PERF — gráfico de frametime e stats da bottom bar
// ═══════════════════════════════════════════════════════
const PL=120;
const msH=new Float32Array(PL);
let pIdx=0, lastPU=0, fpsAcc=0;

let perfCanvas, pCtx, bottomBar;
let elFps, elMs, elCells, elRes;

export function initPerf(){
  perfCanvas=document.getElementById('perf-canvas');
  pCtx=perfCanvas.getContext('2d');
  bottomBar=document.getElementById('bottom-bar');
  elFps=document.getElementById('p-fps');
  elMs=document.getElementById('p-ms');
  elCells=document.getElementById('p-cells');
  elRes=document.getElementById('p-res');
  new ResizeObserver(syncPC).observe(bottomBar);
  syncPC();
}

function syncPC(){
  const r=bottomBar.getBoundingClientRect();
  perfCanvas.width=Math.max(40,Math.floor(r.width-260));
  perfCanvas.height=22;
}

function drawPerf(){
  const pw=perfCanvas.width,ph=perfCanvas.height;
  pCtx.clearRect(0,0,pw,ph);
  // frametime (escala máx 16ms = orçamento de 60fps)
  pCtx.beginPath();pCtx.strokeStyle='#6a7482';pCtx.lineWidth=1.5;
  for(let i=0;i<PL;i++){const x=i/PL*pw,v=msH[(pIdx+i)%PL];i===0?pCtx.moveTo(x,ph-Math.min(v/16,1)*ph):pCtx.lineTo(x,ph-Math.min(v/16,1)*ph);}
  pCtx.stroke();
  // linha de orçamento 16ms
  pCtx.beginPath();pCtx.strokeStyle='#3a3f46';pCtx.lineWidth=0.5;pCtx.setLineDash([3,3]);
  pCtx.moveTo(0,0);pCtx.lineTo(pw,0);
  pCtx.stroke();pCtx.setLineDash([]);
}

// chamado todo frame; atualiza os stats a cada 500ms
export function tickPerf(now, frameMs, canvas, cellPx){
  fpsAcc++;
  if(now-lastPU>500){
    const fps=Math.round(fpsAcc/((now-lastPU)/1000));
    msH[pIdx]=frameMs; pIdx=(pIdx+1)%PL;
    elFps.textContent=fps;
    elMs.textContent=frameMs.toFixed(1);
    elCells.textContent=`${Math.floor(canvas.width/cellPx)}×${Math.floor(canvas.height/cellPx)}`;
    elRes.textContent=`${canvas.width}×${canvas.height}`;
    fpsAcc=0;lastPU=now;drawPerf();
  }
}
