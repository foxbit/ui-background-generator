// ═══════════════════════════════════════════════════════
// RENDERER — WebGL, glyph atlas, fade trails e mouse
// ═══════════════════════════════════════════════════════
import { C, pal, chars, MOUSE_MODE_INT } from './state.js';
import { hexToVec3 } from './palettes.js';
import { PRESET_INT } from './presets.js';

const ATLAS_W = 32;   // px por célula no atlas
const ATLAS_H = 32;

let gl, glCanvas, wrap;
let prog, fadeProg, quadBuf;
const uniforms = {};
let uFadeColor, aFadePos, aPos;
let atlasTex = null, atlasCharCount = 0, atlasKey = '';

// mouse: alvo cru + posição suavizada + presença (fade in/out) + velocidade
let mTarget = null;   // {x,y} normalizado top-down, null = fora do canvas
let mPos = null;      // posição suavizada que o shader vê
let mPrev = null;     // alvo do frame anterior (p/ velocidade)
let mPresence = 0;    // 0..1, esvanece ao sair do canvas
let mSpeed = 0;       // velocidade suavizada (unidades norm./s)

// ondas de clique ativas: {x, y, age}
const MAX_RIPPLES = 6;
const RIPPLE_LIFE = 1.2;
let ripples = [];
const rippleArr = new Float32Array(MAX_RIPPLES*3);

// heat: ping-pong de FBOs, 1 texel por célula do grid
let heatProg, aHeatPos;
const heatUni = {};
const heatTex = [null,null], heatFbo = [null,null];
let heatSrc = 0, heatW = 0, heatH = 0, heatType = null;

const VERT = `
attribute vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

// Quad de fade: desenha a cor de fundo com alpha parcial sobre o
// frame anterior (preserveDrawingBuffer) → trails controlados pelo slider Fade
const FADE_FRAG = `
precision mediump float;
uniform vec4 u_color;
void main(){ gl_FragColor = u_color; }
`;

// Simulação de calor (ping-pong): 1 texel por célula do grid.
// Lê o estado anterior, aplica cooling e injeta calor sob o cursor.
const HEAT_FRAG = `
precision mediump float;
uniform sampler2D u_prev;
uniform vec2  u_grid;    // cols, rows do grid de células
uniform vec2  u_mouse;   // normalizado top-down (fora: -10)
uniform float u_gain;
uniform float u_radius;
uniform float u_dt;
uniform float u_cool;    // segundos até esfriar; <0.01 = permanente
uniform float u_spread;  // difusão para os vizinhos (0 = traço nítido)
uniform float u_aspect;
void main(){
  vec2 uv = gl_FragCoord.xy / u_grid;          // bottom-up (espaço da textura)
  float heat = texture2D(u_prev, uv).r;
  // difusão: mistura com a média dos 4 vizinhos — o calor se alastra
  if(u_spread>0.001){
    vec2 tx = 1.0/u_grid;
    float n = texture2D(u_prev, uv+vec2(tx.x,0.0)).r
            + texture2D(u_prev, uv-vec2(tx.x,0.0)).r
            + texture2D(u_prev, uv+vec2(0.0,tx.y)).r
            + texture2D(u_prev, uv-vec2(0.0,tx.y)).r;
    heat = mix(heat, n*0.25, clamp(u_spread*u_dt*20.0, 0.0, 0.9));
  }
  // cooling subtrativo: chega a zero de verdade mesmo em 8 bits
  if(u_cool>0.01) heat = max(0.0, heat - u_dt/u_cool);
  if(u_mouse.x>-5.0 && u_gain>0.001){
    vec2 uvt = vec2(uv.x, 1.0-uv.y);           // top-down p/ casar com o mouse
    vec2 d = (uvt-u_mouse)*vec2(u_aspect,1.0);
    float infl = exp(-dot(d,d)/(u_radius*u_radius*0.25));
    heat = min(1.0, heat + infl*u_gain*u_dt*8.0);
  }
  gl_FragColor = vec4(heat,0.0,0.0,1.0);
}
`;

// O fragment shader:
// 1. Computa (col,row) a partir de gl_FragCoord e do tamanho da célula
// 2. Avalia a field function do preset para a célula → brilho v (0..1)
// 3. Aplica influência do mouse (blob gaussiano sob o cursor)
// 4. Aplica pipeline de brilho (contraste / gamma / floor-ceil)
// 5. Seleciona o char pelo brilho → índice no atlas
// 6. Amostra o atlas (UV intra-célula, charIndex) → máscara do glifo
// 7. Colore: cor da paleta × máscara, glow para células brilhantes
const FRAG = `
precision highp float;

