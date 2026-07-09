// ═══════════════════════════════════════════════════════
// EXPORT: componente React (AsciiCanvas.jsx) com shader
// mínimo — só o preset, o modo de mouse, ripple e heat
// selecionados são embutidos no código gerado
// ═══════════════════════════════════════════════════════
import { C, pal, chars } from './state.js';
import { hexToVec3, luminance } from './palettes.js';
import { FIELD_CODE, SWEEP_SET, NEEDS_FBM } from './presets.js';

const r=(v,d)=>parseFloat(v.toFixed(d));

// Snippets GLSL por modo (aplicados sobre raw/uvf/tf)
function mouseGLSL(mode){
  const pre={
    repel:`
    vec2 dir=mdv/max(mdist,0.0001);
    dir.x/=aspect;
    uvf+=dir*minf*M_RADIUS*0.8;`,
    attract:`
    vec2 dir=mdv/max(mdist,0.0001);
    dir.x/=aspect;
    uvf-=dir*minf*M_RADIUS*0.8;`,
    warp:`
    tf=u_t-minf*3.0;`,
  }[mode]||'';
  const post={
    glow:'raw=max(raw,minf);',
    erase:'raw*=(1.0-minf);',
    scramble:'raw=max(raw,minf*0.25);',
  }[mode]||'';
  return {pre,post};
}

