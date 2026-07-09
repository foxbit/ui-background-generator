// ═══════════════════════════════════════════════════════
// PRESETS — mapa nome → índice do shader, grupos e
// corpo GLSL de cada field function (usado pelo export)
// ═══════════════════════════════════════════════════════
export const PRESET_INT = {
  wave:0,rain:1,radial:2,scan:3,noise:4,pulse:5,spiral:6,lattice:7,
  shock:8,columns:9,vortex:10,
  sweep_h:11,sweep_v:12,sweep_d:13,sweep_rd:14,
  breath:15,mycelium:16,heartbeat:17,membrane:18,synapse:19,bioRack:20,
  divine:21,alien:22,groundRack:23,
};

export const PRESET_LIST = Object.keys(PRESET_INT);

export const SWEEP_SET = new Set(['sweep_h','sweep_v','sweep_d','sweep_rd']);

export const NEEDS_FBM = new Set(['breath','mycelium','heartbeat','membrane','synapse','bioRack','groundRack','alien']);

const SWEEP_BODY = (pos) => `float pos=${pos};
    float prog=mod(t*0.35,1.0);
    float beam=max(0.0,1.0-abs(pos-prog)*cols*SWEEP_BEAM);
    float wake=pos<prog?max(0.0,(prog-pos)*1.5)*SWEEP_WAKE:0.0;
    return max(SWEEP_FLOOR,max(beam,wake));`;