uniform vec2  u_res;
uniform float u_t;
uniform int   u_preset;
uniform float u_density;
uniform float u_bfloor, u_bceil, u_bgamma, u_bcontrast;
uniform float u_glr, u_glt;
uniform float u_swFloor, u_swWake, u_swBeam;
uniform float u_cellW, u_cellH;
uniform int   u_nchars;
uniform sampler2D u_atlas;
uniform vec3  u_hi, u_mid, u_lo, u_dim, u_bg;
uniform vec2  u_mouse;      // posição normalizada top-down (fora: -10)
uniform float u_mouseStr;   // força efetiva (já inclui presença + velocity boost)
uniform int   u_mouseMode;  // 0 glow, 1 erase, 2 repel, 3 attract, 4 warp, 5 scramble
uniform float u_mouseRadius;
uniform float u_mouseFall;  // expoente do falloff (suave=4 .. duro=0.25)
uniform vec3  u_ripples[6]; // ondas de clique: x, y, idade em s (idade<0 = inativa)
uniform float u_rippleStr;
uniform sampler2D u_heat;   // mapa de calor (1 texel por célula, bottom-up)
uniform float u_heatOn;
uniform float u_scorch;     // calor alto puxa a cor p/ o "quente"
uniform vec3  u_hotCol;     // cor do calor máximo: branco em bg escuro, tinta em bg claro

// ── Noise ─────────────────────────────────────────────
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float snoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*(3.0-2.0*f);
  return mix(
    mix(hash(i), hash(i+vec2(1,0)), u.x),
    mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
}
float fbm2(vec2 p){ return snoise(p)*.5 + snoise(p*2.1+vec2(1.7,9.2))*.25 + snoise(p*4.41+vec2(8.3,2.8))*.125; }