export function generateComponentCode(){
  const p = C.preset;
  const isSweep = SWEEP_SET.has(p);
  const needsFbm = NEEDS_FBM.has(p);
  const hasMouse = C.mouseStr > 0.005;
  const hasRipple = C.rippleStr > 0.005;
  const hasHeat = C.heatGain > 0.005;
  const hasScorch = hasHeat && C.heatScorch > 0.005;
  const tracksMouse = hasMouse || hasHeat;   // heat também precisa da posição
  const interactive = hasMouse || hasRipple || hasHeat;
  const mode = C.mouseMode;
  const fieldBody = FIELD_CODE[p] || FIELD_CODE.divine;
  const palC = pal();
  const cs = chars();
  const {pre:mousePre, post:mousePost} = mouseGLSL(mode);
  const fallExp = r(4.0+(0.25-4.0)*C.mouseFalloff, 2);
  const smoothRate = r(30-28*C.mouseSmooth, 1);
  // light mode: glow escala pela luminância do bg; "quente" do scorch vira tinta
  const bgLum = luminance(palC.bg);
  const glowScale = bgLum<=0.5 ? 1 : Math.max(0, 1-(bgLum-0.5)*2);
  const hotVec = bgLum>0.5 ? '0.05, 0.05, 0.08' : '1.0, 1.0, 1.0';

  const fragSrc = `precision highp float;
uniform vec2 u_res;
uniform float u_t;
uniform float u_cellW, u_cellH;
uniform int u_nchars;
uniform sampler2D u_atlas;
${hasMouse ? `uniform vec2 u_mouse;
uniform float u_mouseStr;` : ''}
${hasRipple ? 'uniform vec3 u_ripples[6];' : ''}
${hasHeat ? 'uniform sampler2D u_heat;' : ''}

const float DENSITY = ${r(C.density,1)};
const float B_FLOOR = ${r(C.bfloor,2)};
const float B_CEIL = ${r(C.bceil,2)};
const float B_GAMMA = ${r(C.bgamma,2)};
const float B_CONTRAST = ${r(C.bcontrast,2)};
const float GLR = ${r(C.glr*glowScale,1)};
const float GLT = ${r(C.glt,2)};
${hasMouse ? `const float M_RADIUS = ${r(C.mouseRadius,2)};
const float M_FALL = ${fallExp};` : ''}
${hasRipple ? `const float R_STR = ${r(C.rippleStr,2)};` : ''}
${hasScorch ? `const float H_SCORCH = ${r(C.heatScorch,2)};` : ''}
${isSweep ? `const float SWEEP_FLOOR = ${r(C.swFloor,2)};
const float SWEEP_WAKE = ${r(C.swWake,2)};
const float SWEEP_BEAM = ${r(C.swBeam,2)};` : ''}

const vec3 COL_HI  = vec3(${hexToVec3(palC.hi).map(v=>r(v,3)).join(', ')});
const vec3 COL_MID = vec3(${hexToVec3(palC.mid).map(v=>r(v,3)).join(', ')});
const vec3 COL_LO  = vec3(${hexToVec3(palC.lo).map(v=>r(v,3)).join(', ')});
const vec3 COL_DIM = vec3(${hexToVec3(palC.dim).map(v=>r(v,3)).join(', ')});

float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float snoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);
}
${needsFbm ? 'float fbm2(vec2 p){return snoise(p)*.5+snoise(p*2.1+vec2(1.7,9.2))*.25+snoise(p*4.41+vec2(8.3,2.8))*.125;}' : ''}
${hasMouse ? `float mouseFall(float d){
  float x=clamp(1.0-d/M_RADIUS,0.0,1.0);
  return pow(x,M_FALL);
}` : ''}

float field(vec2 uv, float t){
  vec2 nxy=uv-0.5;
  float dist=length(nxy);
  float ang=atan(nxy.y,nxy.x);
  float cols=u_res.x/u_cellW;
  float rows=u_res.y/u_cellH;
  ${fieldBody}
}

float brighten(float v){
  float x=clamp((v-0.5)*B_CONTRAST+0.5,0.0,1.0);
  x=pow(x,1.0/B_GAMMA);
  return clamp(B_FLOOR+x*(B_CEIL-B_FLOOR),0.0,1.0);
}

void main(){
  vec2 cellIdx=floor(gl_FragCoord.xy/vec2(u_cellW,u_cellH));
  vec2 cellCount=floor(u_res/vec2(u_cellW,u_cellH));
  vec2 uv=(cellIdx+0.5)/cellCount;
  uv.y=1.0-uv.y;

${hasMouse ? `  float minf=0.0;
  vec2 uvf=uv;
  float tf=u_t;
  if(u_mouseStr>0.001 && u_mouse.x>-5.0){
    float aspect=u_res.x/u_res.y;
    vec2 mdv=(uv-u_mouse)*vec2(aspect,1.0);
    float mdist=length(mdv);
    minf=mouseFall(mdist)*u_mouseStr;${mousePre}
  }
  float raw=field(uvf,tf);
  ${mousePost}` : '  float raw=field(uv,u_t);'}
${hasRipple ? `  {
    float ra=u_res.x/u_res.y;
    float rip=0.0;
    for(int i=0;i<6;i++){
      float age=u_ripples[i].z;
      if(age<0.0) continue;
      vec2 rd=(uv-u_ripples[i].xy)*vec2(ra,1.0);
      float d=length(rd);
      float front=age*0.9;
      float ring=exp(-pow((d-front)*16.0,2.0));
      float life=max(0.0,1.0-age/1.2);
      rip=max(rip,ring*life);
    }
    raw=max(raw,rip*R_STR);
  }` : ''}
${hasHeat ? `  float hscorch=0.0;
  {
    float ht=texture2D(u_heat, vec2(uv.x,1.0-uv.y)).r;
    raw=max(raw,ht);
${hasScorch ? '    hscorch=ht*H_SCORCH;' : ''}
  }` : ''}
  ${isSweep
    ? 'float v=raw;'
    : `float thresh=1.0-DENSITY/100.0;
  float v=raw>thresh?raw:0.0;`}
  v=brighten(v);
  ${isSweep ? '' : 'if(v<B_FLOOR) discard;'}

  int charIdx=int(clamp(floor(v*float(u_nchars)),0.0,float(u_nchars)-1.0));
${hasMouse && mode==='scramble' ? `  if(minf>0.003){
    float h=hash(cellIdx+floor(u_t*24.0));
    if(h<minf){
      charIdx=int(clamp(floor(hash(cellIdx*3.7+floor(u_t*24.0)+13.0)*float(u_nchars)),0.0,float(u_nchars)-1.0));
    }
  }` : ''}
  vec2 cellUV=fract(gl_FragCoord.xy/vec2(u_cellW,u_cellH));
  cellUV.y=1.0-cellUV.y;
  float atlasV=(float(charIdx)+cellUV.y)/float(u_nchars);
  float glyphAlpha=texture2D(u_atlas,vec2(cellUV.x,atlasV)).r;
  if(glyphAlpha<0.04) discard;

  vec3 col;
  if(v>0.82) col=COL_HI;
  else if(v>0.55) col=COL_MID;
  else if(v>0.28) col=COL_LO;
  else col=COL_DIM;
${hasScorch ? `  if(hscorch>0.01){
    vec3 hot=mix(COL_HI, vec3(${hotVec}), clamp(hscorch*1.5-0.5,0.0,1.0));
    col=mix(col, hot, clamp(hscorch*1.2,0.0,1.0));
  }` : ''}
  float glow=0.0;
  if(v>=GLT && GLR>0.0){
    vec2 cp=cellUV-0.5;
    glow=max(0.0,(1.0-length(cp)*2.0)*((v-GLT)/(1.0-GLT+0.001))*GLR*0.25);
  }

  float vis=max(v,B_FLOOR);
  float alpha=clamp(glyphAlpha*vis+glow,0.0,1.0);
  gl_FragColor=vec4(col,alpha*alpha);
}`;

  const heatFragSrc = hasHeat ? `precision mediump float;
uniform sampler2D u_prev;
uniform vec2 u_grid;
uniform vec2 u_mouse;
uniform float u_dt;
uniform float u_aspect;
const float H_GAIN = ${r(C.heatGain,2)};
const float H_COOL = ${r(C.heatCool,2)};
const float H_RADIUS = ${r(C.mouseRadius,2)};
${C.heatSpread>0.005 ? `const float H_SPREAD = ${r(C.heatSpread,2)};` : ''}
void main(){
  vec2 uv=gl_FragCoord.xy/u_grid;
  float heat=texture2D(u_prev,uv).r;
${C.heatSpread>0.005 ? `  {
    vec2 tx=1.0/u_grid;
    float n=texture2D(u_prev,uv+vec2(tx.x,0.0)).r
           +texture2D(u_prev,uv-vec2(tx.x,0.0)).r
           +texture2D(u_prev,uv+vec2(0.0,tx.y)).r
           +texture2D(u_prev,uv-vec2(0.0,tx.y)).r;
    heat=mix(heat, n*0.25, clamp(H_SPREAD*u_dt*20.0, 0.0, 0.9));
  }` : ''}
${C.heatCool>0.01 ? '  heat=max(0.0, heat-u_dt/H_COOL);' : ''}
  if(u_mouse.x>-5.0){
    vec2 uvt=vec2(uv.x,1.0-uv.y);
    vec2 d=(uvt-u_mouse)*vec2(u_aspect,1.0);
    float infl=exp(-dot(d,d)/(H_RADIUS*H_RADIUS*0.25));
    heat=min(1.0, heat+infl*H_GAIN*u_dt*8.0);
  }
  gl_FragColor=vec4(heat,0.0,0.0,1.0);
}` : '';

  return `"use client";
import { useCallback, useRef } from "react";

const CHARS = ${JSON.stringify(cs)};
const ATLAS_W = 32;
const ATLAS_H = 32;
const SPEED = ${r(C.speed, 1)};
const CELL = ${C.fontSize};
const BG: [number, number, number] = [${hexToVec3(palC.bg).map(v=>r(v,3)).join(', ')}];
${tracksMouse ? `const MOUSE_STR = ${r(C.mouseStr,2)};
const M_SMOOTH_RATE = ${smoothRate}; // suavização da posição (30 = instantâneo, 2 = pesado)
const M_VEL_MIX = ${r(C.mouseVel,2)}; // 0 = força constante, 1 = guiada pela velocidade` : ''}

const VERT = \`attribute vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }\`;

const FRAG = \`${fragSrc}\`;
${hasHeat ? `
const HEAT_FRAG = \`${heatFragSrc}\`;
` : ''}
function compileShader(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error(gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function linkProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  return prog;
}

function buildAtlas(gl: WebGLRenderingContext) {
  const n = CHARS.length;
  const ac = document.createElement("canvas");
  ac.width = ATLAS_W;
  ac.height = ATLAS_H * n;
  const ax = ac.getContext("2d")!;
  ax.clearRect(0, 0, ATLAS_W, ATLAS_H * n);
  const px = Math.floor(ATLAS_W * 0.82);
  ax.font = \`\${px}px monospace\`;
  ax.textBaseline = "middle";
  ax.textAlign = "center";
  ax.fillStyle = "#fff";
  for (let i = 0; i < n; i++) ax.fillText(CHARS[i], ATLAS_W / 2, i * ATLAS_H + ATLAS_H / 2);

  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ac);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

interface AsciiCanvasProps {
  className?: string;
  style?: React.CSSProperties;
}

export default function AsciiCanvas({ className, style }: AsciiCanvasProps) {
  const cleanupRef = useRef<(() => void) | null>(null);

  const canvasRef = useCallback((canvas: HTMLCanvasElement | null) => {
    // Tear down previous instance (handles React 18 strict mode + unmount)
    cleanupRef.current?.();
    cleanupRef.current = null;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      antialias: false,
      alpha: true,
      premultipliedAlpha: false,
    });
    if (!gl) return;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const prog = linkProgram(gl, VERT, FRAG);
    if (!prog) return;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,1,1]), gl.STATIC_DRAW);

    const uRes = gl.getUniformLocation(prog, "u_res");
    const uT = gl.getUniformLocation(prog, "u_t");
    const uCellW = gl.getUniformLocation(prog, "u_cellW");
    const uCellH = gl.getUniformLocation(prog, "u_cellH");
    const uNchars = gl.getUniformLocation(prog, "u_nchars");
    const uAtlas = gl.getUniformLocation(prog, "u_atlas");
${hasMouse ? `    const uMouse = gl.getUniformLocation(prog, "u_mouse");
    const uMouseStr = gl.getUniformLocation(prog, "u_mouseStr");` : ''}
${hasRipple ? '    const uRipples = gl.getUniformLocation(prog, "u_ripples[0]");' : ''}
${hasHeat ? '    const uHeatTex = gl.getUniformLocation(prog, "u_heat");' : ''}
    const aPos = gl.getAttribLocation(prog, "a_pos");

    const tex = buildAtlas(gl);
    const nChars = CHARS.length;
    let t = 0;
    let lastT = 0;
    let rafId = 0;
    let visible = true;

    // Acessibilidade: com prefers-reduced-motion, congela o tempo
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
${tracksMouse ? `
    // mouse: alvo cru → posição suavizada + presença + velocidade
    let mTarget: [number, number] | null = null;
    let mPos: [number, number] | null = null;
    let mPrev: [number, number] | null = null;
    let mPresence = 0;
    let mSpeed = 0;
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mTarget = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    const onLeave = () => { mTarget = null; };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);

    function updateMouse(dt: number) {
      const step = dt || 0.016;
      if (mTarget) {
        if (!mPos) mPos = [...mTarget] as [number, number];
        else {
          const k = 1 - Math.exp(-step * M_SMOOTH_RATE);
          mPos[0] += (mTarget[0] - mPos[0]) * k;
          mPos[1] += (mTarget[1] - mPos[1]) * k;
        }
        if (mPrev) {
          const inst = Math.hypot(mTarget[0] - mPrev[0], mTarget[1] - mPrev[1]) / step;
          mSpeed += (inst - mSpeed) * 0.2;
        }
        mPrev = [...mTarget] as [number, number];
      } else {
        mPrev = null;
        mSpeed *= 0.9;
      }
      mPresence += ((mTarget ? 1 : 0) - mPresence) * (1 - Math.exp(-step * 6));
      const velFactor = (1 - M_VEL_MIX) + M_VEL_MIX * Math.min(1, mSpeed / 1.2);
      return MOUSE_STR * mPresence * velFactor;
    }
` : ''}${hasRipple ? `
    // ondas de clique: {x, y, age}
    let ripples: { x: number; y: number; age: number }[] = [];
    const rippleArr = new Float32Array(18);
    const onDown = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      ripples.push({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, age: 0 });
      if (ripples.length > 6) ripples.shift();
    };
    canvas.addEventListener("pointerdown", onDown);

    function updateRipples(dt: number) {
      const step = dt || 0.016;
      ripples.forEach((rp) => (rp.age += step));
      ripples = ripples.filter((rp) => rp.age <= 1.2);
      rippleArr.fill(0);
      for (let i = 0; i < 6; i++) {
        if (i < ripples.length) {
          rippleArr[i * 3] = ripples[i].x;
          rippleArr[i * 3 + 1] = ripples[i].y;
          rippleArr[i * 3 + 2] = ripples[i].age;
        } else {
          rippleArr[i * 3 + 2] = -1;
        }
      }
    }