export const FIELD_CODE = {
  wave: `float a=sin(uv.x*6.2832*2.5-t*2.2)*cos(uv.y*6.2832*1.25+t*0.7);
    float b=sin(dist*14.0-t*3.0);
    return (a*0.55+b*0.45+1.0)*0.5;`,
  rain: `float seed=mod(uv.x*cols*137.508,100.0);
    float head=mod(t*(0.4+seed*0.008)+seed,rows);
    float row=uv.y*rows;
    return max(0.0,1.0-abs(row-head)/(rows*0.18))*(sin(uv.x*cols*0.3+t*3.0)*0.1+0.9);`,
  radial: `return max(0.0,sin(dist*22.0-t*3.0+ang*4.0+cos(t*0.5)*2.0)*(1.0-dist*1.8));`,
  scan: `float d=abs(uv.y-mod(t*0.25,1.0));
    return max(0.0,1.0-d*rows*0.5)*0.9+sin(uv.x*cols*0.4+uv.y*rows*0.3+t)*0.06+0.04;`,
  noise: `return (sin(uv.x*12.0+t*0.4)*cos(uv.y*16.0-t*0.3)+sin(uv.x*6.0+uv.y*11.0+t*0.7)+2.0)*0.25;`,
  pulse: `float d=dist;
    return ((sin(d*0.8-t*4.0)*exp(-d*0.04))+1.0)*0.5*(1.0-d*0.7);`,
  spiral: `return (sin(ang+dist*8.0-t*2.0)*0.5+0.5)*exp(-dist*2.5);`,
  lattice: `float gx=sin(uv.x*18.85+t*1.5),gy=sin(uv.y*18.85-t*1.2);
    return abs(gx*gy)*(sin(t*0.8)*0.3+0.7);`,
  shock: `float w=mod(t*8.0,0.707);
    return max(0.0,1.0-abs(dist-w)*5.0)*max(0.0,1.0-w*1.41);`,
  columns: `float seed=mod(uv.x*cols*73.1,100.0);
    float h=(0.4+seed*0.005)*(sin(t*0.8+seed*0.1)*0.3+0.7);
    float fill=1.0-uv.y;
    return fill<h ? fill/h*(0.8+sin(t*2.0+uv.x*cols*0.5)*0.2) : 0.0;`,
  vortex: `return (sin(ang*4.0+dist*8.0-t*2.0)*0.5+0.5)*(1.0-dist*1.4);`,
  sweep_h: SWEEP_BODY('uv.x'),
  sweep_v: SWEEP_BODY('uv.y'),
  sweep_d: SWEEP_BODY('(uv.x+uv.y)*0.5'),
  sweep_rd: SWEEP_BODY('(1.0-uv.x+uv.y)*0.5'),
  breath: `float br=sin(t*1.4)*0.5+0.5;
    float org=fbm2(nxy*3.0+vec2(t*0.1,-t*0.08))*0.3;
    float shape=exp(-dist*dist*7.0*(1.2+br*2.8));
    return min(1.0,shape*(1.0+org*1.5));`,
  mycelium: `vec2 warp=vec2(fbm2(uv*4.0+vec2(t*0.06,-t*0.04)),fbm2(uv*4.0+vec2(100.0+t*0.05,100.0+t*0.07)));
    vec2 wu=uv+0.4*(warp-0.5);
    float br=fbm2(wu*6.0+vec2(t*0.03,t*0.02));
    float str=max(0.0,br-0.35)/0.65;
    return str*(0.5+(sin(br*20.0-t*2.0)*0.5+0.5)*0.5);`,
  heartbeat: `float cyc=mod(t*1.2,1.0);
    float beat=0.0;
    if(cyc<0.08) beat=sin(cyc/0.08*3.14159);
    else if(cyc<0.18) beat=sin((cyc-0.1)/0.08*3.14159)*0.6;
    float tissue=fbm2(nxy*5.0+vec2(t*0.04,t*0.03))*0.18;
    return min(1.0,max(0.0,beat-dist*2.5)*exp(-dist*3.0)*1.2+tissue);`,
  membrane: `float wob=fbm2(vec2(cos(ang)*2.0+t*0.08,sin(ang)*2.0+t*0.06))*0.15;
    float mem=0.32+wob;
    float wall=exp(-pow((dist-mem)*18.0,2.0));
    float interior=dist<mem-0.04?fbm2(nxy*6.0+vec2(t*0.05,-t*0.04))*0.25:0.0;
    return min(1.0,wall*(0.6+(sin(t*2.2)*0.5+0.5)*0.4)+interior);`,
  synapse: `float v=0.0;
    for(int i=0;i<6;i++){
      float fi2=float(i);
      vec2 node=vec2(0.15+fract(sin(fi2*73.1)*43758.5)*0.7,0.15+fract(cos(fi2*31.4)*21953.1)*0.7);
      float d=length(uv-node);
      float fire=mod(t*(0.7+fi2*0.13)+fi2*1.7,3.0);
      float burst=fire<0.15?sin(fire/0.15*3.14159):0.0;
      v=max(v,exp(-d*d*cols*rows*0.6)*burst);
      for(int j=0;j<6;j++){
        if(j==i) continue;
        float fj=float(j);
        vec2 node2=vec2(0.15+fract(sin(fj*73.1)*43758.5)*0.7,0.15+fract(cos(fj*31.4)*21953.1)*0.7);
        float edgeLen=length(node2-node);
        if(edgeLen>0.35) continue;
        float sig=mod(t*0.22+fi2*0.5,1.0);
        vec2 sigPos=node+normalize(node2-node)*sig*edgeLen;
        float sd=length(uv-sigPos);
        v=max(v,exp(-sd*sd*cols*rows*2.0)*0.9);
      }
    }
    return min(1.0,v);`,
  bioRack: `float org=fbm2(uv*3.0+vec2(t*0.04,-t*0.05));
    float env=sin(t*1.1+uv.y*6.2832*1.15)*0.4+0.6;
    float seed=mod(uv.y*rows*137.5,100.0);
    float bp=mod(t*(0.6+seed*0.008)+seed,cols)/cols;
    float pkt=max(0.0,1.0-abs(uv.x-bp)*cols*0.7)*0.85;
    float lp=mod(uv.x*cols*73.1+uv.y*rows*31.4,100.0);
    float led=sin(t*(0.5+lp*0.03)+lp)>0.65?0.7+org*0.3:0.0;
    return min(1.0,max(org*0.12*env,max(pkt*env,led*env)));`,
  groundRack: `float fade=pow(uv.y,2.0);
    float org=fbm2(uv*3.0+vec2(t*0.04,-t*0.05));
    float env=sin(t*1.1+uv.y*6.2832*1.15)*0.4+0.6;
    float seed=mod(uv.y*rows*137.5,100.0);
    float bp=mod(t*(0.6+seed*0.008)+seed,cols)/cols;
    float pkt=max(0.0,1.0-abs(uv.x-bp)*cols*0.7)*0.85;
    float lp=mod(uv.x*cols*73.1+uv.y*rows*31.4,100.0);
    float led=sin(t*(0.5+lp*0.03)+lp)>0.65?0.7+org*0.3:0.0;
    return min(1.0,max(org*0.12*env,max(pkt*env,led*env)))*(1.0-fade);`,
  divine: `float phi=1.618;
    float sp1=sin(dist*25.13-t*1.5+ang*phi*3.0);
    float sp2=sin(dist*40.84-t*1.1-ang*phi*2.0);
    float fl=sin(ang*6.0+t*0.4)*0.5+sin(dist*22.0-t*2.0)*0.5;
    float ctr=exp(-dist*dist*12.0);
    float fld=(sp1*0.3+sp2*0.3+fl*0.4+1.0)*0.5*(1.0-dist*1.1);
    return min(1.0,max(ctr,fld*(sin(t*0.7)*0.08+0.92)));`,
  alien: `float wx=uv.x+sin(uv.y*7.3+t*0.6)*0.12;
    float wy=uv.y+sin(uv.x*5.7+t*0.5)*0.12;
    float a=sin(wx*17.3-t*2.1)*cos(wy*11.7+t*1.8);
    float b=sin((wx+wy)*9.1+t*1.3)*cos((wx-wy)*13.3-t*0.9);
    float raw=(a*0.35+b*0.35+fbm2(vec2(wx*5.0+t*0.08,wy*7.0-t*0.06))*0.3+1.0)*0.5;
    float sig=max(0.0,raw-0.42)/0.58;
    float scan=exp(-pow((wy-mod(t*0.13,1.0))*rows*0.5,2.0))*0.4;
    return min(1.0,sig*0.7+scan);`,
};
