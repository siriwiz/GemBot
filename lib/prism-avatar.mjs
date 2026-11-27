export function adjustHex(hex, percent) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const num = parseInt(full, 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, Math.max(0, (num >> 16) + amt));
  const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
}

/**
 * 18 Faceted Prism & Gemstone Mascot Definitions (ViewBox 0 0 140 140)
 * Each shape contains:
 * - silhouette: outer crisp vector path for Flat mode & clipping
 * - facets: array of polygon/path facets with relative brightness offsets & specular flags
 * - ridgeLines: delicate internal geometric facet edge highlights
 * - eyeCenter: anchor coordinates for OpenBot's expressive eyes
 */
export const PRISM_SHAPES = [
  {
    id:'gembot-facet',name:'GemBot Facet',eyeCenter:{x:70,y:73},
    silhouette:'M35 28 L98 19 Q100 19 102 21 L125 46 Q130 51 130 57 L130 72 Q130 78 125 83 L80 128 Q70 138 60 128 L17 85 Q10 79 10 71 L10 63 Q10 57 14 52 L31 31 Q33 29 35 28 Z',
    facets:[
      {d:'M35 28 L98 19 L41 51 Z',tone:-4},
      {d:'M31 31 L35 28 L41 51 L10 63 L14 52 Z',tone:21},
      {d:'M98 19 L102 21 L130 51 L41 51 Z',tone:48},
      {d:'M10 63 L41 51 L34 85 L70 138 L10 84 Z',tone:-20},
      {d:'M41 51 L119 51 L82 128 L70 138 L34 85 Z',tone:0},
      {d:'M119 51 L130 51 L130 83 L70 138 Z',tone:-26}
    ],ridges:''
  },
  {
    id: 'diamond',
    name: 'Classic Diamond',
    eyeCenter: { x: 70, y: 66 },
    silhouette: 'M42 26 L98 26 L124 54 L70 118 L16 54 Z',
    facets: [
      { d: 'M42 26 L98 26 L90 46 L50 46 Z', tone: 28 },
      { d: 'M42 26 L50 46 L16 54 Z', tone: 14 },
      { d: 'M98 26 L124 54 L90 46 Z', tone: -8 },
      { d: 'M50 46 L90 46 L70 118 Z', tone: 4 },
      { d: 'M16 54 L50 46 L70 118 Z', tone: -14 },
      { d: 'M90 46 L124 54 L70 118 Z', tone: -26 }
    ],
    ridges: 'M42 26 L50 46 L90 46 L98 26 M16 54 L50 46 L70 118 L90 46 L124 54'
  },
  {
    id: 'hexagon',
    name: 'Hexagon Prism',
    eyeCenter: { x: 70, y: 70 },
    silhouette: 'M70 16 L116 42 L116 98 L70 124 L24 98 L24 42 Z',
    facets: [
      { d: 'M70 16 L116 42 L94 54 L70 40 L46 54 L24 42 Z', tone: 24 },
      { d: 'M46 54 L70 40 L94 54 L94 86 L70 100 L46 86 Z', tone: 8 },
      { d: 'M24 42 L46 54 L46 86 L24 98 Z', tone: -10 },
      { d: 'M94 54 L116 42 L116 98 L94 86 Z', tone: -20 },
      { d: 'M24 98 L46 86 L70 100 L94 86 L116 98 L70 124 Z', tone: -28 }
    ],
    ridges: 'M70 16 L70 40 M24 42 L46 54 M116 42 L94 54 M24 98 L46 86 M116 98 L94 86 M70 100 L70 124'
  },
  {
    id: 'octahedron',
    name: 'Octahedron',
    eyeCenter: { x: 70, y: 70 },
    silhouette: 'M70 14 L120 70 L70 126 L20 70 Z',
    facets: [
      { d: 'M70 14 L70 70 L20 70 Z', tone: 26 },
      { d: 'M70 14 L120 70 L70 70 Z', tone: 6 },
      { d: 'M20 70 L70 70 L70 126 Z', tone: -14 },
      { d: 'M70 70 L120 70 L70 126 Z', tone: -28 }
    ],
    ridges: 'M70 14 L70 126 M20 70 L120 70'
  },
  {
    id: 'shard',
    name: 'Crystal Shard',
    eyeCenter: { x: 70, y: 72 },
    silhouette: 'M70 12 L102 44 L96 104 L70 128 L44 104 L38 44 Z',
    facets: [
      { d: 'M70 12 L84 48 L56 48 Z', tone: 32 },
      { d: 'M70 12 L56 48 L38 44 Z', tone: 16 },
      { d: 'M70 12 L102 44 L84 48 Z', tone: -4 },
      { d: 'M56 48 L84 48 L84 96 L56 96 Z', tone: 6 },
      { d: 'M38 44 L56 48 L56 96 L44 104 Z', tone: -14 },
      { d: 'M84 48 L102 44 L96 104 L84 96 Z', tone: -22 },
      { d: 'M44 104 L56 96 L84 96 L96 104 L70 128 Z', tone: -30 }
    ],
    ridges: 'M70 12 L56 48 L56 96 L70 128 M70 12 L84 48 L84 96 L70 128 M38 44 L56 48 L84 48 L102 44'
  },
  {
    id: 'emerald',
    name: 'Emerald Cut',
    eyeCenter: { x: 70, y: 70 },
    silhouette: 'M44 20 L96 20 L114 38 L114 102 L96 120 L44 120 L26 102 L26 38 Z',
    facets: [
      { d: 'M44 20 L96 20 L86 36 L54 36 Z', tone: 28 },
      { d: 'M26 38 L44 20 L54 36 L42 48 Z', tone: 18 },
      { d: 'M96 20 L114 38 L98 48 L86 36 Z', tone: -6 },
      { d: 'M54 36 L86 36 L98 48 L98 92 L86 104 L54 104 L42 92 L42 48 Z', tone: 6 },
      { d: 'M26 38 L42 48 L42 92 L26 102 Z', tone: -12 },
      { d: 'M98 48 L114 38 L114 102 L98 92 Z', tone: -20 },
      { d: 'M26 102 L42 92 L54 104 L86 104 L98 92 L114 102 L96 120 L44 120 Z', tone: -28 }
    ],
    ridges: 'M44 20 L54 36 M96 20 L86 36 M26 38 L42 48 M114 38 L98 48 M26 102 L42 92 M114 102 L98 92 M44 120 L54 104 M96 120 L86 104'
  },
  {
    id: 'heart',
    name: 'Heart Gem',
    eyeCenter: { x: 70, y: 68 },
    silhouette: 'M70 40 L92 22 L118 36 L120 68 L70 120 L20 68 L22 36 L48 22 Z',
    facets: [
      { d: 'M48 22 L70 40 L44 54 L22 36 Z', tone: 26 },
      { d: 'M92 22 L118 36 L96 54 L70 40 Z', tone: 10 },
      { d: 'M44 54 L70 40 L96 54 L70 92 Z', tone: 4 },
      { d: 'M22 36 L44 54 L20 68 Z', tone: -8 },
      { d: 'M96 54 L118 36 L120 68 Z', tone: -18 },
      { d: 'M20 68 L44 54 L70 92 L70 120 Z', tone: -16 },
      { d: 'M96 54 L120 68 L70 120 L70 92 Z', tone: -28 }
    ],
    ridges: 'M48 22 L44 54 L70 92 L96 54 L92 22 M70 40 L70 120 M20 68 L44 54 L96 54 L120 68'
  },
  {
    id: 'teardrop',
    name: 'Pear Teardrop',
    eyeCenter: { x: 70, y: 76 },
    silhouette: 'M70 14 L106 60 L112 92 L92 118 L48 118 L28 92 L34 60 Z',
    facets: [
      { d: 'M70 14 L88 62 L52 62 Z', tone: 28 },
      { d: 'M70 14 L52 62 L34 60 Z', tone: 14 },
      { d: 'M70 14 L106 60 L88 62 Z', tone: -6 },
      { d: 'M52 62 L88 62 L84 96 L56 96 Z', tone: 6 },
      { d: 'M34 60 L52 62 L56 96 L28 92 Z', tone: -14 },
      { d: 'M88 62 L106 60 L112 92 L84 96 Z', tone: -22 },
      { d: 'M28 92 L56 96 L84 96 L112 92 L92 118 L48 118 Z', tone: -30 }
    ],
    ridges: 'M70 14 L52 62 L56 96 L48 118 M70 14 L88 62 L84 96 L92 118 M34 60 L52 62 L88 62 L106 60'
  },
  {
    id: 'star',
    name: 'Starburst Prism',
    eyeCenter: { x: 70, y: 72 },
    silhouette: 'M70 12 L88 46 L124 52 L98 78 L104 116 L70 98 L36 116 L42 78 L16 52 L52 46 Z',
    facets: [
      { d: 'M70 12 L88 46 L70 70 L52 46 Z', tone: 28 },
      { d: 'M16 52 L52 46 L70 70 L42 78 Z', tone: 14 },
      { d: 'M124 52 L98 78 L70 70 L88 46 Z', tone: -8 },
      { d: 'M42 78 L70 70 L70 98 L36 116 Z', tone: -16 },
      { d: 'M70 70 L98 78 L104 116 L70 98 Z', tone: -26 }
    ],
    ridges: 'M70 12 L70 98 M16 52 L70 70 L124 52 M36 116 L70 70 L104 116'
  },
  {
    id: 'crown',
    name: 'Royal Crown',
    eyeCenter: { x: 70, y: 78 },
    silhouette: 'M20 42 L44 62 L70 26 L96 62 L120 42 L110 108 L30 108 Z',
    facets: [
      { d: 'M70 26 L96 62 L70 74 L44 62 Z', tone: 28 },
      { d: 'M20 42 L44 62 L38 88 L26 88 Z', tone: 16 },
      { d: 'M120 42 L114 88 L102 88 L96 62 Z', tone: -10 },
      { d: 'M44 62 L70 74 L96 62 L102 88 L38 88 Z', tone: 6 },
      { d: 'M26 88 L114 88 L110 108 L30 108 Z', tone: -24 }
    ],
    ridges: 'M70 26 L70 74 M20 42 L38 88 M120 42 L102 88 M26 88 L114 88'
  },
  {
    id: 'shield',
    name: 'Aegis Shield',
    eyeCenter: { x: 70, y: 66 },
    silhouette: 'M70 16 L114 32 L108 82 L70 124 L32 82 L26 32 Z',
    facets: [
      { d: 'M70 16 L114 32 L92 48 L70 38 L48 48 L26 32 Z', tone: 26 },
      { d: 'M48 48 L70 38 L92 48 L88 78 L70 98 L52 78 Z', tone: 6 },
      { d: 'M26 32 L48 48 L52 78 L32 82 Z', tone: -12 },
      { d: 'M92 48 L114 32 L108 82 L88 78 Z', tone: -20 },
      { d: 'M32 82 L52 78 L70 98 L88 78 L108 82 L70 124 Z', tone: -28 }
    ],
    ridges: 'M70 16 L70 38 M26 32 L48 48 L52 78 L32 82 M114 32 L92 48 L88 78 L108 82 M52 78 L70 98 L88 78 M70 98 L70 124'
  },
  {
    id: 'cube',
    name: 'Isometric Cube',
    eyeCenter: { x: 70, y: 74 },
    silhouette: 'M70 18 L116 44 L116 96 L70 122 L24 96 L24 44 Z',
    facets: [
      { d: 'M70 18 L116 44 L70 68 L24 44 Z', tone: 28 },
      { d: 'M24 44 L70 68 L70 122 L24 96 Z', tone: 4 },
      { d: 'M70 68 L116 44 L116 96 L70 122 Z', tone: -22 }
    ],
    ridges: 'M24 44 L70 68 L116 44 M70 68 L70 122'
  },
  {
    id: 'pyramid',
    name: 'Tetra Pyramid',
    eyeCenter: { x: 70, y: 78 },
    silhouette: 'M70 16 L122 104 L70 122 L18 104 Z',
    facets: [
      { d: 'M70 16 L88 94 L18 104 Z', tone: 22 },
      { d: 'M70 16 L122 104 L88 94 Z', tone: -14 },
      { d: 'M18 104 L88 94 L122 104 L70 122 Z', tone: -28 }
    ],
    ridges: 'M70 16 L88 94 M18 104 L88 94 L122 104'
  },
  {
    id: 'crescent',
    name: 'Lunar Prism',
    eyeCenter: { x: 62, y: 70 },
    silhouette: 'M78 18 L104 34 L86 52 L82 70 L86 88 L104 106 L78 122 L40 106 L26 70 L40 34 Z',
    facets: [
      { d: 'M78 18 L104 34 L86 52 L60 44 L40 34 Z', tone: 26 },
      { d: 'M40 34 L60 44 L54 70 L26 70 Z', tone: 12 },
      { d: 'M60 44 L86 52 L82 70 L86 88 L60 96 L54 70 Z', tone: 4 },
      { d: 'M26 70 L54 70 L60 96 L40 106 Z', tone: -14 },
      { d: 'M40 106 L60 96 L86 88 L104 106 L78 122 Z', tone: -26 }
    ],
    ridges: 'M40 34 L60 44 L86 52 M26 70 L54 70 L82 70 M40 106 L60 96 L86 88'
  },
  {
    id: 'fox',
    name: 'Origami Fox',
    eyeCenter: { x: 70, y: 74 },
    silhouette: 'M28 22 L52 44 L88 44 L112 22 L116 74 L70 120 L24 74 Z',
    facets: [
      { d: 'M28 22 L52 44 L36 62 L24 74 Z', tone: 22 },
      { d: 'M112 22 L116 74 L104 62 L88 44 Z', tone: 8 },
      { d: 'M52 44 L88 44 L104 62 L70 92 L36 62 Z', tone: 10 },
      { d: 'M24 74 L36 62 L70 92 L70 120 Z', tone: -14 },
      { d: 'M104 62 L116 74 L70 120 L70 92 Z', tone: -24 }
    ],
    ridges: 'M52 44 L36 62 L70 92 L104 62 L88 44 M24 74 L36 62 M116 74 L104 62 M70 92 L70 120'
  },
  {
    id: 'ghost',
    name: 'Crystal Ghost',
    eyeCenter: { x: 70, y: 64 },
    silhouette: 'M70 16 L106 42 L110 112 L90 98 L70 116 L50 98 L30 112 L34 42 Z',
    facets: [
      { d: 'M70 16 L106 42 L88 52 L52 52 L34 42 Z', tone: 26 },
      { d: 'M52 52 L88 52 L90 84 L50 84 Z', tone: 6 },
      { d: 'M34 42 L52 52 L50 84 L30 112 Z', tone: -12 },
      { d: 'M88 52 L106 42 L110 112 L90 84 Z', tone: -20 },
      { d: 'M50 84 L90 84 L90 98 L70 116 L50 98 Z', tone: -16 }
    ],
    ridges: 'M34 42 L52 52 L88 52 L106 42 M52 52 L50 84 L90 84 L88 52 M30 112 L50 84 L70 116 L90 84 L110 112'
  },
  {
    id: 'rocket',
    name: 'Astro Prism',
    eyeCenter: { x: 70, y: 64 },
    silhouette: 'M70 12 L96 46 L96 84 L116 106 L90 106 L82 118 L58 118 L50 106 L24 106 L44 84 L44 46 Z',
    facets: [
      { d: 'M70 12 L84 48 L56 48 Z', tone: 30 },
      { d: 'M70 12 L56 48 L44 46 Z', tone: 14 },
      { d: 'M70 12 L96 46 L84 48 Z', tone: -6 },
      { d: 'M56 48 L84 48 L84 94 L56 94 Z', tone: 6 },
      { d: 'M44 46 L56 48 L56 94 L44 84 Z', tone: -12 },
      { d: 'M84 48 L96 46 L96 84 L84 94 Z', tone: -20 },
      { d: 'M44 84 L56 94 L50 106 L24 106 Z', tone: -18 },
      { d: 'M84 94 L96 84 L116 106 L90 106 Z', tone: -26 },
      { d: 'M56 94 L84 94 L90 106 L82 118 L58 118 L50 106 Z', tone: -28 }
    ],
    ridges: 'M70 12 L56 48 L56 94 M70 12 L84 48 L84 94 M44 46 L56 48 L84 48 L96 46 M44 84 L56 94 L84 94 L96 84'
  },
  {
    id: 'lotus',
    name: 'Lotus Gem',
    eyeCenter: { x: 70, y: 74 },
    silhouette: 'M70 18 L92 48 L122 52 L106 94 L70 116 L34 94 L18 52 L48 48 Z',
    facets: [
      { d: 'M70 18 L92 48 L70 64 L48 48 Z', tone: 28 },
      { d: 'M18 52 L48 48 L52 84 L34 94 Z', tone: 12 },
      { d: 'M92 48 L122 52 L106 94 L88 84 Z', tone: -12 },
      { d: 'M48 48 L70 64 L92 48 L88 84 L70 96 L52 84 Z', tone: 6 },
      { d: 'M34 94 L52 84 L70 96 L88 84 L106 94 L70 116 Z', tone: -24 }
    ],
    ridges: 'M70 18 L70 64 M48 48 L52 84 L70 96 L88 84 L92 48 M34 94 L52 84 M106 94 L88 84'
  },
  {
    id: 'bubble',
    name: 'Prism Bubble',
    eyeCenter: { x: 70, y: 64 },
    silhouette: 'M34 26 L106 26 L120 44 L120 82 L104 96 L54 96 L32 118 L38 96 L20 82 L20 44 Z',
    facets: [
      { d: 'M34 26 L106 26 L96 42 L44 42 Z', tone: 26 },
      { d: 'M20 44 L34 26 L44 42 L36 52 Z', tone: 14 },
      { d: 'M106 26 L120 44 L104 52 L96 42 Z', tone: -8 },
      { d: 'M44 42 L96 42 L104 52 L104 76 L94 84 L46 84 L36 76 L36 52 Z', tone: 6 },
      { d: 'M20 44 L36 52 L36 76 L20 82 Z', tone: -12 },
      { d: 'M104 52 L120 44 L120 82 L104 76 Z', tone: -20 },
      { d: 'M20 82 L36 76 L46 84 L94 84 L104 76 L120 82 L104 96 L54 96 L32 118 L38 96 Z', tone: -26 }
    ],
    ridges: 'M34 26 L44 42 L96 42 L106 26 M20 44 L36 52 L36 76 L20 82 M120 44 L104 52 L104 76 L120 82 M36 76 L46 84 L94 84 L104 76'
  }
];