` : ''}${hasHeat ? `
    // heat: ping-pong de FBOs (1 texel por célula)
    const heatProg = linkProgram(gl, VERT, HEAT_FRAG);
    if (!heatProg) return;
    const hPrev = gl.getUniformLocation(heatProg, "u_prev");
    const hGrid = gl.getUniformLocation(heatProg, "u_grid");
    const hMouse = gl.getUniformLocation(heatProg, "u_mouse");
    const hDt = gl.getUniformLocation(heatProg, "u_dt");
    const hAspect = gl.getUniformLocation(heatProg, "u_aspect");
    const aHeatPos = gl.getAttribLocation(heatProg, "a_pos");

    const heatTex: (WebGLTexture | null)[] = [null, null];
    const heatFbo: (WebGLFramebuffer | null)[] = [null, null];
    let heatSrc = 0, heatW = 0, heatH = 0;

    // prefere half-float; cai para 8 bits se o dispositivo não renderiza em float
    const hfExt = gl.getExtension("OES_texture_half_float");
    let heatType: number = gl.UNSIGNED_BYTE;
    if (hfExt) {
      const tt = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tt);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 4, 4, 0, gl.RGBA, hfExt.HALF_FLOAT_OES, null);
      const tf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, tf);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tt, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) heatType = hfExt.HALF_FLOAT_OES;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(tf);
      gl.deleteTexture(tt);
    }

    function ensureHeat(cols: number, rows: number) {
      if (cols === heatW && rows === heatH && heatTex[0]) return;
      heatW = cols; heatH = rows;
      for (let i = 0; i < 2; i++) {
        if (!heatTex[i]) heatTex[i] = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, heatTex[i]);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, heatType, null);
        if (!heatFbo[i]) heatFbo[i] = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, heatFbo[i]);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, heatTex[i], 0);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