// ── Field functions (uma por preset) ──────────────────
float field(vec2 uv, float t){
  vec2 nxy = uv - 0.5;
  float dist = length(nxy);
  float ang  = atan(nxy.y, nxy.x);
  float cols = u_res.x / u_cellW;
  float rows = u_res.y / u_cellH;

  // 0  wave
  if(u_preset==0){
    float a = sin(uv.x*6.2832*2.5 - t*2.2) * cos(uv.y*6.2832*1.25 + t*0.7);
    float b = sin(dist*14.0 - t*3.0);
    return (a*0.55 + b*0.45 + 1.0)*0.5;
  }
  // 1  rain
  if(u_preset==1){
    float seed = mod(uv.x*cols*137.508, 100.0);
    float head = mod(t*(0.4+seed*0.008)+seed, rows);
    float row  = uv.y * rows;
    return max(0.0, 1.0-abs(row-head)/(rows*0.18)) * (sin(uv.x*cols*0.3+t*3.0)*0.1+0.9);
  }
  // 2  radial
  if(u_preset==2)
    return max(0.0, sin(dist*22.0-t*3.0+ang*4.0+cos(t*0.5)*2.0)*(1.0-dist*1.8));
  // 3  scan
  if(u_preset==3){
    float d = abs(uv.y - mod(t*0.25, 1.0));
    return max(0.0, 1.0-d*rows*0.5)*0.9 + sin(uv.x*cols*0.4+uv.y*rows*0.3+t)*0.06+0.04;
  }
  // 4  noise
  if(u_preset==4)
    return (sin(uv.x*12.0+t*0.4)*cos(uv.y*16.0-t*0.3) + sin(uv.x*6.0+uv.y*11.0+t*0.7) + 2.0)*0.25;
  // 5  pulse
  if(u_preset==5){
    float d = dist;
    return ((sin(d*0.8-t*4.0)*exp(-d*0.04))+1.0)*0.5*(1.0-d*0.7);
  }
  // 6  spiral
  if(u_preset==6)
    return (sin(ang+dist*8.0-t*2.0)*0.5+0.5)*exp(-dist*2.5);
  // 7  lattice
  if(u_preset==7){
    float gx=sin(uv.x*18.85+t*1.5), gy=sin(uv.y*18.85-t*1.2);
    return abs(gx*gy)*(sin(t*0.8)*0.3+0.7);
  }
  // 8  shock
  if(u_preset==8){
    float w = mod(t*8.0, 0.707);
    return max(0.0,1.0-abs(dist-w)*5.0)*max(0.0,1.0-w*1.41);
  }
  // 9  columns
  if(u_preset==9){
    float seed=mod(uv.x*cols*73.1,100.0);
    float h=(0.4+seed*0.005)*(sin(t*0.8+seed*0.1)*0.3+0.7);
    float fill=1.0-uv.y;
    return fill<h ? fill/h*(0.8+sin(t*2.0+uv.x*cols*0.5)*0.2) : 0.0;
  }
  // 10 vortex
  if(u_preset==10)
    return (sin(ang*4.0+dist*8.0-t*2.0)*0.5+0.5)*(1.0-dist*1.4);
  // 11-14 sweeps
  if(u_preset>=11 && u_preset<=14){
    float pos;
    if(u_preset==11) pos=uv.x;
    else if(u_preset==12) pos=uv.y;
    else if(u_preset==13) pos=(uv.x+uv.y)*0.5;
    else                  pos=(1.0-uv.x+uv.y)*0.5;
    float prog=mod(t*0.35,1.0);
    float beam=max(0.0,1.0-abs(pos-prog)*cols*u_swBeam);
    float wake=pos<prog?max(0.0,(prog-pos)*1.5)*u_swWake:0.0;
    return max(u_swFloor,max(beam,wake));
  }
  // 15 breath
  if(u_preset==15){
    float br=sin(t*1.4)*0.5+0.5;
    float org=fbm2(nxy*3.0+vec2(t*0.1,-t*0.08))*0.3;
    float shape=exp(-dist*dist*7.0*(1.2+br*2.8));
    return min(1.0, shape*(1.0+org*1.5));
  }
  // 16 mycelium
  if(u_preset==16){
    vec2 warp=vec2(fbm2(uv*4.0+vec2(t*0.06,-t*0.04)), fbm2(uv*4.0+vec2(100.0+t*0.05,100.0+t*0.07)));
    vec2 wu=uv+0.4*(warp-0.5);
    float br=fbm2(wu*6.0+vec2(t*0.03,t*0.02));
    float str=max(0.0,br-0.35)/0.65;
    return str*(0.5+(sin(br*20.0-t*2.0)*0.5+0.5)*0.5);
  }
  // 17 heartbeat
  if(u_preset==17){
    float cyc=mod(t*1.2,1.0);
    float beat=0.0;
    if(cyc<0.08) beat=sin(cyc/0.08*3.14159);
    else if(cyc<0.18) beat=sin((cyc-0.1)/0.08*3.14159)*0.6;
    float tissue=fbm2(nxy*5.0+vec2(t*0.04,t*0.03))*0.18;
    return min(1.0, max(0.0,beat-dist*2.5)*exp(-dist*3.0)*1.2 + tissue);
  }
  // 18 membrane
  if(u_preset==18){
    float wob=fbm2(vec2(cos(ang)*2.0+t*0.08,sin(ang)*2.0+t*0.06))*0.15;
    float mem=0.32+wob;
    float wall=exp(-pow((dist-mem)*18.0,2.0));
    float interior=dist<mem-0.04?fbm2(nxy*6.0+vec2(t*0.05,-t*0.04))*0.25:0.0;
    return min(1.0, wall*(0.6+(sin(t*2.2)*0.5+0.5)*0.4)+interior);
  }
  // 19 synapse
  if(u_preset==19){
    float v=0.0;
    for(int i=0;i<6;i++){
      float fi2=float(i);
      vec2 node=vec2(
        0.15+fract(sin(fi2*73.1)*43758.5)*0.7,
        0.15+fract(cos(fi2*31.4)*21953.1)*0.7
      );
      float d=length(uv-node);
      float fire=mod(t*(0.7+fi2*0.13)+fi2*1.7,3.0);
      float burst=fire<0.15?sin(fire/0.15*3.14159):0.0;
      v=max(v,exp(-d*d*cols*rows*0.6)*burst);
      for(int j=0;j<6;j++){
        if(j==i) continue;
        float fj=float(j);
        vec2 node2=vec2(
          0.15+fract(sin(fj*73.1)*43758.5)*0.7,
          0.15+fract(cos(fj*31.4)*21953.1)*0.7
        );
        float edgeLen=length(node2-node);
        if(edgeLen>0.35) continue;
        float sig=mod(t*0.22+fi2*0.5,1.0);
        vec2 sigPos=node+normalize(node2-node)*sig*edgeLen;
        float sd=length(uv-sigPos);
        v=max(v,exp(-sd*sd*cols*rows*2.0)*0.9);
      }
    }
    return min(1.0,v);
  }
  // 20 bioRack
  if(u_preset==20){
    float org=fbm2(uv*3.0+vec2(t*0.04,-t*0.05));
    float env=sin(t*1.1+uv.y*6.2832*1.15)*0.4+0.6;
    float seed=mod(uv.y*rows*137.5,100.0);
    float bp=mod(t*(0.6+seed*0.008)+seed, cols)/cols;
    float pkt=max(0.0,1.0-abs(uv.x-bp)*cols*0.7)*0.85;
    float lp=mod(uv.x*cols*73.1+uv.y*rows*31.4,100.0);
    float led=sin(t*(0.5+lp*0.03)+lp)>0.65?0.7+org*0.3:0.0;
    return min(1.0,max(org*0.12*env,max(pkt*env,led*env)));
  }
  // 21 divine
  if(u_preset==21){
    float phi=1.618;
    float sp1=sin(dist*25.13-t*1.5+ang*phi*3.0);
    float sp2=sin(dist*40.84-t*1.1-ang*phi*2.0);
    float fl=sin(ang*6.0+t*0.4)*0.5+sin(dist*22.0-t*2.0)*0.5;
    float ctr=exp(-dist*dist*12.0);
    float fld=(sp1*0.3+sp2*0.3+fl*0.4+1.0)*0.5*(1.0-dist*1.1);
    return min(1.0,max(ctr,fld*(sin(t*0.7)*0.08+0.92)));
  }
  // 22 alien
  if(u_preset==22){
    float wx=uv.x+sin(uv.y*7.3+t*0.6)*0.12;
    float wy=uv.y+sin(uv.x*5.7+t*0.5)*0.12;
    float a=sin(wx*17.3-t*2.1)*cos(wy*11.7+t*1.8);
    float b=sin((wx+wy)*9.1+t*1.3)*cos((wx-wy)*13.3-t*0.9);
    float raw=(a*0.35+b*0.35+fbm2(vec2(wx*5.0+t*0.08,wy*7.0-t*0.06))*0.3+1.0)*0.5;
    float sig=max(0.0,raw-0.42)/0.58;
    float scan=exp(-pow((wy-mod(t*0.13,1.0))*rows*0.5,2.0))*0.4;
    return min(1.0,sig*0.7+scan);
  }
  // 23 groundRack — bioRack esmaecendo de baixo para cima
  if(u_preset==23){
    float fade=pow(uv.y, 2.0);
    float org=fbm2(uv*3.0+vec2(t*0.04,-t*0.05));
    float env=sin(t*1.1+uv.y*6.2832*1.15)*0.4+0.6;
    float seed=mod(uv.y*rows*137.5,100.0);
    float bp=mod(t*(0.6+seed*0.008)+seed,cols)/cols;
    float pkt=max(0.0,1.0-abs(uv.x-bp)*cols*0.7)*0.85;
    float lp=mod(uv.x*cols*73.1+uv.y*rows*31.4,100.0);
    float led=sin(t*(0.5+lp*0.03)+lp)>0.65?0.7+org*0.3:0.0;
    return min(1.0,max(org*0.12*env,max(pkt*env,led*env)))*(1.0-fade);
  }
  return 0.0;
}