export const GEM_PALETTES = [
  { name: 'Amethyst Violet', primary: '#8b5cf6', eye: '#0f0a1f', glow: '#c4b5fd' },
  { name: 'Cyber Cyan', primary: '#06b6d4', eye: '#04141c', glow: '#67e8f9' },
  { name: 'Ruby Crimson', primary: '#f43f5e', eye: '#1c050b', glow: '#fda4af' },
  { name: 'Emerald Mint', primary: '#10b981', eye: '#031710', glow: '#6ee7b7' },
  { name: 'Solar Amber', primary: '#f59e0b', eye: '#1a1002', glow: '#fde68a' },
  { name: 'Rose Quartz', primary: '#ec4899', eye: '#1c0612', glow: '#f9a8d4' },
  { name: 'Sapphire Cobalt', primary: '#1559ed', eye: '#061024', glow: '#93c5fd' },
  { name: 'Obsidian Holo', primary: '#52525b', eye: '#09090b', glow: '#e4e4e7' },
  { name: 'Pearl Prism', primary: '#e4e4e7', eye: '#18181b', glow: '#ffffff' }
];

export const MOOD_OPTIONS = [
  { id: 'idle', label: 'Idle' },
  { id: 'thinking', label: 'Thinking' },
  { id: 'happy', label: 'Happy' },
  { id: 'excited', label: 'Excited' },
  { id: 'focus', label: 'Laser Focus' }
];

