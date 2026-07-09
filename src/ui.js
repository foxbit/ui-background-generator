// ═══════════════════════════════════════════════════════
// UI — wiring de controles, share, PNG/WebM, random
// ═══════════════════════════════════════════════════════
import { C, DEF, chars, pal, scheduleSave, snapshot, shareURL, resetState } from './state.js';
import { PALS } from './palettes.js';
import { CHARSETS } from './charsets.js';
import { PRESET_LIST, SWEEP_SET } from './presets.js';
import { getCanvas, clearHeat } from './renderer.js';
import { generateConfigCode } from './export-config.js';
import { generateComponentCode } from './export-react.js';

const $=id=>document.getElementById(id);

const SLIDERS=[
  ['bfloor','bfloor',2],['bceil','bceil',2],['bgamma','bgamma',2],['bcontrast','bcontrast',2],
  ['glr','glr',1],['glt','glt',2],
  ['swFloor','swFloor',2],['swWake','swWake',2],['swBeam','swBeam',2],
  ['fs','fontSize',0],['sp','speed',1],['dn','density',0,'%'],['fd','fade',0],
  ['mstr','mouseStr',2],['mrad','mouseRadius',2],['mfall','mouseFalloff',2],
  ['msmooth','mouseSmooth',2],['mvel','mouseVel',2],['mrip','rippleStr',2],
  ['htg','heatGain',2],['htc','heatCool',1,'s'],['hts','heatSpread',2],['htsc','heatScorch',2],
];

let statusT=0;
function msg(text){
  const st=$('ctl-status');
  st.textContent=text;
  clearTimeout(statusT);
  statusT=setTimeout(()=>st.textContent='',2500);
}

// ── Export tab ─────────────────────────────────────────
function refreshCode(){
  $('code-area').value = $('export-type').value==='config'
    ? generateConfigCode() : generateComponentCode();
}
function maybeRefresh(){
  if($('tab-export').style.display==='flex') refreshCode();
}
function changed(){ scheduleSave(); maybeRefresh(); }

// ── Sync: reflete o estado C em todos os controles ─────
export function syncUI(){
  document.querySelectorAll('[data-p]').forEach(x=>x.classList.toggle('on',x.dataset.p===C.preset));
  $('sweep-opts').classList.toggle('hidden',!SWEEP_SET.has(C.preset));

  document.querySelectorAll('.sw').forEach(s=>s.classList.toggle('on',parseInt(s.dataset.pal)===C.palIdx));
  $('custom-pal').classList.toggle('hidden',C.palIdx!==-1);
  for(const k of ['bg','hi','mid','lo','dim']) $('cp-'+k).value=C.customPal[k];

  // BG override: o picker mostra o bg efetivo; "Auto" acende quando há override
  $('bg-override').value=pal().bg;
  $('btn-bg-auto').classList.toggle('pri',!!C.bgOverride);

  $('mouse-mode').value=C.mouseMode;

  $('charset').value=C.charsetKey;
  const cc=$('charset-custom');
  cc.classList.toggle('hidden',C.charsetKey!=='custom');
  cc.value=C.customChars;

  SLIDERS.forEach(([id,key,dec,sfx])=>{
    const el=$(id);if(!el)return;
    el.value=C[key];
    const vl=$(id+'-v');
    if(vl)vl.textContent=(dec?C[key].toFixed(dec):C[key])+(sfx||'');
  });

  $('btn-pause').textContent=C.running?'Pause':'Resume';
}

// ── Download helper ────────────────────────────────────
function dl(href,name){
  const a=document.createElement('a');
  a.href=href;a.download=name;
  document.body.appendChild(a);a.click();a.remove();
}

// ── WebM recording ─────────────────────────────────────
let rec=null,chunks=[];
function toggleRec(){
  const btn=$('btn-rec');
  if(rec){ rec.stop(); return; }
  if(typeof MediaRecorder==='undefined'){ msg('MediaRecorder não suportado'); return; }
  const stream=getCanvas().captureStream(60);
  const mime=MediaRecorder.isTypeSupported('video/webm;codecs=vp9')?'video/webm;codecs=vp9':'video/webm';
  rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:8_000_000});
  chunks=[];
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  rec.onstop=()=>{
    const blob=new Blob(chunks,{type:'video/webm'});
    const url=URL.createObjectURL(blob);
    dl(url,`ascii-${C.preset}.webm`);
    setTimeout(()=>URL.revokeObjectURL(url),5000);
    rec=null;chunks=[];
    btn.textContent='⏺ WebM';btn.classList.remove('rec-on');
    msg('WebM salvo');
  };
  rec.start();
  btn.textContent='⏹ Stop';btn.classList.add('rec-on');
  msg('Gravando…');
}

