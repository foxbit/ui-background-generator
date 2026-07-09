# ASCII Loading Editor

Editor de animações ASCII renderizadas via WebGL (glyph atlas + fragment shader), pensado para gerar loaders e backgrounds animados para UI.

## Como rodar

O app usa ES modules nativos, então precisa de um servidor HTTP local (abrir via `file://` não funciona):

```sh
npm start            # usa npx serve na porta 4173
# ou
python -m http.server 8000
```

Depois abra `http://localhost:4173` (ou `:8000`).

## Estrutura

```
index.html          markup
styles.css          estilos
src/
  main.js           boot + loop de animação
  state.js          estado, defaults, persistência (localStorage/URL)
  renderer.js       WebGL: shaders, glyph atlas, fade trails, mouse
  presets.js        mapa de presets + corpo GLSL de cada field function
  palettes.js       paletas de cor
  charsets.js       conjuntos de caracteres
  perf.js           gráfico de frametime / stats
  ui.js             wiring dos controles, share, PNG/WebM, random
  export-config.js  export: objeto de config
  export-react.js   export: componente AsciiCanvas.jsx
```

## Funcionalidades

- **24 presets** (clássicos, biológicos, especiais) com controles extras para sweeps
- **Paletas**: 10 prontas + paleta custom (color pickers para bg/hi/mid/lo/dim)
- **Charsets**: 6 prontos + custom (digite qualquer sequência de caracteres)
- **Fade**: trails de movimento reais (valores baixos = rastro longo)
- **Mouse**: 6 modos de interação (Glow, Erase, Repel, Attract, Time-warp, Scramble) com
  Radius, Falloff, Smooth (inércia) e Velocity boost; clique dispara ondas (Ripple)
- **Heat**: rastro persistente — as células "esquentam" sob o cursor e esfriam ao longo de
  segundos (simulação ping-pong em FBO, half-float com fallback 8-bit); Gain/Cooling/Clear
- **Persistência**: o estado é salvo em localStorage; 🔗 Share copia uma URL com a config embutida (`#cfg=...`)
- **Export**: PNG do frame atual, gravação WebM, e código React (`AsciiCanvas.jsx`, com
  `prefers-reduced-motion` + pausa fora da viewport) ou objeto de config
- **🎲 Random**: sorteia preset/paleta/charset/parâmetros em faixas sãs