export const MOTION_PRESETS = [
  { id: 'levitate', label: 'Levitate' },
  { id: 'pulse', label: 'Prism Pulse' },
  { id: 'orbital', label: 'Orbital Warp' },
  { id: 'cyber', label: 'Cyber Glitch' },
  { id: 'bounce', label: 'Heartbeat' }
];


export const defaultPrismAvatar={shape:"gembot-facet",style:"prism",primary:"#8b5cf6",eyes:"#0f0a1f",mood:"idle",motion:"levitate",speed:1,depth:1,tracking:true,shimmer:true,particles:false};
export function normalizePrismAvatar(value){
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const choice=(key,items,fallback)=>items.some(item=>item.id===value[key])?value[key]:fallback;
 const hex=(key)=>/^#[0-9a-f]{6}$/i.test(value[key])?value[key]:defaultPrismAvatar[key];
 const number=(key,min,max)=>typeof value[key]==="number"&&Number.isFinite(value[key])?Math.min(max,Math.max(min,value[key])):defaultPrismAvatar[key];
 return {shape:choice("shape",PRISM_SHAPES,"diamond"),style:value.style==="flat"?"flat":"prism",primary:hex("primary"),eyes:hex("eyes"),mood:choice("mood",MOOD_OPTIONS,"happy"),motion:choice("motion",MOTION_PRESETS,"levitate"),speed:number("speed",.3,2),depth:number("depth",0,2),tracking:value.tracking!==false,shimmer:value.shimmer===true,particles:value.particles===true};
}

// These supplied silhouettes use only absolute M/L polygon coordinates.
export function fittedPrismViewBox(shape){
 const points=shape.silhouette.match(/-?\d+(?:\.\d+)?/g).map(Number);
 const xs=points.filter((_,index)=>index%2===0),ys=points.filter((_,index)=>index%2===1);
 const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 const edge=Math.max(right-left,bottom-top)+4;
 return `${(left+right-edge)/2} ${(top+bottom-edge)/2} ${edge} ${edge}`;
}