// ── Random ─────────────────────────────────────────────
const rnd=(a,b)=>a+Math.random()*(b-a);
const pick=arr=>arr[Math.floor(Math.random()*arr.length)];
function randomize(){
  C.preset=pick(PRESET_LIST);
  C.palIdx=Math.floor(Math.random()*PALS.length);
  C.charsetKey=pick(Object.keys(CHARSETS));
  C.fontSize=Math.round(rnd(8,20));
  C.speed=parseFloat(rnd(0.3,3).toFixed(1));
  C.density=Math.round(rnd(60,100));
  C.bfloor=parseFloat(rnd(0.3,0.7).toFixed(2));
  C.bgamma=parseFloat(rnd(1,2.4).toFixed(2));
  C.bcontrast=parseFloat(rnd(0.8,1.6).toFixed(2));
  C.glr=parseFloat(rnd(2,6).toFixed(1));
  C.glt=parseFloat(rnd(0.7,0.95).toFixed(2));
  C.fade=Math.round(rnd(10,40));
  syncUI();changed();
  msg(`🎲 ${C.preset}`);
}

// ── Clipboard helper ───────────────────────────────────
async function copyText(txt){
  try{ await navigator.clipboard.writeText(txt); return true; }
  catch{
    const ta=document.createElement('textarea');
    ta.value=txt;ta.style.cssText='position:fixed;opacity:0';
    document.body.appendChild(ta);ta.select();
    const ok=document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

// ── Wiring ─────────────────────────────────────────────
export function initUI(){
  // tabs
  document.querySelectorAll('.tab').forEach(b=>{
    b.onclick=()=>{
      document.querySelectorAll('.tab').forEach(x=>x.classList.remove('on'));
      b.classList.add('on');
      const pane=b.dataset.tab;
      $('tab-controls').style.display=pane==='controls'?'flex':'none';
      $('tab-export').style.display=pane==='export'?'flex':'none';
      if(pane==='export')refreshCode();
    };
  });

  // presets
  document.querySelectorAll('[data-p]').forEach(b=>{
    b.onclick=()=>{
      C.preset=b.dataset.p;
      syncUI();changed();
    };
  });

  // swatches de paleta (geradas das PALS) + custom
  const row=$('pal-row');
  PALS.forEach((p,i)=>{
    const d=document.createElement('div');
    d.className='sw';d.dataset.pal=i;
    d.style.background=p.mid;d.title=`${p.hi} / ${p.mid}`;
    row.appendChild(d);
  });
  const cust=document.createElement('div');
  cust.className='sw sw-custom';cust.dataset.pal='-1';
  cust.textContent='+';cust.title='Paleta custom';
  row.appendChild(cust);
  document.querySelectorAll('.sw').forEach(sw=>{
    sw.onclick=()=>{
      C.palIdx=parseInt(sw.dataset.pal);
      syncUI();changed();
    };
  });
  for(const k of ['bg','hi','mid','lo','dim']){
    $('cp-'+k).oninput=e=>{
      C.customPal[k]=e.target.value;
      changed();
    };
  }

  // BG override
  $('bg-override').oninput=e=>{
    C.bgOverride=e.target.value;
    $('btn-bg-auto').classList.add('pri');
    changed();
  };
  $('btn-bg-auto').onclick=()=>{
    C.bgOverride='';
    syncUI();changed();
    msg('BG da paleta');
  };

  // mouse mode
  $('mouse-mode').onchange=e=>{
    C.mouseMode=e.target.value;
    changed();
  };

  // charset
  $('charset').onchange=e=>{
    C.charsetKey=e.target.value;
    syncUI();changed();
  };
  $('charset-custom').oninput=e=>{
    C.customChars=e.target.value;
    changed();
  };

  // sliders
  SLIDERS.forEach(([id,key,dec,sfx])=>{
    const el=$(id),vl=$(id+'-v');
    if(!el)return;
    el.oninput=()=>{
      C[key]=parseFloat(el.value);
      if(vl)vl.textContent=(dec?C[key].toFixed(dec):C[key])+(sfx||'');
      changed();
    };
  });

  // botões
  $('btn-pause').onclick=()=>{
    C.running=!C.running;
    $('btn-pause').textContent=C.running?'Pause':'Resume';
  };
  $('btn-reset').onclick=()=>{
    resetState();
    syncUI();maybeRefresh();
    msg('Reset');
  };
  $('btn-random').onclick=randomize;
  $('btn-share').onclick=async()=>{
    const url=shareURL();
    history.replaceState(null,'','#cfg='+encodeURIComponent(JSON.stringify(snapshot())));
    msg(await copyText(url)?'Link copiado!':'Falha ao copiar');
  };
  $('btn-png').onclick=()=>{
    dl(getCanvas().toDataURL('image/png'),`ascii-${C.preset}.png`);
    msg('PNG salvo');
  };
  $('btn-rec').onclick=toggleRec;
  $('btn-heat-clear').onclick=()=>{ clearHeat(); msg('Heat limpo'); };

  // export tab
  $('export-type').onchange=refreshCode;
  $('btn-copy-code').onclick=async()=>{
    const ok=await copyText($('code-area').value);
    const st=$('status');
    st.textContent=ok?'Copied!':'Copy failed';
    setTimeout(()=>st.textContent='',2000);
  };

  syncUI();
}