// ── Pipeline de brilho ─────────────────────────────────
float brighten(float v){
  float x=clamp((v-0.5)*u_bcontrast+0.5, 0.0, 1.0);
  x=pow(x, 1.0/u_bgamma);
  return clamp(u_bfloor+x*(u_bceil-u_bfloor), 0.0, 1.0);
}

// ── Falloff do mouse ───────────────────────────────────
// 1 no cursor → 0 na borda do raio; expoente controla a dureza da borda
float mouseFall(float d){
  float x=clamp(1.0-d/u_mouseRadius, 0.0, 1.0);
  return pow(x, u_mouseFall);
}

// ── Main ──────────────────────────────────────────────
void main(){
  vec2 cellIdx = floor(gl_FragCoord.xy / vec2(u_cellW, u_cellH));
  vec2 cellCount = floor(u_res / vec2(u_cellW, u_cellH));

  vec2 uv = (cellIdx + 0.5) / cellCount;
  uv.y = 1.0 - uv.y;

  // Influência do mouse: minf = 0..1 dentro do raio
  float minf=0.0;
  vec2 uvf=uv;
  float tf=u_t;
  if(u_mouseStr>0.001 && u_mouse.x>-5.0){
    float aspect=u_res.x/u_res.y;
    vec2 mdv=(uv-u_mouse)*vec2(aspect,1.0);
    float mdist=length(mdv);
    minf=mouseFall(mdist)*u_mouseStr;
    // repel/attract: desloca o campo antes de avaliá-lo (lente)
    if((u_mouseMode==2||u_mouseMode==3) && minf>0.001){
      vec2 dir=mdv/max(mdist,0.0001);
      dir.x/=aspect;
      uvf+=(u_mouseMode==2?1.0:-1.0)*dir*minf*u_mouseRadius*0.8;
    }
    // time-warp: o tempo local "atrasa" perto do cursor
    if(u_mouseMode==4) tf=u_t-minf*3.0;
  }

  float raw = field(uvf, tf);

  if(u_mouseMode==0) raw=max(raw, minf);           // glow: acende
  else if(u_mouseMode==1) raw*=(1.0-minf);         // erase: apaga
  else if(u_mouseMode==5) raw=max(raw, minf*0.25); // scramble: leve reveal p/ ver o glitch

  // Ondas de clique: anéis expansivos que morrem em ~1.2s
  if(u_rippleStr>0.001){
    float ra=u_res.x/u_res.y;
    float rip=0.0;
    for(int i=0;i<6;i++){
      float age=u_ripples[i].z;
      if(age<0.0) continue;
      vec2 rd=(uv-u_ripples[i].xy)*vec2(ra,1.0);
      float d=length(rd);
      float front=age*0.9;                       // frente de onda expande a 0.9 un/s
      float ring=exp(-pow((d-front)*16.0,2.0));  // anel gaussiano fino
      float life=max(0.0,1.0-age/1.2);           // decai até sumir
      rip=max(rip,ring*life);
    }
    raw=max(raw,rip*u_rippleStr);
  }

  // Heat: rastro persistente acumulado pelo cursor
  float hscorch=0.0;
  if(u_heatOn>0.5){
    float ht=texture2D(u_heat, vec2(uv.x, 1.0-uv.y)).r;
    raw=max(raw, ht);
    hscorch=ht*u_scorch;
  }

  bool isSweep = u_preset>=11 && u_preset<=14;
  float thresh = 1.0 - u_density/100.0;
  float v = isSweep ? raw : (raw>thresh ? raw : 0.0);

  v = brighten(v);
  if(v < u_bfloor && !isSweep){ discard; }

  int charIdx = int(clamp(floor(v * float(u_nchars)), 0.0, float(u_nchars)-1.0));

  // scramble: perto do cursor os glifos "fervem" trocando aleatoriamente
  if(u_mouseMode==5 && minf>0.003){
    float h=hash(cellIdx+floor(u_t*24.0));
    if(h<minf){
      charIdx=int(clamp(floor(hash(cellIdx*3.7+floor(u_t*24.0)+13.0)*float(u_nchars)), 0.0, float(u_nchars)-1.0));
    }
  }

  vec2 cellUV = fract(gl_FragCoord.xy / vec2(u_cellW, u_cellH));
  cellUV.y = 1.0 - cellUV.y;

  float atlasV = (float(charIdx) + cellUV.y) / float(u_nchars);
  float glyphAlpha = texture2D(u_atlas, vec2(cellUV.x, atlasV)).r;
  if(glyphAlpha < 0.04) discard;

  vec3 col;
  if(v>0.82)      col=u_hi;
  else if(v>0.55) col=u_mid;
  else if(v>0.28) col=u_lo;
  else            col=u_dim;

  // scorch: rampa "brasa" — calor médio → cor hi, calor alto → u_hotCol
  if(hscorch>0.01){
    vec3 hot=mix(u_hi, u_hotCol, clamp(hscorch*1.5-0.5, 0.0, 1.0));
    col=mix(col, hot, clamp(hscorch*1.2, 0.0, 1.0));
  }

  float glow=0.0;
  if(v>=u_glt && u_glr>0.0){
    vec2 cp = cellUV - 0.5;
    float r2 = length(cp);
    glow = (1.0-r2*2.0)*((v-u_glt)/(1.0-u_glt+0.001))*u_glr*0.25;
    glow = max(0.0, glow);
  }

  float vis = max(v, u_bfloor);
  // Alpha reto com curva α²: em bg escuro compõe como o look clássico
  // (col·α²), em bg claro as bordas interpolam glifo↔fundo sem passar
  // pelo preto (evita halos escuros em fundo branco)
  float alpha = clamp(glyphAlpha * vis + glow, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha*alpha);
}
`;

function compileShader(type, src){
  const s=gl.createShader(type);
  gl.shaderSource(s,src); gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
    throw new Error('Shader error:\n'+gl.getShaderInfoLog(s));
  }
  return s;
}

function linkProgram(vertSrc, fragSrc){
  const p=gl.createProgram();
  gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vertSrc));
  gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fragSrc));
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))
    throw new Error('Link error: '+gl.getProgramInfoLog(p));
  return p;
}

export function initGL(canvas, wrapEl){
  glCanvas=canvas; wrap=wrapEl;
  // preserveDrawingBuffer: necessário para trails (Fade) e export PNG
  gl=glCanvas.getContext('webgl',{antialias:false,alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:true});
  if(!gl) return false;
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  prog=linkProgram(VERT, FRAG);
  fadeProg=linkProgram(VERT, FADE_FRAG);
  heatProg=linkProgram(VERT, HEAT_FRAG);
  ['u_prev','u_grid','u_mouse','u_gain','u_radius','u_dt','u_cool','u_spread','u_aspect']
    .forEach(n=>heatUni[n]=gl.getUniformLocation(heatProg,n));
  aHeatPos=gl.getAttribLocation(heatProg,'a_pos');
  detectHeatFormat();

  quadBuf=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);

  const uNames=['u_res','u_t','u_preset','u_density','u_bfloor','u_bceil','u_bgamma',
    'u_bcontrast','u_glr','u_glt','u_swFloor','u_swWake','u_swBeam',
    'u_cellW','u_cellH','u_nchars','u_atlas','u_hi','u_mid','u_lo','u_dim','u_bg',
    'u_mouse','u_mouseStr','u_mouseMode','u_mouseRadius','u_mouseFall',
    'u_rippleStr','u_heat','u_heatOn','u_scorch','u_hotCol'];
  uNames.forEach(n=>uniforms[n]=gl.getUniformLocation(prog,n));
  uniforms['u_ripples']=gl.getUniformLocation(prog,'u_ripples[0]');
  aPos=gl.getAttribLocation(prog,'a_pos');
  uFadeColor=gl.getUniformLocation(fadeProg,'u_color');
  aFadePos=gl.getAttribLocation(fadeProg,'a_pos');

  // mouse tracking (normalizado top-down, como o uv do shader)
  wrap.addEventListener('pointermove',e=>{
    const r=wrap.getBoundingClientRect();
    mTarget={x:(e.clientX-r.left)/r.width, y:(e.clientY-r.top)/r.height};
  });
  wrap.addEventListener('pointerleave',()=>{ mTarget=null; });
  wrap.addEventListener('pointerdown',e=>{
    if(C.rippleStr<=0.001) return;
    const r=wrap.getBoundingClientRect();
    ripples.push({x:(e.clientX-r.left)/r.width, y:(e.clientY-r.top)/r.height, age:0});
    if(ripples.length>MAX_RIPPLES) ripples.shift();
  });

  buildAtlas();
  return true;
}

export function getCanvas(){ return glCanvas; }

// ── Heat: infraestrutura ping-pong ─────────────────────
// Prefere half-float (decay suave); cai para 8 bits se o
// dispositivo não renderiza em float (o cooling subtrativo
// do shader garante que chega a zero nos dois formatos).
function detectHeatFormat(){
  const ext=gl.getExtension('OES_texture_half_float');
  if(ext){
    const t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,4,4,0,gl.RGBA,ext.HALF_FLOAT_OES,null);
    const f=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);
    const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.deleteFramebuffer(f); gl.deleteTexture(t);
    if(ok){ heatType=ext.HALF_FLOAT_OES; return; }
  }
  heatType=gl.UNSIGNED_BYTE;
}

// (Re)cria os dois alvos quando o grid muda de tamanho (resize/fontSize)
function ensureHeatTargets(cols,rows){
  if(cols===heatW && rows===heatH && heatTex[0]) return;
  heatW=cols; heatH=rows;
  for(let i=0;i<2;i++){
    if(!heatTex[i]) heatTex[i]=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,heatTex[i]);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,cols,rows,0,gl.RGBA,heatType,null);
    if(!heatFbo[i]) heatFbo[i]=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,heatFbo[i]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,heatTex[i],0);
    gl.clearColor(0,0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}

export function clearHeat(){
  if(!heatTex[0]) return;
  for(let i=0;i<2;i++){
    gl.bindFramebuffer(gl.FRAMEBUFFER,heatFbo[i]);
    gl.clearColor(0,0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
}

// ── Atlas: rasteriza glifos uma vez, shader amostra ────
function buildAtlas(){
  const cs=chars();
  const n=cs.length;
  atlasCharCount=n;
  atlasKey=cs.join('');

  const ac=document.createElement('canvas');
  ac.width=ATLAS_W; ac.height=ATLAS_H*n;
  const ax=ac.getContext('2d');
  ax.clearRect(0,0,ATLAS_W,ATLAS_H*n);

  const glyphPx=Math.floor(ATLAS_W*0.82);
  ax.font=`${glyphPx}px monospace`;
  ax.textBaseline='middle';
  ax.textAlign='center';
  ax.fillStyle='#fff';
  for(let i=0;i<n;i++) ax.fillText(cs[i], ATLAS_W/2, i*ATLAS_H+ATLAS_H/2);

  if(!atlasTex) atlasTex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,atlasTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,ac);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
}

function ensureAtlas(){
  if(chars().join('')!==atlasKey) buildAtlas();
}

// Atualiza posição suavizada, presença e velocidade do mouse.
// Devolve a força efetiva (strength × presença × velocity boost).
function updateMouse(dt){
  const step=dt||0.016;
  if(mTarget){
    if(!mPos) mPos={...mTarget};
    else{
      // smooth 0 → segue instantâneo (rate 30); 1 → cursor "pesado" (rate 2)
      const rate=30-28*C.mouseSmooth;
      const k=1-Math.exp(-step*rate);
      mPos.x+=(mTarget.x-mPos.x)*k;
      mPos.y+=(mTarget.y-mPos.y)*k;
    }
    if(mPrev){
      const inst=Math.hypot(mTarget.x-mPrev.x, mTarget.y-mPrev.y)/step;
      mSpeed+=(inst-mSpeed)*0.2;
    }
    mPrev={...mTarget};
  }else{
    mPrev=null;
    mSpeed*=0.9;
  }
  const kp=1-Math.exp(-step*6);
  mPresence+=((mTarget?1:0)-mPresence)*kp;
  // velocity boost: 0 = força constante; 1 = força totalmente guiada pela velocidade
  const velFactor=(1-C.mouseVel)+C.mouseVel*Math.min(1, mSpeed/1.2);
  return C.mouseStr*mPresence*velFactor;
}

// Avança a idade das ondas e preenche o array de uniforms (idade -1 = slot vazio)
function updateRipples(dt){
  const step=dt||0.016;
  ripples.forEach(rp=>rp.age+=step);
  ripples=ripples.filter(rp=>rp.age<=RIPPLE_LIFE);
  rippleArr.fill(0);
  for(let i=0;i<MAX_RIPPLES;i++){
    if(i<ripples.length){
      rippleArr[i*3]=ripples[i].x;
      rippleArr[i*3+1]=ripples[i].y;
      rippleArr[i*3+2]=ripples[i].age;
    }else{
      rippleArr[i*3+2]=-1;
    }
  }
}

// ── Render de um frame ─────────────────────────────────
export function render(t, dt){
  const rct=wrap.getBoundingClientRect();
  const dpr=window.devicePixelRatio||1;
  const W=Math.round(rct.width*dpr), H=Math.round(rct.height*dpr);
  const p=pal();
  const bg=hexToVec3(p.bg);

  if(glCanvas.width!==W||glCanvas.height!==H){
    glCanvas.width=W; glCanvas.height=H;
    gl.viewport(0,0,W,H);
    // resize limpa o buffer: repõe o fundo opaco
    gl.clearColor(bg[0],bg[1],bg[2],1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  ensureAtlas();

  const effStr=updateMouse(dt);
  const showMouse=mPos&&mPresence>0.005;

  // Heat pass: simulação ping-pong num grid de 1 texel por célula
  const heatOn=C.heatGain>0.001;
  if(heatOn){
    const cols=Math.max(1,Math.floor(W/C.fontSize));
    const rows=Math.max(1,Math.floor(H/C.fontSize));
    ensureHeatTargets(cols,rows);
    gl.disable(gl.BLEND);
    gl.useProgram(heatProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER,heatFbo[1-heatSrc]);
    gl.viewport(0,0,heatW,heatH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,heatTex[heatSrc]);
    gl.uniform1i(heatUni['u_prev'],0);
    gl.uniform2f(heatUni['u_grid'],heatW,heatH);
    gl.uniform2f(heatUni['u_mouse'], showMouse?mPos.x:-10, showMouse?mPos.y:-10);
    gl.uniform1f(heatUni['u_gain'],C.heatGain);
    gl.uniform1f(heatUni['u_radius'],C.mouseRadius);
    gl.uniform1f(heatUni['u_dt'],dt||0.016);
    gl.uniform1f(heatUni['u_cool'],C.heatCool);
    gl.uniform1f(heatUni['u_spread'],C.heatSpread);
    gl.uniform1f(heatUni['u_aspect'],W/H);
    gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);
    gl.enableVertexAttribArray(aHeatPos);
    gl.vertexAttribPointer(aHeatPos,2,gl.FLOAT,false,0,0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    heatSrc=1-heatSrc; // o destino vira a fonte do próximo frame
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,W,H);
    gl.enable(gl.BLEND);
  }

  // Fade pass: quad da cor de fundo com alpha = fade/40.
  // fade=40 → alpha 1 (sem trail, comportamento clássico); fade baixo → trails longos
  const fadeA=Math.min(1, Math.max(0.02, C.fade/40));
  gl.useProgram(fadeProg);
  gl.uniform4f(uFadeColor,bg[0],bg[1],bg[2],fadeA);
  gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);
  gl.enableVertexAttribArray(aFadePos);
  gl.vertexAttribPointer(aFadePos,2,gl.FLOAT,false,0,0);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);

  // Glyph pass
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,atlasTex);
  gl.uniform1i(uniforms['u_atlas'],0);

  const cw=C.fontSize, ch=C.fontSize;
  gl.uniform2f(uniforms['u_res'],W,H);
  gl.uniform1f(uniforms['u_t'],t);
  gl.uniform1i(uniforms['u_preset'],PRESET_INT[C.preset]??21);
  gl.uniform1f(uniforms['u_density'],C.density);
  gl.uniform1f(uniforms['u_bfloor'],C.bfloor);
  gl.uniform1f(uniforms['u_bceil'],C.bceil);
  gl.uniform1f(uniforms['u_bgamma'],C.bgamma);
  gl.uniform1f(uniforms['u_bcontrast'],C.bcontrast);
  // glow escala pela luminância do fundo: bg escuro = glow pleno,
  // bg claro = glow some (brilho aditivo não faz sentido sobre branco)
  const lum=0.2126*bg[0]+0.7152*bg[1]+0.0722*bg[2];
  const glowScale=lum<=0.5?1:Math.max(0,1-(lum-0.5)*2);
  gl.uniform1f(uniforms['u_glr'],C.glr*glowScale);
  gl.uniform1f(uniforms['u_glt'],C.glt);
  gl.uniform1f(uniforms['u_swFloor'],C.swFloor);
  gl.uniform1f(uniforms['u_swWake'],C.swWake);
  gl.uniform1f(uniforms['u_swBeam'],C.swBeam);
  gl.uniform1f(uniforms['u_cellW'],cw);
  gl.uniform1f(uniforms['u_cellH'],ch);
  gl.uniform1i(uniforms['u_nchars'],atlasCharCount);

  // heat na unidade 1 (atlas fica na 0); bind dummy quando desligado
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, heatOn&&heatTex[heatSrc]?heatTex[heatSrc]:atlasTex);
  gl.uniform1i(uniforms['u_heat'],1);
  gl.uniform1f(uniforms['u_heatOn'],heatOn?1:0);
  gl.uniform1f(uniforms['u_scorch'],C.heatScorch);
  gl.uniform3fv(uniforms['u_hotCol'], lum>0.5?[0.05,0.05,0.08]:[1,1,1]);

  gl.uniform2f(uniforms['u_mouse'], showMouse?mPos.x:-10, showMouse?mPos.y:-10);
  gl.uniform1f(uniforms['u_mouseStr'],effStr);
  gl.uniform1i(uniforms['u_mouseMode'],MOUSE_MODE_INT[C.mouseMode]??0);
  gl.uniform1f(uniforms['u_mouseRadius'],C.mouseRadius);
  gl.uniform1f(uniforms['u_mouseFall'],4.0+(0.25-4.0)*C.mouseFalloff);

  updateRipples(dt);
  gl.uniform3fv(uniforms['u_ripples'],rippleArr);
  gl.uniform1f(uniforms['u_rippleStr'],C.rippleStr);

  gl.uniform3fv(uniforms['u_hi'],hexToVec3(p.hi));
  gl.uniform3fv(uniforms['u_mid'],hexToVec3(p.mid));
  gl.uniform3fv(uniforms['u_lo'],hexToVec3(p.lo));
  gl.uniform3fv(uniforms['u_dim'],hexToVec3(p.dim));
  gl.uniform3fv(uniforms['u_bg'],bg);

  gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos,2,gl.FLOAT,false,0,0);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
}