` : ''}
    function frame(now: number) {
      if (!visible) { rafId = 0; return; }
      const dt = lastT ? (now - lastT) / 1000 : 0;
      lastT = now;
      if (!reduced) t += SPEED * dt;

      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const W = Math.round(rect.width * dpr);
      const H = Math.round(rect.height * dpr);
      if (W === 0 || H === 0) { rafId = requestAnimationFrame(frame); return; }
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
        gl.viewport(0, 0, W, H);
      }
${tracksMouse ? `      ${hasMouse ? 'const effStr = ' : ''}updateMouse(dt);
      const showM = mPos !== null && mPresence > 0.005;` : ''}
${hasHeat ? `
      // heat pass (grid de 1 texel por célula)
      const cols = Math.max(1, Math.floor(W / CELL));
      const rows = Math.max(1, Math.floor(H / CELL));
      ensureHeat(cols, rows);
      gl.disable(gl.BLEND);
      gl.useProgram(heatProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, heatFbo[1 - heatSrc]);
      gl.viewport(0, 0, cols, rows);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, heatTex[heatSrc]);
      gl.uniform1i(hPrev, 0);
      gl.uniform2f(hGrid, cols, rows);
      gl.uniform2f(hMouse, showM ? mPos![0] : -10, showM ? mPos![1] : -10);
      gl.uniform1f(hDt, dt || 0.016);
      gl.uniform1f(hAspect, W / H);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aHeatPos);
      gl.vertexAttribPointer(aHeatPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      heatSrc = 1 - heatSrc;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.enable(gl.BLEND);
` : ''}
      gl.clearColor(BG[0], BG[1], BG[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uAtlas, 0);
      gl.uniform2f(uRes, W, H);
      gl.uniform1f(uT, t);
      gl.uniform1f(uCellW, CELL);
      gl.uniform1f(uCellH, CELL);
      gl.uniform1i(uNchars, nChars);
${hasMouse ? `      gl.uniform2f(uMouse, showM ? mPos![0] : -10, showM ? mPos![1] : -10);
      gl.uniform1f(uMouseStr, effStr);` : ''}
${hasRipple ? `      updateRipples(dt);
      gl.uniform3fv(uRipples, rippleArr);` : ''}
${hasHeat ? `      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, heatTex[heatSrc]);
      gl.uniform1i(uHeatTex, 1);` : ''}

      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

${interactive
  ? '      rafId = requestAnimationFrame(frame); // loop continua p/ interação'
  : `      if (reduced) { rafId = 0; return; }
      rafId = requestAnimationFrame(frame);`}
    }

    // Pausa quando o canvas sai da viewport
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !rafId) { lastT = 0; rafId = requestAnimationFrame(frame); }
    });
    io.observe(canvas);

    rafId = requestAnimationFrame(frame);

    cleanupRef.current = () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
${tracksMouse ? `      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);` : ''}
${hasRipple ? '      canvas.removeEventListener("pointerdown", onDown);' : ''}
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ display: "block", width: "100%", height: "100%", ...style }}
    />
  );
}
`;
}
