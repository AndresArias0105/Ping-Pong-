import * as THREE from "three";

const $ = (selector) => document.querySelector(selector);
const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;
const random = (min, max) => min + Math.random() * (max - min);

const TABLE = Object.freeze({
  width: 3.4,
  length: 5.6,
  netHeight: 0.38,
  playerZ: 2.25,
  botZ: -2.25,
  ballRadius: 0.075,
  gravity: 9.8,
});

const WINNING_SCORE = 7;
const STORAGE_KEY = "ping-pong-neon.save.v1";

const BOT_STYLES = Object.freeze({
  guardian: {
    name: "Muralla",
    styleName: "Defensivo",
    color: 0x79cfe8,
    cssColor: "#79cfe8",
    speed: 2.55,
    reach: 0.42,
    error: 0.18,
    missChance: 0.05,
    idleRange: 0.52,
  },
  viper: {
    name: "Viper",
    styleName: "Agresivo",
    color: 0xef7d87,
    cssColor: "#ef7d87",
    speed: 3.9,
    reach: 0.36,
    error: 0.28,
    missChance: 0.1,
    idleRange: 0.9,
  },
  nexus: {
    name: "Nébula",
    styleName: "Caótico",
    color: 0xb7a0d8,
    cssColor: "#b7a0d8",
    speed: 3.25,
    reach: 0.38,
    error: 0.4,
    missChance: 0.13,
    idleRange: 1.15,
  },
});

const POWER_TYPES = Object.freeze({
  fire: {
    key: "fire",
    name: "Fuego",
    color: 0xff8a3d,
    cssColor: "#ff8a3d",
    trail: 0xffa259,
    orbLabel: "Orbe de fuego",
    ballLabel: "Bola de fuego",
    slow: 0,
  },
  ice: {
    key: "ice",
    name: "Hielo",
    color: 0x8fd8ff,
    cssColor: "#8fd8ff",
    trail: 0xbdefff,
    orbLabel: "Orbe de hielo",
    ballLabel: "Bola de hielo",
    slow: 3.2,
  },
  shock: {
    key: "shock",
    name: "Eléctrico",
    color: 0xf2e46b,
    cssColor: "#f2e46b",
    trail: 0xfff3a3,
    orbLabel: "Orbe eléctrico",
    ballLabel: "Bola eléctrica",
    slow: 0,
  },
});

const POWER_KEYS = Object.keys(POWER_TYPES);

const HEAT_TIERS = Object.freeze([
  {
    level: 1,
    threshold: 3,
    key: "ball",
    kicker: "Racha de 3",
    label: "La bola arde",
  },
  {
    level: 2,
    threshold: 5,
    key: "net",
    kicker: "Racha de 5",
    label: "La red se enciende",
  },
  {
    level: 3,
    threshold: 8,
    key: "arena",
    kicker: "Racha de 8",
    label: "La arena se ilumina",
  },
  {
    level: 4,
    threshold: 10,
    key: "aura",
    kicker: "Racha de 10",
    label: "Aura de fuego",
  },
]);

const HEAT_STAGE_NAMES = Object.freeze([
  "Fría",
  "Bola en llamas",
  "Red ardiente",
  "Arena en llamas",
  "Aura de fuego",
]);

const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
const lowPower = coarsePointer
  || (navigator.hardwareConcurrency || 8) <= 2
  || (navigator.deviceMemory || 8) <= 2;

const dateFormatter = new Intl.DateTimeFormat("es", {
  day: "2-digit",
  month: "short",
});

function loadDatabase() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!parsed || typeof parsed !== "object") throw new Error("Empty save");
    return {
      nickname: typeof parsed.nickname === "string" ? parsed.nickname.slice(0, 16) : "",
      matches: Array.isArray(parsed.matches)
        ? parsed.matches.filter((match) => match && typeof match === "object").slice(0, 30)
        : [],
      bestRally: Number.isFinite(parsed.bestRally) ? Math.max(0, parsed.bestRally) : 0,
      muted: Boolean(parsed.muted),
      botKey: ["guardian", "viper", "nexus"].includes(parsed.botKey) ? parsed.botKey : "guardian",
    };
  } catch {
    return { nickname: "", matches: [], bestRally: 0, muted: false, botKey: "guardian" };
  }
}

function randomNormal() {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
}

const TOON_RAMP = (() => {
  const ramp = new THREE.DataTexture(new Uint8Array([96, 176, 255]), 3, 1, THREE.RedFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
})();

function createToonMaterial({ roughness, metalness, ...params } = {}) {
  return new THREE.MeshToonMaterial({ gradientMap: TOON_RAMP, ...params });
}

const OUTLINE_VERTEX_SHADER = `
  uniform float uThickness;

  void main() {
    vec3 displaced = position + normal * uThickness;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const OUTLINE_FRAGMENT_SHADER = `
  uniform vec3 uColor;

  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function addOutline(mesh, thickness = 0.02, color = 0x1a1233) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uThickness: { value: thickness },
    },
    vertexShader: OUTLINE_VERTEX_SHADER,
    fragmentShader: OUTLINE_FRAGMENT_SHADER,
    side: THREE.BackSide,
  });
  const outline = new THREE.Mesh(mesh.geometry, material);
  outline.raycast = () => {};
  mesh.add(outline);
  return outline;
}

const SKY_VERTEX_SHADER = `
  varying vec3 vDir;

  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  varying vec3 vDir;

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 c = uHorizon;
    c = mix(c, uMid, step(0.08, h));
    c = mix(c, uTop, step(0.32, h));
    c = mix(c, uGround, step(h, -0.02));

    vec3 sunDir = normalize(vec3(0.42, 0.26, -1.0));
    float s = dot(d, sunDir);
    float disc = smoothstep(0.9935, 0.9945, s);
    float halo = smoothstep(0.975, 0.9935, s) * 0.35;
    c = mix(c, vec3(1.0, 0.9, 0.55), disc);
    c += vec3(1.0, 0.7, 0.4) * halo * (1.0 - disc);

    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

// Ajustes visuales del fuego estilo cartoon. Solo afectan al aspecto:
// coordenadas, hitboxes y estados no dependen de estos valores.
const FIRE_STYLE = Object.freeze({
  speed: 1.0,          // velocidad global de la animación (>1 más rápido)
  wave: 0.08,          // amplitud de la ondulación lateral
  steps: 5,            // escalones de reducción de anchura hacia la punta
  flameScale: 1.0,     // tamaño general del fuego de la bola y de la red
  netCellWidth: 0.26,  // ancho de cada lengua de la red (mundo)
  netSpreadSpeed: 2.4, // velocidad (unidades/s) con la que el fuego se propaga por la red
  sparkSpeed: 1.0,     // velocidad de ascenso de las chispas
  sparkSize: 1.0,      // tamaño de las chispas (multiplicador)
});

const FIRE_VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FIRE_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uSeed;
  uniform float uIntensity;  // encendido global (0..1)
  uniform float uSpeed;
  uniform float uWave;
  uniform float uSteps;
  uniform float uMode;       // 0 = bola, 1 = red
  uniform float uIgnite;     // progreso de encendido de la bola (0..1)
  uniform float uWidth;      // ancho del panel de la red (mundo)
  uniform float uHeight;     // alto del panel de la red (mundo)
  uniform float uCellWidth;  // ancho de cada lengua de la red (mundo)
  uniform float uIgniteX;    // punto de la red donde empezó a prender
  uniform float uSpreadDist; // distancia que ya ha recorrido el fuego por la red
  uniform vec3 uHot;         // núcleo amarillo
  uniform vec3 uMid;         // cuerpo naranja
  uniform vec3 uCool;        // puntas carmesí
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Lengua con escalones: la anchura baja por cortes duros hasta la punta.
  float tongue(vec2 p, float halfWidth, float tipHeight, float steps) {
    float t = clamp(p.y / max(tipHeight, 0.001), 0.0, 1.0);
    float tq = floor(t * steps) / steps;
    float w = halfWidth * pow(max(1.0 - tq, 0.0), 0.7);
    float side = w - abs(p.x);
    float top = tipHeight - p.y;
    return smoothstep(-0.01, 0.01, min(side, top));
  }

  // Un grupo de lenguas (cuerpo, lóbulos, núcleo y corazón) con ondulación fluida.
  // Devuelve (contorno, cuerpo, núcleo, corazón) como máscaras 0..1.
  vec4 flameCluster(vec2 q, float seed, float t, float height) {
    float sway = sin(q.y * 4.0 - t * 4.0 + seed) * uWave * q.y
      + (vnoise(vec2(q.y * 3.0 - t * 2.0, seed)) - 0.5) * uWave * 1.6 * q.y;
    vec2 s = vec2(q.x - sway, q.y);

    float breathe = 0.92 + 0.08 * sin(t * 12.0 + seed);
    float tipN = vnoise(vec2(seed * 1.7 + s.x * 3.0, t * 2.2)) - 0.5;

    float outer = tongue(s, 0.5 * breathe, height * (0.92 + tipN * 0.35), uSteps);
    float side = tongue(vec2(s.x - 0.2, s.y), 0.22 * breathe, height * (0.62 + tipN * 0.3), uSteps);
    float sideR = tongue(vec2(s.x + 0.18, s.y), 0.2 * breathe, height * (0.58 - tipN * 0.3), uSteps);
    float body = max(tongue(s, 0.3 * breathe, height * (0.66 + tipN * 0.25), uSteps), max(side, sideR));
    float core = tongue(vec2(s.x, s.y + 0.02), 0.15 * breathe, height * (0.38 + tipN * 0.2), uSteps);
    float heart = tongue(vec2(s.x, s.y + 0.005), 0.06 * breathe, height * 0.18, uSteps);
    return vec4(max(outer, max(side, sideR)), body, core, heart);
  }

  void main() {
    float t = uTime * 1.6 * uSpeed;
    vec4 acc = vec4(0.0);
    float edge = 1.0;

    if (uMode < 0.5) {
      // BOLA: llama central con dos lóbulos, creciendo desde la base según uIgnite.
      vec2 p = vec2(vUv.x - 0.5, vUv.y);
      acc = max(acc, flameCluster(p, uSeed, t, uIgnite));
      acc = max(acc, flameCluster(vec2(p.x - 0.17, p.y), uSeed + 7.0, t, uIgnite * 0.7));
      acc = max(acc, flameCluster(vec2(p.x + 0.17, p.y), uSeed + 13.0, t, uIgnite * 0.7));
      edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(0.0, 0.12, 1.0 - vUv.x);
    } else {
      // RED: una sola pieza. Cada lengua crece desde el punto de prendido hacia los lados.
      float x = (vUv.x - 0.5) * uWidth;
      float cell = floor((x + uWidth * 0.5) / uCellWidth);
      for (int k = -1; k <= 1; k += 1) {
        float id = cell + float(k);
        float cx = (id + 0.5) * uCellWidth - uWidth * 0.5;
        float dist = abs(cx - uIgniteX);
        float grow = clamp((uSpreadDist - dist) / uCellWidth, 0.0, 1.0);
        grow = grow * grow * (3.0 - 2.0 * grow);
        float h = (0.8 + hash(vec2(id, 3.1)) * 0.8) * grow;
        vec2 q = vec2((x - cx) / uCellWidth, vUv.y * uHeight / (uCellWidth * 2.0));
        acc = max(acc, flameCluster(q, hash(vec2(id, 7.3)) * 40.0, t, h));
      }
      edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(0.0, 0.04, 1.0 - vUv.x);
    }

    // Fundido en el borde superior del panel: el rectángulo nunca se ve.
    edge *= 1.0 - smoothstep(0.88, 1.0, vUv.y);

    // Colores planos con cortes definidos: sin degradados.
    vec3 color = uCool;
    color = mix(color, uMid, step(0.5, acc.y));
    color = mix(color, uHot, step(0.5, acc.z));
    color = mix(color, mix(uHot, vec3(1.0), 0.6), step(0.5, acc.w));

    float alpha = acc.x * edge * uIntensity;
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const AURA_VERTEX_SHADER = `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = position;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const AURA_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uGain;
  uniform vec3 uColor;
  uniform vec3 uHotColor;
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;

  void main() {
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = 1.0 - abs(dot(normalize(vNormalW), viewDir));
    float wave = 0.5 + 0.5 * sin(uTime * 9.0 + vLocalPos.y * 26.0 + vLocalPos.x * 14.0);
    float edge = fresnel + wave * 0.12;
    float band = step(0.45, edge);
    float hot = step(0.75, edge);
    vec3 color = mix(uColor, uHotColor, hot);
    float alpha = uOpacity * uGain * (0.22 + 0.55 * band + 0.3 * hot) * (0.85 + 0.15 * wave);
    if (alpha < 0.01) discard;

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Ruido de valor 3D compartido por los shaders del fuego de la bola.
const FIRE_NOISE_GLSL = `
  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float vnoise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    float a = mix(
      mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    );
    float b = mix(
      mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    );
    return mix(a, b, f.z);
  }
`;

// Envoltorio de fuego de la bola: una esfera que se eleva con el ruido y cuyas
// llamas suben por la altura. Bandas planas: carmesí, naranja, amarillo.
const BALL_FIRE_VERTEX_SHADER = `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uSeed;
  uniform float uIgnite;
  uniform float uRadius;
  varying vec3 vObj;
  varying float vHeight;

  ${FIRE_NOISE_GLSL}

  void main() {
    float h = clamp(position.y / uRadius * 0.5 + 0.5, 0.0, 1.0);
    float t = uTime * uSpeed;
    float n = vnoise3(vec3(position.x * 7.0, position.y * 3.4 - t * 3.4, position.z * 7.0) + uSeed);
    // Solo la mitad superior se estira en lenguas; la base se queda pegada a la bola.
    float lift = smoothstep(0.30, 1.0, h) * uIgnite;
    vec3 p = position + normal * (n - 0.30) * uRadius * 1.15 * lift;
    vObj = p;
    vHeight = h;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const BALL_FIRE_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uSpeed;
  uniform float uSeed;
  uniform float uIgnite;
  uniform float uIntensity;
  uniform vec3 uHot;
  uniform vec3 uMid;
  uniform vec3 uCool;
  varying vec3 vObj;
  varying float vHeight;

  ${FIRE_NOISE_GLSL}

  void main() {
    float t = uTime * uSpeed;
    // Dominio estirado en vertical y desplazado hacia arriba: las llamas suben.
    vec3 q = vec3(vObj.x * 6.0, vObj.y * 2.2 - t * 2.6, vObj.z * 6.0) + uSeed;
    float f = 0.65 * vnoise3(q) + 0.35 * vnoise3(q * 2.1 + vec3(3.7, -t * 1.3, 1.9));

    // Umbrales que suben con la altura (las puntas son más ralas) y con el encendido.
    float flick = sin(t * 11.0 + uSeed) * 0.025;
    float thr = mix(0.5, 0.66, vHeight) + (1.0 - uIgnite) * 0.8 + flick;
    float midT = thr + 0.07;
    float coreT = thr + 0.16 - vHeight * 0.08;

    float alpha = step(thr, f) * uIntensity;
    if (alpha < 0.01) discard;

    vec3 color = uCool;
    color = mix(color, uMid, step(midT, f));
    color = mix(color, uHot, step(coreT, f));
    color = mix(color, mix(uHot, vec3(1.0), 0.6), step(coreT + 0.08, f) * step(vHeight, 0.5));

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function createBallFireMaterial({ seed = 0, radius = 0.13, hot = 0xffe64a, mid = 0xff6a10, cool = 0xd0102c } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uSpeed: { value: FIRE_STYLE.speed },
      uIgnite: { value: 0 },
      uIntensity: { value: 0 },
      uRadius: { value: radius },
      uHot: { value: new THREE.Color(hot) },
      uMid: { value: new THREE.Color(mid) },
      uCool: { value: new THREE.Color(cool) },
    },
    vertexShader: BALL_FIRE_VERTEX_SHADER,
    fragmentShader: BALL_FIRE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.FrontSide,
  });
}

function createFireMaterial({
  mode = 0,
  seed = 0,
  intensity = 1,
  width = 1,
  height = 1,
  hot = 0xffb020,
  mid = 0xff4a00,
  cool = 0x8a0800,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uIntensity: { value: intensity },
      uSpeed: { value: FIRE_STYLE.speed },
      uWave: { value: FIRE_STYLE.wave },
      uSteps: { value: FIRE_STYLE.steps },
      uMode: { value: mode },
      uIgnite: { value: 0 },
      uWidth: { value: width },
      uHeight: { value: height },
      uCellWidth: { value: FIRE_STYLE.netCellWidth },
      uIgniteX: { value: 0 },
      uSpreadDist: { value: width },
      uHot: { value: new THREE.Color(hot) },
      uMid: { value: new THREE.Color(mid) },
      uCool: { value: new THREE.Color(cool) },
    },
    vertexShader: FIRE_VERTEX_SHADER,
    fragmentShader: FIRE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
}

function createAuraMaterial(color, side = THREE.BackSide, gain = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uGain: { value: gain },
      uColor: { value: new THREE.Color(color) },
      uHotColor: { value: new THREE.Color(0xffb020) },
    },
    vertexShader: AURA_VERTEX_SHADER,
    fragmentShader: AURA_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side,
  });
}

class NeonPingPong {
  constructor() {
    this.canvas = $(`#gameCanvas`);
    this.ui = {
      menu: $("#menuScreen"),
      hud: $("#gameHud"),
      skipLink: $("#skipLink"),
      form: $("#startForm"),
      nickname: $("#nickname"),
      nicknameError: $("#nicknameError"),
      playerName: $("#hudPlayerName"),
      botName: $("#hudBotName"),
      botStyle: $("#hudBotStyle"),
      playerScore: $("#playerScore"),
      botScore: $("#botScore"),
      rally: $("#rallyLabel"),
      servePrompt: $("#servePrompt"),
      servePromptText: $("#servePromptText"),
      pointToast: $("#pointToast"),
      pointEyebrow: $("#pointEyebrow"),
      pointTitle: $("#pointTitle"),
      hitFeedback: $("#hitFeedback"),
      pauseScreen: $("#pauseScreen"),
      endScreen: $("#endScreen"),
      confirmScreen: $("#confirmScreen"),
      confirmTitle: $("#confirmTitle"),
      confirmMessage: $("#confirmMessage"),
      confirmYes: $("#confirmYes"),
      confirmNo: $("#confirmNo"),
      soundButton: $("#soundButton"),
      mobileHit: $("#mobileHit"),
      mobileTilt: $("#mobileTilt"),
      tiltLeft: $("#tiltLeft"),
      tiltRight: $("#tiltRight"),
      mobileHint: $("#mobileHint"),
      history: $("#matchHistory"),
      clearRecords: $("#clearRecords"),
      totalWins: $("#totalWins"),
      totalMatches: $("#totalMatches"),
      bestRally: $("#bestRally"),
      endEyebrow: $("#endEyebrow"),
      endTitle: $("#endTitle"),
      endSummary: $("#endSummary"),
      finalPlayerScore: $("#finalPlayerScore"),
      finalBotScore: $("#finalBotScore"),
      endBestRally: $("#endBestRally"),
      endPointsWon: $("#endPointsWon"),
      endBotStyle: $("#endBotStyle"),
      newRecord: $("#newRecord"),
      powerStatus: $("#powerStatus"),
      powerStatusText: $("#powerStatusText"),
      heatMeter: $("#heatMeter"),
      heatFill: $("#heatFill"),
      heatStage: $("#heatStage"),
      heatToast: $("#heatToast"),
      heatToastKicker: $("#heatToastKicker"),
      heatToastTitle: $("#heatToastTitle"),
    };

    this.db = loadDatabase();
    this.state = "menu";
    this.pausedFrom = "playing";
    this.selectedBot = this.db.botKey;
    this.config = {
      nickname: this.db.nickname || "Jugador",
      botKey: this.db.botKey,
      bot: BOT_STYLES[this.db.botKey],
    };
    this.scores = { player: 0, bot: 0 };
    this.matchStats = { bestRally: 0, pointsWon: 0 };
    this.currentRally = 0;
    this.lastHitter = null;
    this.validBounce = false;
    this.bounceSide = null;
    this.ballCurve = 0;
    this.pointResetAt = 0;
    this.elapsed = 0;
    this.cameraKick = 0;
    this.keys = new Set();
    this.input = {
      targetX: 0,
      targetY: 0.72,
      pointerId: null,
      touchStarted: 0,
      touchX: 0,
      touchY: 0,
      lastTouchX: 0,
      lastTouchY: 0,
      lastTouchAt: 0,
      nextSwipeAt: 0,
      swipeX: 0,
      swipeY: 0,
      swipePower: 0,
      swipeAt: 0,
      tilt: 0,
      tiltHold: 0,
    };
    this.audioContext = null;
    this.masterGain = null;
    this.pendingConfirm = null;
    this.confirmBackground = [];
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.lowPower = lowPower;
    this.maxPixelRatio = this.lowPower ? 1.25 : 1.75;

    // ---- Multijugador ----
    this.mode = "bot"; // "bot" | "multiplayer"
    this.ws = null;
    // Prioridad: meta `neon-ws-url` > localhost:3001 > mismo origen (wss en producción).
    const wsMeta = document.querySelector('meta[name="neon-ws-url"]');
    const wsOverride = wsMeta && wsMeta.content ? wsMeta.content.trim() : "";
    const isLocal = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    this.wsUrl = wsOverride || (isLocal ? "ws://localhost:3001" : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`);
    this.side = null; // "left" | "right"
    this.opponentName = "Oponente";
    this.remote = {
      connected: false,
      ready: false,
      leftPaddle: { x: 0, y: 0.72 },
      rightPaddle: { x: 0, y: 0.72 },
      ball: { x: 0, y: 0.5, z: 0 },
      scores: { left: 0, right: 0 },
      state: "waiting",
      rally: 0,
      seq: 0,
    };
    this.localInputSeq = 0;
    this.pendingLocalReady = false;
    this.mpError = null;
    this.mpLobby = null; // nodo del panel de lobby (se crea bajo demanda)
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.performance = { frames: 0, start: performance.now(), checks: 0 };
    this.ballPowerVisual = null;
    this.trailBoost = 1;
    this.trailColor = 0xd7f171;
    this.nextPowerAt = 0;
    this.heatLevel = 0;
    this.heatStreak = 0;
    this.heatGlow = { ball: 0, net: 0, arena: 0, aura: 0 };
    this.heatToastUntil = 0;
    this.pendingHeatTier = null;
    this.cameraX = 0;
    this.cameraLookX = 0;
    this.viewport = this.readViewport();
    this.cameraFraming = {
      fov: 64,
      y: 1.6,
      z: 3.8,
      targetZ: -1.4,
      narrow: 0,
    };

    this.velocity = new THREE.Vector3();
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.pointerPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -TABLE.playerZ);
    this.pointerHit = new THREE.Vector3();
    this.cameraTarget = new THREE.Vector3();
    this.tempVector = new THREE.Vector3();
    this.tempTarget = new THREE.Vector3();

    this.initRenderer();
    this.initScene();
    this.updateViewport();
    this.bindEvents();
    const savedBotRadio = document.querySelector(`input[name='botStyle'][value='${this.selectedBot}']`);
    if (savedBotRadio) savedBotRadio.checked = true;
    this.setupBot(this.selectedBot);
    this.updateSoundButton();
    this.renderRecords();
    this.ui.nickname.value = this.db.nickname;
    this.ui.mobileHit.hidden = true;
    this.ui.mobileTilt.hidden = true;
    this.ui.mobileHint.hidden = true;
    this.ball.visible = false;

    // Botón de multijugador en el menú principal.
    const playPanel = document.querySelector(".play-panel");
    if (playPanel && !document.getElementById("mpMenuButtons")) {
      const mpStrip = document.createElement("div");
      mpStrip.id = "mpMenuButtons";
      mpStrip.style.cssText = "display:flex;flex-direction:column;gap:10px;margin-top:14px";
      mpStrip.innerHTML = `
        <button id="mpCreateButton" class="primary-button start-button" type="button">
          <span>Crear partida (código)</span>
        </button>
        <button id="mpJoinButton" class="secondary-button start-button" type="button">
          <span>Unirse con código</span>
        </button>
      `;
      playPanel.appendChild(mpStrip);
      document.getElementById("mpCreateButton").addEventListener("click", () => this.createMultiplayer());
      document.getElementById("mpJoinButton").addEventListener("click", () => this.joinLobbyUI());
    }

    this.timer = new THREE.Timer();
    this.timer.connect(document);
    this.renderer.setAnimationLoop(() => this.animate());
  }

  readViewport() {
    const visual = window.visualViewport;
    const width = Math.max(
      1,
      Math.round(visual?.width || window.innerWidth || document.documentElement.clientWidth || 1),
    );
    const height = Math.max(
      1,
      Math.round(visual?.height || window.innerHeight || document.documentElement.clientHeight || 1),
    );
    return { width, height, aspect: width / height };
  }

  updateViewport() {
    const previous = this.viewport;
    this.viewport = this.readViewport();
    const { width, height, aspect } = this.viewport;
    const sizeChanged = !previous || previous.width !== width || previous.height !== height;
    const narrow = clamp((1.35 - aspect) / 0.9, 0, 1);
    const framing = {
      fov: 64 + narrow * 14,
      y: 1.6 + narrow * 0.42,
      z: 3.8 + narrow * 3.2,
      targetZ: -1.4 + narrow * 0.55,
      narrow,
    };
    this.cameraFraming = framing;

    if (this.camera) {
      this.camera.aspect = aspect;
      this.camera.fov = framing.fov;
      this.camera.updateProjectionMatrix();
    }

    if (!this.renderer || !sizeChanged) return;

    const cap = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.pixelRatio = Math.min(this.pixelRatio, cap);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height);

    if (this.canvas) {
      this.canvas.style.width = `${width}px`;
      this.canvas.style.height = `${height}px`;
    }
  }

  initRenderer() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !this.lowPower,
        powerPreference: "high-performance",
      });
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(this.viewport.width, this.viewport.height);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.toneMappingExposure = 1.02;
      this.renderer.shadowMap.enabled = !this.lowPower;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
    } catch (error) {
      $(".hero-copy").textContent =
        "No se pudo iniciar WebGL. Abre el juego en un navegador actualizado con aceleración gráfica activada.";
       $("button[type='submit']").disabled = true;
      throw error;
    }
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.scene.fog = new THREE.FogExp2(0xc2508f, 0.035);
    this.baseFog = this.scene.fog.color.clone();
    this.hotFog = new THREE.Color(0x7a1a18);

    this.camera = new THREE.PerspectiveCamera(
      64,
      this.viewport.aspect,
      0.05,
      80,
    );
    this.camera.position.set(0, 1.6, 3.8);
    this.camera.lookAt(0, 0.5, -1.4);

    this.createSky();
    this.createArena();
    this.createPaddles();
    this.createBall();
    this.createPowerOrb();
    this.createLights();
    this.createHeatVisuals();
  }

  createSky() {
    this.skyBase = {
      top: new THREE.Color(0x1d1455),
      mid: new THREE.Color(0x4a2a8f),
      horizon: new THREE.Color(0xc2508f),
    };
    this.skyHot = {
      top: new THREE.Color(0x2a0a1a),
      mid: new THREE.Color(0x7a1a18),
      horizon: new THREE.Color(0xff5a1f),
    };
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: this.skyBase.top.clone() },
        uMid: { value: this.skyBase.mid.clone() },
        uHorizon: { value: this.skyBase.horizon.clone() },
        uGround: { value: new THREE.Color(0x140c2e) },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(45, 32, 16), this.skyMaterial);
    sky.renderOrder = -1;
    this.scene.add(sky);
  }

  setSkyHeat(amount) {
    if (!this.skyMaterial) return;
    const uniforms = this.skyMaterial.uniforms;
    uniforms.uTop.value.copy(this.skyBase.top).lerp(this.skyHot.top, amount);
    uniforms.uMid.value.copy(this.skyBase.mid).lerp(this.skyHot.mid, amount);
    uniforms.uHorizon.value.copy(this.skyBase.horizon).lerp(this.skyHot.horizon, amount);
    if (this.scene.fog) this.scene.fog.color.copy(this.baseFog).lerp(this.hotFog, amount);
  }

  createFloorTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    context.fillStyle = "#2a2468";
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = "#322b78";
    context.fillRect(0, 0, 64, 64);
    context.fillRect(64, 64, 64, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(20, 20);
    return texture;
  }

  createArena() {
    const arena = new THREE.Group();
    this.scene.add(arena);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      createToonMaterial({ color: 0xffffff, map: this.createFloorTexture() }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.4;
    floor.receiveShadow = true;
    arena.add(floor);
    this.floorMaterial = floor.material;
    this.floorBaseColor = floor.material.color.clone();


    const table = new THREE.Group();
    arena.add(table);

    const tableMaterial = createToonMaterial({
      color: 0x1d8fe1,
      roughness: 0.72,
      metalness: 0.12,
    });
    this.tableMaterial = tableMaterial;
    this.tableBaseColor = tableMaterial.color.clone();
    const edgeMaterial = createToonMaterial({
      color: 0x2b2f72,
      roughness: 0.45,
      metalness: 0.65,
    });

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE.width, 0.16, TABLE.length),
      tableMaterial,
    );
    top.position.y = -0.08;
    top.receiveShadow = true;
    top.castShadow = true;
    table.add(top);
    addOutline(top, 0.022);

    const apronMaterial = createToonMaterial({
      color: 0x0f4f96,
      roughness: 0.55,
      metalness: 0.5,
    });
    const apronLong = new THREE.BoxGeometry(0.08, 0.2, TABLE.length);
    for (const side of [-1, 1]) {
      const apron = new THREE.Mesh(apronLong, apronMaterial);
      apron.position.set(side * (TABLE.width / 2 + 0.015), -0.16, 0);
      table.add(apron);
    }

    const lineMaterial = new THREE.MeshBasicMaterial({
      color: 0xe5f5f1,
      transparent: true,
      opacity: 0.9,
    });
    const lineY = 0.012;
    const sideLineGeometry = new THREE.BoxGeometry(0.025, 0.009, TABLE.length - 0.12);
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(sideLineGeometry, lineMaterial);
      line.position.set(side * (TABLE.width / 2 - 0.075), lineY, 0);
      table.add(line);
    }

    const endLineGeometry = new THREE.BoxGeometry(TABLE.width - 0.12, 0.009, 0.025);
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(endLineGeometry, lineMaterial);
      line.position.set(0, lineY, side * (TABLE.length / 2 - 0.075));
      table.add(line);
    }

    const centerLine = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.008, TABLE.length - 0.14),
      new THREE.MeshBasicMaterial({ color: 0xd8ebe7, transparent: true, opacity: 0.24 }),
    );
    centerLine.position.y = lineY;
    table.add(centerLine);

    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0x48c9d8,
      transparent: true,
      opacity: 0.32,
    });
    const underGlow = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE.width + 0.08, 0.018, TABLE.length + 0.08),
      glowMaterial,
    );
    underGlow.position.y = -0.205;
    table.add(underGlow);
    this.underGlowMaterial = glowMaterial;
    this.underGlowBaseColor = glowMaterial.color.clone();
    this.hotUnderGlowColor = new THREE.Color(0xff7a33);

    const legGeometry = new THREE.BoxGeometry(0.12, 1.24, 0.12);
    for (const x of [-1.34, 1.34]) {
      for (const z of [-2.15, 2.15]) {
        const leg = new THREE.Mesh(legGeometry, edgeMaterial);
        leg.position.set(x, -0.82, z);
        leg.castShadow = true;
        table.add(leg);
      }
    }

    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.07, 0.07), edgeMaterial);
    crossBar.position.set(0, -1.17, -2.15);
    table.add(crossBar);

    this.createNet(table);

    this.ringMaterial = new THREE.MeshBasicMaterial({
      color: BOT_STYLES.guardian.color,
      transparent: true,
      opacity: 0.2,
    });
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.012, 6, this.lowPower ? 56 : 96),
      this.ringMaterial,
    );
    ring.position.set(0, 1.3, -5.8);
    arena.add(ring);
    this.arenaRing = ring;

    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.12, 0.008, 6, this.lowPower ? 56 : 96),
      new THREE.MeshBasicMaterial({ color: 0x79cfe8, transparent: true, opacity: 0.09 }),
    );
    outerRing.position.copy(ring.position);
    arena.add(outerRing);
    this.outerRing = outerRing;

    for (const side of [-1, 1]) {
      const lightBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.025, 2.8, 0.025),
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0x79cfe8 : 0xb7a0d8, transparent: true, opacity: 0.5 }),
      );
      lightBar.position.set(side * 4.6, 0.7, -4.8);
      arena.add(lightBar);
    }

    const particleCount = this.lowPower ? 110 : 240;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i += 1) {
      positions[i * 3] = random(-10, 10);
      positions[i * 3 + 1] = random(-1, 7);
      positions[i * 3 + 2] = random(-10, 5);
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        color: 0xfff3b0,
        size: 0.03,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      }),
    );
    arena.add(this.dust);
    this.dustMaterial = this.dust.material;
    this.dustBaseColor = this.dust.material.color.clone();
    this.hotDustColor = new THREE.Color(0xff9a5a);
  }

  createNet(parent) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, 256, 64);
    context.strokeStyle = "rgba(255, 255, 255, 0.92)";
    context.lineWidth = 3;
    for (let x = 0; x <= 256; x += 12) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, 64);
      context.stroke();
    }
    for (let y = 0; y <= 64; y += 10) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(256, y);
      context.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(TABLE.width + 0.25, TABLE.netHeight),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    net.position.y = TABLE.netHeight / 2;
    parent.add(net);

    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE.width + 0.29, 0.035, 0.035),
      createToonMaterial({ color: 0xe6eeeb, roughness: 0.7 }),
    );
    tape.position.y = TABLE.netHeight;
    parent.add(tape);

    const postGeometry = new THREE.CylinderGeometry(0.025, 0.025, TABLE.netHeight + 0.1, 12);
    const postMaterial = createToonMaterial({
      color: 0x8a9ba2,
      metalness: 0.8,
      roughness: 0.25,
    });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(postGeometry, postMaterial);
      post.position.set(side * (TABLE.width / 2 + 0.16), TABLE.netHeight / 2, 0);
      parent.add(post);
    }

    this.netMesh = net;
    this.netMaterial = net.material;
    this.netBaseColor = net.material.color.clone();
    this.netHotColor = new THREE.Color(0xff7a33);
    this.netTapeMaterial = tape.material;
    this.netTapeBaseColor = tape.material.color.clone();
  }

  createPaddle(faceColor, rimColor) {
    const group = new THREE.Group();
    const rubberMaterial = createToonMaterial({
      color: 0x1e1b3a,
      roughness: 0.83,
      metalness: 0.03,
    });
    const faceMaterial = createToonMaterial({
      color: faceColor,
      emissive: faceColor,
      emissiveIntensity: 0.08,
      roughness: 0.72,
      metalness: 0.04,
    });
    const rimMaterial = createToonMaterial({
      color: rimColor,
      emissive: rimColor,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.55,
    });

    const segments = this.lowPower ? 26 : 40;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.065, segments), rubberMaterial);
    body.rotation.x = Math.PI / 2;
    body.castShadow = true;
    group.add(body);
    addOutline(body, 0.02);

    const front = new THREE.Mesh(new THREE.CircleGeometry(0.286, segments), faceMaterial);
    front.position.z = 0.036;
    group.add(front);

    const back = new THREE.Mesh(new THREE.CircleGeometry(0.286, segments), faceMaterial.clone());
    back.position.z = -0.036;
    back.rotation.y = Math.PI;
    group.add(back);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.31, 0.014, 8, this.lowPower ? 28 : 44),
      rimMaterial,
    );
    group.add(rim);

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.4, 0.095),
      createToonMaterial({ color: 0xe39a5b }),
    );
    handle.position.y = -0.4;
    handle.castShadow = true;
    group.add(handle);
    addOutline(handle, 0.016);

    const grip = new THREE.Mesh(
      new THREE.BoxGeometry(0.145, 0.22, 0.105),
      createToonMaterial({ color: 0x2a2445 }),
    );
    grip.position.y = -0.49;
    group.add(grip);

    const auraHullMaterial = createAuraMaterial(rimColor, THREE.BackSide);
    const auraRingMaterial = createAuraMaterial(rimColor, THREE.DoubleSide);
    const auraOuterMaterial = createAuraMaterial(0xff4a00, THREE.BackSide, 0.42);
    auraOuterMaterial.userData.keepColor = true;
    const aura = new THREE.Group();
    aura.visible = false;
    const hullSegments = this.lowPower ? 20 : 36;

    const bodyHull = new THREE.Mesh(
      new THREE.CylinderGeometry(0.338, 0.338, 0.105, hullSegments),
      auraHullMaterial,
    );
    bodyHull.rotation.x = Math.PI / 2;
    aura.add(bodyHull);

    const handleHull = new THREE.Mesh(
      new THREE.BoxGeometry(0.162, 0.44, 0.135),
      auraHullMaterial,
    );
    handleHull.position.y = -0.4;
    aura.add(handleHull);

    const outerBodyHull = new THREE.Mesh(
      new THREE.CylinderGeometry(0.365, 0.365, 0.14, hullSegments),
      auraOuterMaterial,
    );
    outerBodyHull.rotation.x = Math.PI / 2;
    aura.add(outerBodyHull);

    const outerHandleHull = new THREE.Mesh(
      new THREE.BoxGeometry(0.185, 0.47, 0.165),
      auraOuterMaterial,
    );
    outerHandleHull.position.y = -0.4;
    aura.add(outerHandleHull);

    const rimGlow = new THREE.Mesh(
      new THREE.TorusGeometry(0.34, 0.018, 6, hullSegments * 2),
      auraRingMaterial,
    );
    aura.add(rimGlow);

    group.add(aura);
    group.userData.aura = {
      group: aura,
      materials: [auraHullMaterial, auraRingMaterial, auraOuterMaterial],
    };
    group.userData.faceMaterials = [front.material, back.material];
    group.userData.rimMaterial = rimMaterial;
    return group;
  }

  createPaddles() {
    this.player = {
      paddle: this.createPaddle(0xd94b5d, 0xd7f171),
      x: 0,
      y: 0.72,
      vx: 0,
      vy: 0,
      tiltX: 0,
      tiltZ: 0,
      yaw: 0,
      wobble: 0,
      recoil: 0,
      swingAge: 1,
      swingUntil: 0,
      nextSwingAt: 0,
      swipeAssistUntil: 0,
      chilledUntil: 0,
      baseAccent: 0xd7f171,
      accentColor: null,
    };
    this.player.paddle.rotation.y = Math.PI;
    this.player.paddle.scale.setScalar(0.62);
    this.player.paddle.position.set(0, 0.72, TABLE.playerZ);
    this.scene.add(this.player.paddle);

    this.bot = {
      paddle: this.createPaddle(0x242331, BOT_STYLES.guardian.color),
      x: 0,
      y: 0.9,
      targetX: 0,
      targetY: 0.9,
      vx: 0,
      vy: 0,
      tiltX: 0,
      tiltZ: 0,
      yaw: 0,
      wobble: 0,
      recoil: 0,
      errorOffset: 0,
      attempted: false,
      swingAge: 1,
      frozenUntil: 0,
      baseAccent: BOT_STYLES.guardian.color,
      accentColor: null,
    };
    this.bot.paddle.scale.setScalar(1.12);
    this.bot.paddle.position.set(0, 0.9, TABLE.botZ);
    this.scene.add(this.bot.paddle);

    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const glowContext = glowCanvas.getContext("2d");
    const gradient = glowContext.createRadialGradient(64, 64, 2, 64, 64, 62);
    gradient.addColorStop(0, "rgba(255, 255, 255, 0.75)");
    gradient.addColorStop(0.32, "rgba(255, 255, 255, 0.22)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    glowContext.fillStyle = gradient;
    glowContext.fillRect(0, 0, 128, 128);
    const glowTexture = new THREE.CanvasTexture(glowCanvas);
    glowTexture.colorSpace = THREE.SRGBColorSpace;
    this.glowTexture = glowTexture;
    this.botGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: BOT_STYLES.guardian.color,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.botGlow.scale.set(1.25, 1.25, 1);
    this.scene.add(this.botGlow);

    this.playerGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        color: 0xd7f171,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.playerGlow.scale.set(0.9, 0.9, 1);
    this.scene.add(this.playerGlow);
  }

  createBall() {
    this.ball = new THREE.Mesh(
      new THREE.SphereGeometry(TABLE.ballRadius, this.lowPower ? 16 : 24, this.lowPower ? 12 : 18),
      createToonMaterial({
        color: 0xfff8dc,
        emissive: 0x8b7e3d,
        emissiveIntensity: 0.25,
        roughness: 0.34,
        metalness: 0.02,
      }),
    );
    this.ball.castShadow = !this.lowPower;
    addOutline(this.ball, 0.011);
    this.scene.add(this.ball);

    this.ballLight = new THREE.PointLight(0xffedb0, 1.3, 1.7, 2);
    this.ball.add(this.ballLight);

    this.ballAura = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.ballAura.scale.set(0.9, 0.9, 1);
    this.ball.add(this.ballAura);

    this.trail = [];
    this.trailMeshes = [];
    const trailCount = this.lowPower ? 8 : 12;
    const trailGeometry = new THREE.SphereGeometry(
      TABLE.ballRadius * 0.72,
      this.lowPower ? 7 : 10,
      this.lowPower ? 5 : 8,
    );
    for (let i = 0; i < trailCount; i += 1) {
      const baseOpacity = (1 - i / trailCount) * 0.16;
      const material = new THREE.MeshBasicMaterial({
        color: 0xd7f171,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(trailGeometry, material);
      mesh.visible = false;
      mesh.userData.baseOpacity = baseOpacity;
      this.scene.add(mesh);
      this.trailMeshes.push(mesh);
      this.trail.push(new THREE.Vector3());
    }
    this.trailColor = 0xd7f171;
  }

  createPowerOrb() {
    const group = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.13, this.lowPower ? 0 : 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
    );
    const shell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.24, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        wireframe: true,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    glow.scale.set(1.25, 1.25, 1);
    group.add(core, shell, glow);
    group.visible = false;
    this.scene.add(group);

    this.powerOrb = {
      group,
      core,
      shell,
      glow,
      active: false,
      owner: null,
      type: null,
      age: 0,
      life: 0,
    };

    this.powerBursts = [];
    for (let i = 0; i < 2; i += 1) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTexture,
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      sprite.visible = false;
      this.scene.add(sprite);
      this.powerBursts.push({ sprite, age: 1, life: 0.55 });
    }
  }

  createLights() {
    this.hemisphereLight = new THREE.HemisphereLight(0xfff1dc, 0x2a1850, 1.0);
    this.scene.add(this.hemisphereLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    this.keyLight.position.set(-3, 6, 4);
    this.scene.add(this.keyLight);

    this.spotLight = new THREE.SpotLight(0xe3f7ff, 78, 20, Math.PI / 3.3, 0.55, 1.25);
    this.spotLight.position.set(0, 6.2, 1.1);
    this.spotLight.target.position.set(0, 0, -0.5);
    this.spotLight.castShadow = true;
    this.spotLight.shadow.mapSize.set(1024, 1024);
    this.spotLight.shadow.bias = -0.00035;
    this.spotLight.shadow.normalBias = 0.025;
    this.scene.add(this.spotLight, this.spotLight.target);

    this.cyanLight = new THREE.PointLight(0x52d9ff, 34, 12, 1.7);
    this.cyanLight.position.set(-4, 2.6, -3.5);
    this.scene.add(this.cyanLight);

    this.violetLight = new THREE.PointLight(0xa77bff, 28, 11, 1.7);
    this.violetLight.position.set(4, 2, -4.5);
    this.scene.add(this.violetLight);

    this.heatAmbientLight = new THREE.PointLight(0xff7a33, 0, 16, 1.8);
    this.heatAmbientLight.position.set(0, 3.4, 0);
    this.scene.add(this.heatAmbientLight);

    this.heatRimLight = new THREE.PointLight(0xff3b00, 0, 12, 1.8);
    this.heatRimLight.position.set(0, 1.2, -4.2);
    this.scene.add(this.heatRimLight);
  }

  createHeatVisuals() {
    // Fuego de la bola: envoltorio 3D que abraza la bola y sube por su superficie.
    const fs = FIRE_STYLE.flameScale;
    this.ballFlameGroup = new THREE.Group();
    this.ballFlameGroup.visible = false;
    this.scene.add(this.ballFlameGroup);
    const ballFireRadius = 0.19 * fs;
    this.ballFire = new THREE.Mesh(
      new THREE.SphereGeometry(ballFireRadius, 32, 20),
      createBallFireMaterial({
        seed: random(0, 40),
        radius: ballFireRadius,
        hot: 0xffe64a,
        mid: 0xff6a10,
        cool: 0xd0102c,
      }),
    );
    this.ballFire.frustumCulled = false;
    this.ballFire.renderOrder = 4;
    this.ballFlameGroup.add(this.ballFire);

    // Disco plano (sin degradado radial) para chispas y núcleo cartoon.
    const sparkCanvas = document.createElement("canvas");
    sparkCanvas.width = 32;
    sparkCanvas.height = 32;
    const sparkContext = sparkCanvas.getContext("2d");
    sparkContext.fillStyle = "#ffffff";
    sparkContext.beginPath();
    sparkContext.arc(16, 16, 15, 0, Math.PI * 2);
    sparkContext.fill();
    this.sparkTexture = new THREE.CanvasTexture(sparkCanvas);
    this.sparkTexture.colorSpace = THREE.SRGBColorSpace;

    // Red: un único panel de fuego que cubre toda la red. Las lenguas se generan en el
    // shader, así que no hay planos apilados ni rectángulos visibles.
    const netFireWidth = TABLE.width + 0.4;
    const netFireHeight = 1.2 * fs;
    this.netFlameGroup = new THREE.Group();
    this.netFlameGroup.visible = false;
    this.scene.add(this.netFlameGroup);
    this.netFire = new THREE.Mesh(
      new THREE.PlaneGeometry(netFireWidth, netFireHeight),
      createFireMaterial({
        mode: 1,
        seed: random(0, 40),
        intensity: 0,
        width: netFireWidth,
        height: netFireHeight,
        hot: 0xffe03a,
        mid: 0xff6a00,
        cool: 0xc8102e,
      }),
    );
    this.netFire.position.set(0, TABLE.netHeight + netFireHeight / 2, 0);
    this.netFire.frustumCulled = false;
    this.netFire.renderOrder = 4;
    this.netFlameGroup.add(this.netFire);
    // Estado del prendido de la red: punto de cruce de la bola y momento de encendido.
    this.netIgniteX = 0;
    this.netIgniteAt = -1000;
    this.netCrossX = 0;
    this.netWasLit = false;
    this.prevBallZ = undefined;

    this.netHeatLight = new THREE.PointLight(0xff6a2a, 0, 5, 2);
    this.netHeatLight.position.set(0, TABLE.netHeight + 0.25, 0);
    this.scene.add(this.netHeatLight);

    this.netEmbers = this.createEmbers(this.lowPower ? 10 : 22, {
      width: TABLE.width + 0.1,
      yMin: TABLE.netHeight,
      yMax: TABLE.netHeight + 1.1,
      depth: 0.14,
      size: 0.05,
      color: 0xff7a10,
    });
    this.scene.add(this.netEmbers.points);

    this.ballEmbers = this.createEmbers(this.lowPower ? 6 : 12, {
      width: 0.24,
      yMin: -0.05,
      yMax: 0.5,
      depth: 0.18,
      size: 0.032,
      color: 0xffd21f,
    });
    this.ballFlameGroup.add(this.ballEmbers.points);
  }

  createEmbers(count, { width, yMin, yMax, depth, size, color }) {
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = random(-width / 2, width / 2);
      positions[i * 3 + 1] = random(yMin, yMax);
      positions[i * 3 + 2] = random(-depth / 2, depth / 2);
      speeds[i] = random(0.2, 0.6);
      phases[i] = random(0, Math.PI * 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      map: this.sparkTexture,
      color,
      size: size * FIRE_STYLE.sparkSize,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.visible = false;
    return { points, positions, speeds, phases, geometry, material };
  }

  bindEvents() {
    this.ui.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const nickname = this.validateNickname();
      if (!nickname) return;
      this.initAudio();
      this.config.nickname = nickname;
      this.db.nickname = nickname;
      this.saveDatabase();
      this.startMatch();
    });

    this.ui.nickname.addEventListener("input", () => {
      this.ui.nickname.removeAttribute("aria-invalid");
      this.ui.nicknameError.textContent = "";
    });

    document.querySelectorAll("input[name='botStyle']").forEach((input) => {
      input.addEventListener("change", () => {
        if (!input.checked) return;
        this.selectedBot = input.value;
        this.db.botKey = input.value;
        this.saveDatabase();
        this.setupBot(input.value);
        this.playSound("select");
      });
    });

    $("#pauseButton").addEventListener("click", () => this.pauseGame());
    $("#resumeButton").addEventListener("click", () => this.resumeGame());
    $("#restartButton").addEventListener("click", () => {
      this.askConfirm({
        title: "¿Reiniciar el partido?",
        message: "Se perderá el marcador actual, pero tus récords guardados se mantienen.",
        label: "Sí, reiniciar",
        onConfirm: () => {
          this.ui.pauseScreen.hidden = true;
          this.startMatch();
        },
      });
    });
    $("#exitButton").addEventListener("click", () => {
      this.askConfirm({
        title: "¿Salir al menú?",
        message: "El partido actual no se guardará en el registro.",
        label: "Sí, salir",
        onConfirm: () => this.returnToMenu(),
      });
    });
    $("#rematchButton").addEventListener("click", () => this.startMatch());
    $("#changeRivalButton").addEventListener("click", () => this.returnToMenu());
    $("#clearRecords").addEventListener("click", () => {
      if (!this.db.matches.length) return;
      this.askConfirm({
        title: "¿Borrar el historial?",
        message: "Se eliminarán todos los marcadores y el récord de rally de este dispositivo.",
        label: "Sí, borrar todo",
        onConfirm: () => {
          this.db.matches = [];
          this.db.bestRally = 0;
          this.saveDatabase();
          this.renderRecords();
          $("#historyTitle").focus();
        },
      });
    });
    this.ui.confirmNo.addEventListener("click", () => this.closeConfirm(false));
    this.ui.confirmYes.addEventListener("click", () => this.closeConfirm(true));

    this.ui.soundButton.addEventListener("click", () => {
      this.db.muted = !this.db.muted;
      this.saveDatabase();
      this.updateSoundButton();
      if (!this.db.muted) {
        this.initAudio();
        this.playSound("select");
      }
    });

    this.ui.mobileHit.addEventListener("click", (event) => {
      event.preventDefault();
      this.initAudio();
      this.primaryAction();
    });

    const bindTilt = (button, direction) => {
      const start = (event) => {
        event.preventDefault();
        this.input.tiltHold = direction;
        button.setPointerCapture?.(event.pointerId);
      };
      const stop = () => {
        if (this.input.tiltHold === direction) this.input.tiltHold = 0;
      };
      button.addEventListener("pointerdown", start);
      button.addEventListener("pointerup", stop);
      button.addEventListener("pointercancel", stop);
      button.addEventListener("pointerleave", stop);
      button.addEventListener("lostpointercapture", stop);
    };
    bindTilt(this.ui.tiltLeft, -1);
    bindTilt(this.ui.tiltRight, 1);

    this.canvas.addEventListener("pointermove", (event) => {
      this.updatePointerTarget(event);
      if (event.pointerType !== "touch" || this.input.pointerId !== event.pointerId) return;
      event.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - this.input.lastTouchAt);
      const dx = event.clientX - this.input.lastTouchX;
      const dy = event.clientY - this.input.lastTouchY;
      const rect = this.canvas.getBoundingClientRect();
      const normX = dx / Math.max(1, rect.width);
      const normY = dy / Math.max(1, rect.height);
      const normDistance = Math.hypot(normX, normY);
      const speed = Math.hypot(dx, dy) / dt;
      this.input.lastTouchX = event.clientX;
      this.input.lastTouchY = event.clientY;
      this.input.lastTouchAt = now;

      if (normDistance > 0.0015) {
        this.input.swipeX = normX / normDistance;
        this.input.swipeY = -normY / normDistance;
        this.input.swipePower = Math.max(
          this.input.swipePower * 0.55,
          clamp((normDistance / dt) / 0.006, 0, 1),
        );
        this.input.swipeAt = now;
      }

      if (speed > 0.45 && now > this.input.nextSwipeAt) {
        this.input.nextSwipeAt = now + 220;
        this.player.swipeAssistUntil = now + 240;
        if (this.state === "playing") this.swing();
      }
    });

    this.canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      this.initAudio();
      this.updatePointerTarget(event);
      if (event.pointerType === "touch") {
        const now = performance.now();
        this.input.pointerId = event.pointerId;
        this.input.touchStarted = now;
        this.input.touchX = event.clientX;
        this.input.touchY = event.clientY;
        this.input.lastTouchX = event.clientX;
        this.input.lastTouchY = event.clientY;
        this.input.lastTouchAt = now;
        this.input.swipeX = 0;
        this.input.swipeY = 0;
        this.input.swipePower = 0;
        this.input.swipeAt = 0;
        this.canvas.setPointerCapture(event.pointerId);
      } else {
        this.primaryAction();
      }
    });

    this.canvas.addEventListener("pointerup", (event) => {
      if (event.pointerType !== "touch" || this.input.pointerId !== event.pointerId) return;
      const rect = this.canvas.getBoundingClientRect();
      const totalX = event.clientX - this.input.touchX;
      const totalY = event.clientY - this.input.touchY;
      const totalNorm = Math.hypot(totalX / Math.max(1, rect.width), totalY / Math.max(1, rect.height));
      const duration = Math.max(1, performance.now() - this.input.touchStarted);
      if (totalNorm > 0.008) {
        this.input.swipeX = (totalX / Math.max(1, rect.width)) / totalNorm;
        this.input.swipeY = -(totalY / Math.max(1, rect.height)) / totalNorm;
        this.input.swipePower = Math.max(
          this.input.swipePower,
          clamp((totalNorm / duration) / 0.004, 0, 1),
        );
        this.input.swipeAt = performance.now();
      }
      this.updatePointerTarget(event);
      const travel = Math.hypot(totalX, totalY);
      if (travel < 18 && duration < 300) this.primaryAction();
      this.input.pointerId = null;
      if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId);
    });

    this.canvas.addEventListener("pointercancel", () => {
      this.input.pointerId = null;
    });
    this.canvas.addEventListener("contextmenu", (event) => event.preventDefault());

    window.addEventListener("keydown", (event) => {
      if (event.code === "Tab") {
        this.trapModalFocus(event);
        return;
      }

      if (event.code === "Escape" && !this.ui.confirmScreen.hidden) {
        event.preventDefault();
        this.closeConfirm(false);
        return;
      }

      if (!this.ui.confirmScreen.hidden) return;

      if (event.code === "Escape" && this.state === "gameover") {
        event.preventDefault();
        this.returnToMenu();
        return;
      }

      const modalOpen = !this.ui.pauseScreen.hidden || !this.ui.endScreen.hidden;
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(event.code)) {
        if (this.state !== "menu" && !modalOpen) event.preventDefault();
      }
      this.keys.add(event.code);

      if (event.code === "Space" && !event.repeat && !modalOpen && this.state !== "menu") {
        this.initAudio();
        this.primaryAction();
      }
      if ((event.code === "Escape" || event.code === "KeyP") && !event.repeat) {
        if (this.state === "paused") this.resumeGame();
        else if (["playing", "serve", "point"].includes(this.state)) this.pauseGame();
      }
      const isTyping = event.target instanceof HTMLElement
        && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName);
      if (event.code === "KeyM" && !event.repeat && !isTyping) {
        this.ui.soundButton.click();
      }
    });

    window.addEventListener("keyup", (event) => this.keys.delete(event.code));
    window.addEventListener("blur", () => this.keys.clear());
    window.addEventListener("resize", () => this.onResize());
    window.visualViewport?.addEventListener("resize", () => this.onResize());
    window.visualViewport?.addEventListener("scroll", () => this.onResize());
    window.addEventListener("orientationchange", () => {
      window.setTimeout(() => this.onResize(), 140);
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && ["playing", "serve", "point"].includes(this.state)) {
        this.pauseGame();
      }
    });

    window.addEventListener("beforeunload", (event) => {
      if (["playing", "serve", "point", "paused"].includes(this.state)) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
  }

  validateNickname() {
    const nickname = this.ui.nickname.value.trim().replace(/\s+/g, " ");
    let message = "";
    if ([...nickname].length < 2) {
      message = "Escribe al menos 2 caracteres para entrar.";
    } else if (!/^[\p{L}\p{N} _.-]+$/u.test(nickname)) {
      message = "Usa letras, números, espacios, puntos o guiones.";
    }

    if (message) {
      this.ui.nicknameError.textContent = message;
      this.ui.nickname.setAttribute("aria-invalid", "true");
      this.ui.nickname.focus();
      return null;
    }

    this.ui.nickname.value = nickname;
    this.ui.nickname.removeAttribute("aria-invalid");
    this.ui.nicknameError.textContent = "";
    return nickname;
  }

  setupBot(botKey) {
    const bot = BOT_STYLES[botKey] || BOT_STYLES.guardian;
    this.selectedBot = botKey;
    document.documentElement.style.setProperty("--bot-accent", bot.cssColor);
    this.ui.botName.textContent = bot.name;
    this.ui.botStyle.textContent = bot.styleName;

    if (this.bot) {
      for (const material of this.bot.paddle.userData.faceMaterials) {
        material.color.setHex(0x242331);
        material.emissive.setHex(bot.color);
        material.emissiveIntensity = 0.1;
      }
      this.bot.paddle.userData.rimMaterial.color.setHex(bot.color);
      this.bot.paddle.userData.rimMaterial.emissive.setHex(bot.color);
      this.bot.paddle.userData.rimMaterial.emissiveIntensity = 0.9;
      this.bot.baseAccent = bot.color;
      this.bot.accentColor = null;
      this.ringMaterial.color.setHex(bot.color);
      if (this.botGlow) this.botGlow.material.color.setHex(bot.color);
    }
  }

  startMatch() {
    const botKey = document.querySelector("input[name='botStyle']:checked")?.value || this.selectedBot;
    this.db.botKey = botKey;
    this.saveDatabase();
    this.config = {
      nickname: this.ui.nickname.value.trim() || this.config.nickname || "Jugador",
      botKey,
      bot: BOT_STYLES[botKey],
    };
    this.setupBot(botKey);
    this.scores = { player: 0, bot: 0 };
    this.matchStats = { bestRally: 0, pointsWon: 0 };
    this.currentRally = 0;
    this.resetHeat();
    this.cameraX = 0;
    this.cameraLookX = 0;
    this.bot.x = 0;
    this.bot.y = 0.9;
    this.bot.targetX = 0;
    this.bot.targetY = 0.9;
    this.velocity.set(0, 0, 0);
    this.ballCurve = 0;
    this.clearBallPowerVisual();
    this.deactivatePowerOrb();
    this.updatePowerStatus();
    this.schedulePower(6, 10);
    this.player.chilledUntil = 0;
    this.bot.frozenUntil = 0;
    this.player.accentColor = null;
    this.bot.accentColor = null;

    this.input.targetX = 0;
    this.input.targetY = 0.72;
    this.input.tilt = 0;
    this.input.tiltHold = 0;
    this.player.x = 0;
    this.player.y = 0.72;
    this.player.yaw = 0;
    this.player.paddle.position.set(0, 0.72, TABLE.playerZ);

    this.ui.playerName.textContent = this.config.nickname;
    this.ui.botName.textContent = this.config.bot.name;
    this.ui.menu.hidden = true;
    this.ui.skipLink.hidden = true;
    this.ui.endScreen.hidden = true;
    this.ui.pauseScreen.hidden = true;
    this.ui.hud.hidden = false;
    this.ui.mobileHit.hidden = false;
    this.ui.mobileTilt.hidden = false;
    this.ui.mobileHint.hidden = false;
    this.canvas.inert = false;
    this.ui.hud.inert = false;
    this.ball.visible = true;
    this.updateScoreboard();
    this.prepareServe();
    this.resumeAudio();
    requestAnimationFrame(() => this.canvas.focus({ preventScroll: true }));
  }

  returnToMenu() {
    this.state = "menu";
    this.lastHitter = null;
    this.velocity.set(0, 0, 0);
    this.ball.visible = false;
    this.clearBallPowerVisual();
    this.deactivatePowerOrb();
    this.resetHeat();
    this.cameraX = 0;
    this.cameraLookX = 0;
    this.updatePowerStatus();
    this.player.chilledUntil = 0;
    this.bot.frozenUntil = 0;
    this.player.accentColor = null;
    this.bot.accentColor = null;
    this.ui.menu.hidden = false;
    this.ui.skipLink.hidden = false;
    this.ui.hud.hidden = true;
    this.ui.pauseScreen.hidden = true;
    this.ui.endScreen.hidden = true;
    this.ui.servePrompt.hidden = true;
    this.ui.pointToast.hidden = true;
    this.ui.mobileHit.hidden = true;
    this.ui.mobileTilt.hidden = true;
    this.ui.mobileHint.hidden = true;
    this.trailMeshes.forEach((mesh) => { mesh.visible = false; });
    this.canvas.inert = false;
    this.ui.hud.inert = false;
    this.renderRecords();
    requestAnimationFrame(() => this.ui.nickname.focus());
  }

  prepareServe() {
    this.state = "serve";
    this.lastHitter = null;
    this.validBounce = false;
    this.bounceSide = null;
    this.ballCurve = 0;
    this.currentRally = 0;
    this.velocity.set(0, 0, 0);
    this.bot.attempted = false;
    this.updateHeat();
    if (this.pendingHeatTier) {
      this.showHeatToast(this.pendingHeatTier);
      this.pendingHeatTier = null;
    }
    this.clearBallPowerVisual();
    this.deactivatePowerOrb();
    this.updatePowerStatus();
    this.schedulePower(7, 11);
    this.player.chilledUntil = 0;
    this.bot.frozenUntil = 0;
    this.player.accentColor = null;
    this.bot.accentColor = null;
    this.ball.visible = true;
    this.ui.rally.textContent = "Rally 0";
    this.ui.pointToast.hidden = true;
    this.ui.servePrompt.hidden = false;
    this.ui.servePromptText.textContent = "Haz clic o pulsa espacio para sacar";
    this.ui.mobileHit.textContent = "Sacar";
    this.ui.mobileHit.setAttribute("aria-label", "Sacar la bola");
    this.attachBallToPaddle();
    this.resetTrail();
  }

  attachBallToPaddle() {
    this.ball.position.set(
      this.player.paddle.position.x + 0.16,
      this.player.paddle.position.y + 0.24,
      TABLE.playerZ - 0.32,
    );
  }

  serve() {
    if (this.state !== "serve") return;
    this.state = "playing";
    this.ui.servePrompt.hidden = true;
    this.ui.mobileHit.textContent = "Golpear";
    this.ui.mobileHit.setAttribute("aria-label", "Golpear la bola");
    this.attachBallToPaddle();
    this.lastHitter = "player";
    this.validBounce = false;
    this.currentRally = 1;
    this.matchStats.bestRally = Math.max(this.matchStats.bestRally, 1);
    this.ui.rally.textContent = "Rally 1";
    this.bot.attempted = false;
    this.heatStreak += 1;
    this.updateHeat();
    this.bot.errorOffset = randomNormal() * this.config.bot.error;
    this.launchBall(
      this.tempTarget.set(random(-0.65, 0.65), TABLE.ballRadius, random(-1.7, -0.8)),
      random(0.8, 0.9),
    );
    this.setTrailColor(this.getHeatTrailColor(this.config.bot.color));
    this.playSound("serve");
  }

  primaryAction() {
    if (this.mode === "multiplayer") {
      // En multijugador el servidor es autoridad: solo notificamos la intención.
      // El input continuo (posición) va por updateMultiplayer; esta acción se envía una vez.
      const action = this.state === "serve" ? "serve" : "swing";
      this.sendInput(this.input.targetX, this.input.targetY, action);
      return;
    }
    if (this.state === "serve") {
      this.serve();
    } else if (this.state === "playing") {
      this.swing();
    }
  }

  swing() {
    const now = performance.now();
    if (now < this.player.nextSwingAt) return;
    this.player.swingAge = 0;
    this.player.swingUntil = now + 300;
    this.player.nextSwingAt = now + 390;
    this.playSound("swing");
  }

  updatePointerTarget(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.raycaster.ray.intersectPlane(this.pointerPlane, this.pointerHit)) {
      this.input.targetX = clamp(this.pointerHit.x, -1.48, 1.48);
      this.input.targetY = clamp(this.pointerHit.y, 0.26, 1.5);
    }
  }

  updatePlayer(dt) {
    const keyboardSpeed = 1.9 * dt;
    if (this.keys.has("ArrowLeft") || this.keys.has("KeyA")) this.input.targetX -= keyboardSpeed;
    if (this.keys.has("ArrowRight") || this.keys.has("KeyD")) this.input.targetX += keyboardSpeed;
    if (this.keys.has("ArrowUp") || this.keys.has("KeyW")) this.input.targetY += keyboardSpeed;
    if (this.keys.has("ArrowDown") || this.keys.has("KeyS")) this.input.targetY -= keyboardSpeed;
    this.input.targetX = clamp(this.input.targetX, -1.48, 1.48);
    this.input.targetY = clamp(this.input.targetY, 0.26, 1.5);

    const tiltKey = (this.keys.has("KeyE") || this.keys.has("Period") ? 1 : 0)
      - (this.keys.has("KeyQ") || this.keys.has("Comma") ? 1 : 0)
      + this.input.tiltHold;
    if (tiltKey) {
      this.input.tilt = clamp(this.input.tilt + tiltKey * dt * 2.8, -0.62, 0.62);
    } else {
      this.input.tilt = damp(this.input.tilt, 0, 6, dt);
    }

    const now = performance.now();
    const chilled = now < this.player.chilledUntil;
    const response = chilled ? 5.5 : 19;
    const previousX = this.player.x;
    const previousY = this.player.y;
    this.player.x = damp(this.player.x, this.input.targetX, response, dt);
    this.player.y = damp(this.player.y, this.input.targetY, response, dt);
    const invDt = dt > 0.0001 ? 1 / dt : 0;
    this.player.vx = damp(this.player.vx, (this.player.x - previousX) * invDt, 12, dt);
    this.player.vy = damp(this.player.vy, (this.player.y - previousY) * invDt, 12, dt);
    this.player.swingAge += dt;
    this.player.wobble = damp(this.player.wobble, 0, 7, dt);
    this.player.recoil = damp(this.player.recoil, 0, 8, dt);

    const swingProgress = clamp(this.player.swingAge / 0.32, 0, 1);
    const swingArc = this.player.swingAge < 0.32
      ? Math.sin(Math.pow(swingProgress, 0.72) * Math.PI)
      : 0;
    const swingDir = Math.sign(this.ball.position.x - this.player.x)
      || Math.sign(this.player.vx)
      || 1;
    const swingOffset = swingArc * 0.2;
    const swingSweep = swingArc * 0.09 * swingDir;

    const autoTilt = clamp(this.player.vx * 0.075, -0.32, 0.32);
    const tiltTarget = clamp(this.input.tilt + autoTilt, -0.62, 0.62);
    this.player.yaw = damp(this.player.yaw, tiltTarget, 13, dt);
    const leanTarget = clamp(-this.player.vx * 0.1 + this.player.yaw * 0.22, -0.42, 0.42);
    const pitchTarget = clamp(this.player.vy * 0.085, -0.2, 0.2);
    this.player.tiltZ = damp(this.player.tiltZ, leanTarget, 10, dt);
    this.player.tiltX = damp(this.player.tiltX, pitchTarget, 10, dt);

    const idle = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.1) * 0.01;
    const idleX = this.reducedMotion ? 0 : Math.sin(this.elapsed * 1.35) * 0.006;
    const wobbleRoll = Math.sin(this.elapsed * 30) * this.player.wobble * 0.09;
    const orbColor = this.powerOrb?.active && this.powerOrb.owner === "player"
      ? POWER_TYPES[this.powerOrb.type].color
      : null;

    this.player.paddle.position.set(
      this.player.x + idleX + swingSweep,
      this.player.y + idle,
      TABLE.playerZ - swingOffset + this.player.recoil * 0.06,
    );
    this.player.paddle.rotation.x = this.player.tiltX - swingOffset * 1.15 + wobbleRoll + this.player.recoil * 0.2;
    this.player.paddle.rotation.y = Math.PI - this.player.yaw - swingSweep * 1.7 + Math.sin(this.elapsed * 0.9) * 0.012;
    this.player.paddle.rotation.z = this.player.tiltZ + Math.sin(this.elapsed * 1.6) * 0.008 + swingArc * 0.05 * swingDir;

    this.setPaddleAccent(this.player, chilled ? POWER_TYPES.ice.color : (orbColor ?? this.player.baseAccent));

    if (this.mode !== "multiplayer" && this.state === "serve") this.attachBallToPaddle();
  }

  updateBot(dt, time) {
    const style = this.config.bot;
    const now = performance.now();
    const frozen = now < this.bot.frozenUntil;
    let targetX = Math.sin(time * 0.72) * style.idleRange * 0.45;
    let targetY = 0.9 + Math.sin(time * 1.25) * 0.07;

    if (this.state === "playing" && this.lastHitter === "player" && this.velocity.z < -0.05) {
      const timeToPlane = (TABLE.botZ - this.ball.position.z) / this.velocity.z;
      if (timeToPlane > 0 && timeToPlane < 2) {
        const predictedX = this.ball.position.x + this.velocity.x * timeToPlane;
        const predictedY = this.ball.position.y + this.velocity.y * timeToPlane
          - 0.5 * TABLE.gravity * timeToPlane * timeToPlane;
        targetX = clamp(predictedX + this.bot.errorOffset, -1.47, 1.47);
        targetY = clamp(predictedY + 0.08, 0.38, 1.45);
      }
    }

    const chaosPulse = this.selectedBot === "nexus" ? 1 + Math.sin(time * 4.2) * 0.12 : 1;
    const frozenFactor = frozen ? 0.42 : 1;
    const speed = style.speed * chaosPulse * frozenFactor;
    this.bot.targetX = targetX;
    this.bot.targetY = targetY;
    const previousX = this.bot.x;
    const previousY = this.bot.y;
    this.bot.x = damp(this.bot.x, targetX, speed * 3.2, dt);
    this.bot.y = damp(this.bot.y, targetY, speed * 2.6, dt);
    const maxStepX = speed * dt * 1.15;
    const maxStepY = speed * 0.72 * dt * 1.15;
    if (Math.abs(this.bot.x - previousX) > maxStepX) {
      this.bot.x = previousX + Math.sign(this.bot.x - previousX) * maxStepX;
    }
    if (Math.abs(this.bot.y - previousY) > maxStepY) {
      this.bot.y = previousY + Math.sign(this.bot.y - previousY) * maxStepY;
    }
    const invDt = dt > 0.0001 ? 1 / dt : 0;
    this.bot.vx = damp(this.bot.vx, (this.bot.x - previousX) * invDt, 11, dt);
    this.bot.vy = damp(this.bot.vy, (this.bot.y - previousY) * invDt, 11, dt);
    this.bot.swingAge += dt;
    this.bot.wobble = damp(this.bot.wobble, 0, 7, dt);
    this.bot.recoil = damp(this.bot.recoil, 0, 8, dt);

    const swingProgress = clamp(this.bot.swingAge / 0.34, 0, 1);
    const swingArc = this.bot.swingAge < 0.34
      ? Math.sin(Math.pow(swingProgress, 0.7) * Math.PI)
      : 0;
    const swingDir = Math.sign(this.bot.vx)
      || Math.sign(this.ball.position.x - this.bot.x)
      || 1;
    const swingOffset = swingArc * 0.24;
    const swingSweep = swingArc * 0.1 * swingDir;
    const yawTarget = this.state === "playing"
      ? clamp((this.ball.position.x - this.bot.x) * 0.16, -0.5, 0.5)
      : Math.sin(time * 0.9) * 0.06;
    this.bot.yaw = damp(this.bot.yaw, yawTarget, 8, dt);
    const leanTarget = clamp(-this.bot.vx * 0.13 + this.bot.yaw * 0.2, -0.46, 0.46);
    const pitchTarget = clamp(this.bot.vy * 0.09, -0.22, 0.22);
    this.bot.tiltZ = damp(this.bot.tiltZ, leanTarget, 9, dt);
    this.bot.tiltX = damp(this.bot.tiltX, pitchTarget, 9, dt);
    const idle = this.reducedMotion ? 0 : Math.sin(time * 2.2) * 0.03;
    const idleX = this.reducedMotion ? 0 : Math.sin(time * 1.1) * 0.012;
    const wobbleRoll = Math.sin(time * 30) * this.bot.wobble * 0.11;
    const orbColor = this.powerOrb?.active && this.powerOrb.owner === "bot"
      ? POWER_TYPES[this.powerOrb.type].color
      : null;

    this.bot.paddle.position.set(
      this.bot.x + idleX + swingSweep,
      this.bot.y + idle,
      TABLE.botZ + swingOffset + this.bot.recoil * 0.05,
    );
    this.bot.paddle.rotation.x = this.bot.tiltX - 0.06 + swingOffset * 0.55 + wobbleRoll + this.bot.recoil * 0.22;
    this.bot.paddle.rotation.y = this.bot.yaw + swingSweep * 1.8;
    this.bot.paddle.rotation.z = this.bot.tiltZ + Math.sin(time * 1.4) * 0.035 + swingArc * 0.06 * swingDir;

    this.setPaddleAccent(this.bot, frozen ? POWER_TYPES.ice.color : (orbColor ?? this.bot.baseAccent));

    if (this.botGlow) {
      this.botGlow.position.set(
        this.bot.paddle.position.x,
        this.bot.paddle.position.y + 0.02,
        this.bot.paddle.position.z + 0.03,
      );
      this.botGlow.material.opacity = 0.34 + Math.sin(time * 2.2) * 0.07;
    }
  }

  launchBall(target, duration) {
    const from = this.ball.position;
    this.velocity.set(
      (target.x - from.x) / duration,
      (target.y - from.y + 0.5 * TABLE.gravity * duration * duration) / duration,
      (target.z - from.z) / duration,
    );
  }

  registerHit(hitter, soundName) {
    this.currentRally += 1;
    this.matchStats.bestRally = Math.max(this.matchStats.bestRally, this.currentRally);
    this.ui.rally.textContent = `Rally ${this.currentRally}`;
    this.bot.attempted = false;
    this.playSound(soundName || (hitter === "player" ? "playerHit" : "botHit"));
    if (hitter === "player") {
      this.heatStreak += 1;
      this.updateHeat();
    }
  }

  getPlayerStroke(quality) {
    const now = performance.now();
    const swipeFresh = now - this.input.swipeAt < 450;
    const swipePower = swipeFresh ? this.input.swipePower : 0;
    const swipeX = swipeFresh ? this.input.swipeX : 0;
    const swipeY = swipeFresh ? this.input.swipeY : 0;
    const motion = clamp(Math.hypot(this.player.vx, this.player.vy) / 6.5, 0, 1);
    const qualityPower = quality === "perfect" ? 1 : quality === "good" ? 0.62 : 0.25;
    let power = clamp(Math.max(motion, swipePower) * 0.72 + qualityPower * 0.28, 0.12, 1);
    if (quality === "block") power = Math.min(power, 0.3);

    return {
      power,
      vertical: clamp(this.player.vy / 3.4 + swipeY * 0.95, -1, 1),
      lateral: clamp(this.player.vx / 4.6 + swipeX * 0.9, -1, 1),
      sound: power > 0.72 ? "hardHit" : power < 0.32 ? "softHit" : "playerHit",
    };
  }

  describeStroke(stroke, quality) {
    if (stroke.vertical > 0.42) return { text: "¡Lob alto!", tone: "lob" };
    if (stroke.vertical < -0.42) return { text: "¡Drive plano!", tone: "drive" };
    if (stroke.power > 0.78) return { text: "¡Cañonazo!", tone: "hard" };
    if (stroke.power < 0.3) return { text: "Toque suave", tone: "soft" };
    if (quality === "perfect") return { text: "¡Perfecto!", tone: "hard" };
    if (quality === "block") return { text: "Bloqueo", tone: "soft" };
    return { text: "Buen golpe", tone: "" };
  }

  playerReturn(quality, offsetX) {
    this.clearBallPowerVisual();
    const contactX = this.ball.position.x;
    const contactY = this.ball.position.y;
    this.ball.position.set(contactX, contactY, TABLE.playerZ - 0.075);

    const stroke = this.getPlayerStroke(quality);
    const direction = Math.sign(this.player.x) || (Math.random() < 0.5 ? -1 : 1);
    const aim = this.player.yaw * 0.9;
    let targetX;
    let targetZ;
    let duration;
    let curve = 0;

    if (quality === "block") {
      targetX = clamp(
        this.player.x * 0.32 + stroke.lateral * 0.35 + random(-0.2, 0.2) + aim * 0.5,
        -0.9,
        0.9,
      );
      targetZ = random(-1.15, -0.7);
      duration = random(0.95, 1.08);
    } else {
      const aggression = quality === "perfect" ? 1 : 0.82;
      targetX = clamp(
        this.player.x * 0.58 * aggression
          + stroke.lateral * 0.95
          - offsetX * 1.15
          + direction * random(0.02, 0.14)
          + aim,
        -1.4,
        1.4,
      );

      const depth = 0.95 + stroke.power * 1.05;
      targetZ = -clamp(depth, 0.8, 2.05);
      duration = THREE.MathUtils.lerp(1.02, 0.56, stroke.power);

      if (stroke.vertical > 0.18) {
        targetZ = -clamp(0.78 + (1 - stroke.vertical) * 0.35 + stroke.power * 0.18, 0.72, 1.35);
        duration += stroke.vertical * 0.38;
      } else if (stroke.vertical < -0.18) {
        targetZ = -clamp(1.45 + (-stroke.vertical) * 0.55 + stroke.power * 0.18, 1.35, 2.05);
        duration -= (-stroke.vertical) * 0.1;
      }

      duration = clamp(duration, 0.52, 1.35);
      curve = stroke.lateral * 0.55 + random(-0.12, 0.12);
    }

    targetZ = -Math.abs(targetZ);

    const powerOrb = this.takePaddlePower("player");
    if (powerOrb) {
      if (powerOrb.key === "fire") {
        duration *= 0.74;
        targetZ -= 0.12;
      } else if (powerOrb.key === "ice") {
        this.bot.frozenUntil = performance.now() + powerOrb.slow * 1000;
        this.showHitFeedback("¡Congelado!");
      } else if (powerOrb.key === "shock") {
        duration *= 0.9;
        curve += (Math.random() < 0.5 ? -1 : 1) * random(0.9, 1.2);
      }
    }

    this.lastHitter = "player";
    this.validBounce = false;
    this.bounceSide = null;
    this.ballCurve = clamp(curve, -1.8, 1.8);
    this.launchBall(this.tempTarget.set(targetX, TABLE.ballRadius, targetZ), duration);
    this.bot.errorOffset = randomNormal() * this.config.bot.error;
    if (Math.random() < this.config.bot.missChance) {
      this.bot.errorOffset += (Math.random() < 0.5 ? -1 : 1) * random(0.35, 0.72);
    }

    this.player.wobble = 0.55 + stroke.power * 0.65;
    this.player.recoil = 0.45 + stroke.power * 0.8;
    this.registerHit("player", stroke.sound);
    this.cameraKick = 0.018 + stroke.power * 0.06 + (quality === "perfect" ? 0.015 : 0);
    if (powerOrb) {
      this.applyBallPowerVisual(powerOrb);
      this.showHitFeedback(`¡${powerOrb.name}!`);
      this.playSound("powerHit");
      this.cameraKick = Math.max(this.cameraKick, 0.055);
    } else {
      this.setTrailColor(this.getHeatTrailColor(0xd7f171));
      const label = this.describeStroke(stroke, quality);
      this.showHitFeedback(label.text, label.tone);
      if (quality === "perfect") this.playSound("perfect");
    }
  }

  botReturn() {
    this.clearBallPowerVisual();
    const style = this.config.bot;
    const botKey = this.config.botKey;
    const contactX = this.ball.position.x;
    const contactY = this.ball.position.y;
    this.ball.position.set(contactX, contactY, TABLE.botZ + 0.075);

    let targetX;
    let targetZ;
    let duration;
    let curve = 0;

    if (botKey === "guardian") {
      targetX = clamp(this.player.x * 0.28 + random(-0.82, 0.82), -1.1, 1.1);
      targetZ = random(0.7, 1.78);
      duration = random(0.88, 1.02);
    } else if (botKey === "viper") {
      const awayFromPlayer = -Math.sign(this.player.x || random(-1, 1));
      targetX = clamp(awayFromPlayer * random(0.7, 1.32) + random(-0.16, 0.16), -1.37, 1.37);
      targetZ = random(1.35, 1.98);
      duration = random(0.57, 0.67);
    } else {
      targetX = random(-1.36, 1.36);
      targetZ = random(0.62, 1.96);
      duration = random(0.63, 0.96);
      curve = random(-0.72, 0.72);
    }

    const power = this.takePaddlePower("bot");
    if (power) {
      if (power.key === "fire") {
        duration *= 0.8;
      } else if (power.key === "ice") {
        this.player.chilledUntil = performance.now() + power.slow * 1000;
        this.showHitFeedback("¡Congelado!");
      } else if (power.key === "shock") {
        duration *= 0.9;
        curve += (Math.random() < 0.5 ? -1 : 1) * random(0.8, 1.1);
      }
    }

    this.lastHitter = "bot";
    this.validBounce = false;
    this.bounceSide = null;
    this.bot.swingAge = 0;
    this.bot.wobble = 1;
    this.bot.recoil = 1;
    this.ballCurve = clamp(curve, -1.6, 1.6);
    this.launchBall(this.tempTarget.set(targetX, TABLE.ballRadius, targetZ), duration);
    this.registerHit("bot");
    if (power) {
      this.applyBallPowerVisual(power);
      this.playSound("powerHit");
    } else {
      this.setTrailColor(this.getHeatTrailColor(style.color));
    }
  }

  physicsStep(dt, now) {
    const previous = this.tempVector.set(
      this.ball.position.x,
      this.ball.position.y,
      this.ball.position.z,
    );

    if (this.ballCurve) {
      this.velocity.x += this.ballCurve * dt;
      this.ballCurve = damp(this.ballCurve, 0, 0.7, dt);
    }
    this.velocity.y -= TABLE.gravity * dt;
    this.ball.position.addScaledVector(this.velocity, dt);

    if (previous.z * this.ball.position.z <= 0 && Math.abs(previous.z - this.ball.position.z) > 0.0001) {
      const t = -previous.z / (this.ball.position.z - previous.z);
      const netY = THREE.MathUtils.lerp(previous.y, this.ball.position.y, t);
      if (netY < TABLE.netHeight + TABLE.ballRadius * 0.55) {
        const winner = this.lastHitter === "player" ? "bot" : "player";
        this.ball.position.y = Math.max(TABLE.ballRadius, netY);
        this.awardPoint(winner, "La bola tocó la red");
        return;
      }
    }

    const crossedGround = this.velocity.y < 0
      && previous.y > TABLE.ballRadius
      && this.ball.position.y <= TABLE.ballRadius;

    if (crossedGround) {
      const t = (previous.y - TABLE.ballRadius) / (previous.y - this.ball.position.y);
      const bounceX = THREE.MathUtils.lerp(previous.x, this.ball.position.x, t);
      const bounceZ = THREE.MathUtils.lerp(previous.z, this.ball.position.z, t);
      const onTable = Math.abs(bounceX) <= TABLE.width / 2
        && Math.abs(bounceZ) <= TABLE.length / 2;

      if (!onTable) {
        this.ball.position.set(bounceX, TABLE.ballRadius, bounceZ);
        const winner = this.validBounce ? this.lastHitter : (this.lastHitter === "player" ? "bot" : "player");
        const reason = this.validBounce
          ? (this.lastHitter === "player" ? "El rival no llegó" : "No llegaste a la bola")
          : (this.lastHitter === "player" ? "Tu devolución se fue fuera" : "La devolución rival se fue fuera");
        this.awardPoint(winner, reason);
        return;
      }

      const side = bounceZ < 0 ? "bot" : "player";
      const expectedSide = this.lastHitter === "player" ? "bot" : "player";
      this.ball.position.set(bounceX, TABLE.ballRadius, bounceZ);

      if (side !== expectedSide) {
        const winner = this.lastHitter === "player" ? "bot" : "player";
        this.awardPoint(winner, this.lastHitter === "player" ? "El rebote cayó en tu campo" : "La bola no cruzó la red");
        return;
      }

      if (this.validBounce) {
        this.awardPoint(
          this.lastHitter,
          this.lastHitter === "player" ? "Dos rebotes: el punto es tuyo" : "Dos rebotes en tu campo",
        );
        return;
      }

      this.validBounce = true;
      this.bounceSide = side;
      this.velocity.y = Math.abs(this.velocity.y) * 0.76;
      this.playSound("bounce");
    }

    if (
      this.lastHitter === "player"
      && this.validBounce
      && this.bounceSide === "bot"
      && !this.bot.attempted
      && this.velocity.z < 0
      && previous.z > TABLE.botZ
      && this.ball.position.z <= TABLE.botZ
    ) {
      this.bot.attempted = true;
      this.bot.swingAge = 0;
      const t = (previous.z - TABLE.botZ) / (previous.z - this.ball.position.z);
      const hitX = THREE.MathUtils.lerp(previous.x, this.ball.position.x, t);
      const hitY = THREE.MathUtils.lerp(previous.y, this.ball.position.y, t);
      const reach = this.config.bot.reach * (now < this.bot.frozenUntil ? 0.68 : 1);
      const withinReach = Math.abs(hitX - this.bot.x) <= reach
        && Math.abs(hitY - this.bot.y) <= 0.5;
      if (withinReach && Math.random() > this.config.bot.missChance * 0.45) {
        this.ball.position.set(hitX, hitY, TABLE.botZ + 0.07);
        this.botReturn();
        return;
      }
    }

    if (
      this.lastHitter === "bot"
      && this.validBounce
      && this.bounceSide === "player"
      && this.velocity.z > 0
      && previous.z < TABLE.playerZ
      && this.ball.position.z >= TABLE.playerZ
    ) {
      const t = (TABLE.playerZ - previous.z) / (this.ball.position.z - previous.z);
      const hitX = THREE.MathUtils.lerp(previous.x, this.ball.position.x, t);
      const hitY = THREE.MathUtils.lerp(previous.y, this.ball.position.y, t);
      const distance = Math.hypot(hitX - this.player.x, hitY - this.player.y);
      this.ball.position.set(hitX, hitY, TABLE.playerZ);
      const touchActive = this.input.pointerId !== null;
      const assist = now <= this.player.swipeAssistUntil;
      const hitRadius = touchActive || assist ? 0.66 : 0.56;

      if (distance < hitRadius && now <= this.player.swingUntil) {
        const timing = 1 - clamp(Math.abs(now - (this.player.swingUntil - 190)) / 190, 0, 1);
        const quality = distance < 0.24 && timing > 0.45 ? "perfect" : "good";
        this.playerReturn(quality, hitX - this.player.x);
        return;
      }

      const blockRadius = touchActive ? 0.38 : 0.28;
      if (distance < blockRadius || (assist && distance < 0.5)) {
        this.playerReturn("block", hitX - this.player.x);
        return;
      }
    }

    if (
      Math.abs(this.ball.position.x) > TABLE.width / 2 + 0.75
      || Math.abs(this.ball.position.z) > TABLE.length / 2 + 0.9
      || this.ball.position.y < -0.85
    ) {
      const winner = this.validBounce ? this.lastHitter : (this.lastHitter === "player" ? "bot" : "player");
      this.awardPoint(winner, winner === "player" ? "Bola fuera" : "No llegaste a la bola");
    }
  }

  updateBall(dt) {
    const now = performance.now();
    const steps = Math.max(1, Math.ceil(dt / 0.011));
    const step = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      this.physicsStep(step, now);
      if (this.state !== "playing") break;
    }
    this.ball.rotation.x += this.velocity.z * dt * 1.8;
    this.ball.rotation.z -= this.velocity.x * dt * 1.8;
  }

  awardPoint(winner, reason) {
    if (this.state !== "playing") return;
    this.state = "point";
    this.scores[winner] += 1;
    if (winner === "player") this.matchStats.pointsWon += 1;
    this.heatStreak = 0;
    this.pendingHeatTier = null;
    this.updateHeat();
    this.velocity.set(0, 0, 0);
    this.ballCurve = 0;
    this.clearBallPowerVisual();
    this.deactivatePowerOrb();
    this.updatePowerStatus();
    this.ui.heatToast.hidden = true;
    this.heatToastUntil = 0;
    this.pointResetAt = performance.now() + 1550;
    this.ui.servePrompt.hidden = true;
    this.ui.mobileHit.textContent = "Golpear";
    this.updateScoreboard();

    this.ui.pointEyebrow.textContent = winner === "player" ? "Punto para ti" : `Punto de ${this.config.bot.name}`;
    this.ui.pointTitle.textContent = reason;
    this.ui.pointToast.classList.toggle("point-toast--lost", winner === "bot");
    this.ui.pointToast.hidden = true;
    requestAnimationFrame(() => {
      if (this.state === "point") this.ui.pointToast.hidden = false;
    });

    this.playSound(winner === "player" ? "pointWin" : "pointLose");
    if (navigator.vibrate) navigator.vibrate(winner === "player" ? 24 : [18, 35, 18]);
  }

  isMatchOver() {
    const { player, bot } = this.scores;
    return (player >= WINNING_SCORE || bot >= WINNING_SCORE) && Math.abs(player - bot) >= 2;
  }

  finishMatch() {
    this.state = "gameover";
    const won = this.scores.player > this.scores.bot;
    const previousBest = this.db.bestRally || 0;
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date: new Date().toISOString(),
      name: this.config.nickname,
      bot: this.config.bot.name,
      botKey: this.config.botKey,
      playerScore: this.scores.player,
      botScore: this.scores.bot,
      won,
      bestRally: this.matchStats.bestRally,
    };

    this.db.matches.unshift(record);
    this.db.matches = this.db.matches.slice(0, 30);
    this.db.bestRally = Math.max(previousBest, this.matchStats.bestRally);
    this.saveDatabase();

    this.ui.endEyebrow.textContent = won ? "Victoria" : "Fin del partido";
    this.ui.endTitle.textContent = won ? "Has ganado" : `Ha ganado ${this.config.bot.name}`;
    this.ui.endSummary.textContent = won
      ? `${this.config.nickname}, has ganado a ${this.config.bot.name}.`
      : `${this.config.nickname}, ${this.config.bot.name} ha ganado la partida.`;
    this.ui.finalPlayerScore.textContent = this.scores.player;
    this.ui.finalBotScore.textContent = this.scores.bot;
    this.ui.endBestRally.textContent = this.matchStats.bestRally;
    this.ui.endPointsWon.textContent = this.scores.player;
    this.ui.endBotStyle.textContent = this.config.bot.styleName;
    this.ui.newRecord.hidden = !(this.matchStats.bestRally > previousBest && this.matchStats.bestRally > 1);
    this.clearBallPowerVisual();
    this.deactivatePowerOrb();
    this.updatePowerStatus();
    this.player.chilledUntil = 0;
    this.bot.frozenUntil = 0;
    this.player.accentColor = null;
    this.bot.accentColor = null;
    this.ui.pointToast.hidden = true;
    this.ui.servePrompt.hidden = true;
    this.ui.heatToast.hidden = true;
    this.heatToastUntil = 0;
    this.pendingHeatTier = null;
    this.ui.mobileHit.hidden = true;
    this.ui.mobileTilt.hidden = true;
    this.ui.mobileHint.hidden = true;
    this.canvas.inert = true;
    this.ui.hud.inert = true;
    this.ui.endScreen.hidden = false;
    this.playSound(won ? "matchWin" : "matchLose");
    requestAnimationFrame(() => $("#rematchButton").focus());
  }

  updateScoreboard() {
    this.ui.playerScore.textContent = this.scores.player;
    this.ui.botScore.textContent = this.scores.bot;
  }

  pauseGame() {
    if (!["playing", "serve", "point"].includes(this.state)) return;
    this.pausedFrom = this.state;
    this.state = "paused";
    this.ui.pauseScreen.hidden = false;
    this.ui.heatToast.hidden = true;
    this.heatToastUntil = 0;
    this.ui.mobileHit.hidden = true;
    this.ui.mobileTilt.hidden = true;
    this.ui.mobileHint.hidden = true;
    this.canvas.inert = true;
    this.ui.hud.inert = true;
    requestAnimationFrame(() => $("#resumeButton").focus());
  }

  resumeGame() {
    if (this.state !== "paused") return;
    this.state = this.pausedFrom;
    this.ui.pauseScreen.hidden = true;
    this.ui.mobileHit.hidden = false;
    this.ui.mobileTilt.hidden = false;
    this.ui.mobileHint.hidden = false;
    this.canvas.inert = false;
    this.ui.hud.inert = false;
    this.resumeAudio();
    this.canvas.focus({ preventScroll: true });
  }

  askConfirm({ title, message, label, onConfirm }) {
    this.pendingConfirm = {
      onConfirm,
      returnFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    };
    this.ui.confirmTitle.textContent = title;
    this.ui.confirmMessage.textContent = message;
    this.ui.confirmYes.textContent = label;
    this.confirmBackground = [this.ui.menu, this.ui.pauseScreen, this.ui.endScreen]
      .filter((element) => !element.hidden);
    this.confirmBackground.forEach((element) => { element.inert = true; });
    this.ui.confirmScreen.hidden = false;
    requestAnimationFrame(() => this.ui.confirmYes.focus());
  }

  closeConfirm(confirmed) {
    if (this.ui.confirmScreen.hidden) return;
    const pending = this.pendingConfirm;
    this.pendingConfirm = null;
    this.ui.confirmScreen.hidden = true;
    this.confirmBackground.forEach((element) => { element.inert = false; });
    this.confirmBackground = [];

    if (confirmed && pending) {
      pending.onConfirm();
    } else if (pending?.returnFocus && document.contains(pending.returnFocus)) {
      pending.returnFocus.focus();
    }
  }

  trapModalFocus(event) {
    const modal = !this.ui.confirmScreen.hidden
      ? this.ui.confirmScreen
      : !this.ui.pauseScreen.hidden
        ? this.ui.pauseScreen
        : !this.ui.endScreen.hidden
          ? this.ui.endScreen
          : null;
    if (!modal) return;

    const focusable = [...modal.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")]
      .filter((element) => !element.disabled && element.getClientRects().length > 0);
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    } else if (!modal.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  updateTrail() {
    const active = this.ball.visible && ["playing", "serve"].includes(this.state);
    if (active) {
      for (let i = this.trail.length - 1; i > 0; i -= 1) {
        this.trail[i].copy(this.trail[i - 1]);
      }
      this.trail[0].copy(this.ball.position);
    }
    this.trailMeshes.forEach((mesh, index) => {
      mesh.visible = active && this.state === "playing";
      if (mesh.visible) {
        mesh.position.copy(this.trail[index]);
        const scale = 1 - index / 16;
        mesh.scale.setScalar(scale);
      }
    });
  }

  resetTrail() {
    this.trail.forEach((position) => position.copy(this.ball.position));
    this.trailMeshes.forEach((mesh) => { mesh.visible = false; });
  }

  setTrailColor(color) {
    this.trailColor = color;
    this.trailMeshes.forEach((mesh) => mesh.material.color.setHex(color));
  }

  schedulePower(min = 8, max = 13) {
    this.nextPowerAt = this.elapsed + random(min, max);
  }

  spawnPowerOrb() {
    const orb = this.powerOrb;
    if (!orb || orb.active || this.state !== "playing") return;
    const key = POWER_KEYS[Math.floor(Math.random() * POWER_KEYS.length)];
    const type = POWER_TYPES[key];
    const owner = Math.random() < 0.5 ? "player" : "bot";
    const paddle = owner === "player" ? this.player.paddle : this.bot.paddle;
    orb.active = true;
    orb.owner = owner;
    orb.type = key;
    orb.age = 0;
    orb.life = 8.5;
    orb.group.position.set(paddle.position.x, paddle.position.y, paddle.position.z + 0.09);
    orb.group.scale.setScalar(0.001);
    orb.core.material.color.setHex(type.color);
    orb.shell.material.color.setHex(type.color);
    orb.glow.material.color.setHex(type.color);
    orb.core.material.opacity = 0.95;
    orb.shell.material.opacity = 0.5;
    orb.glow.material.opacity = 0.55;
    orb.group.visible = true;
    this.nextPowerAt = Infinity;
    this.updatePowerStatus();
    this.playSound("powerSpawn");
  }

  updatePowerOrb(dt, time) {
    const orb = this.powerOrb;
    if (!orb?.active) return;
    orb.age += dt;
    const owner = orb.owner === "player" ? this.player : this.bot;
    const paddle = owner.paddle;
    const bob = this.reducedMotion ? 0 : Math.sin(time * 3.4) * 0.025;
    orb.group.position.set(
      paddle.position.x,
      paddle.position.y + bob,
      paddle.position.z + 0.09,
    );
    orb.core.rotation.x += dt * 1.5;
    orb.core.rotation.y += dt * 1.1;
    orb.shell.rotation.x -= dt * 0.8;
    orb.shell.rotation.z += dt * 1.2;
    const appear = clamp(orb.age / 0.35, 0, 1);
    const fade = clamp((orb.life - orb.age) / 1.1, 0, 1);
    const pulse = 1 + Math.sin(time * 5) * 0.08;
    const baseScale = orb.owner === "bot" ? 0.9 : 0.62;
    orb.group.scale.setScalar(appear * pulse * baseScale);
    orb.core.material.opacity = 0.95 * fade;
    orb.shell.material.opacity = 0.5 * fade;
    orb.glow.material.opacity = (0.38 + Math.sin(time * 5) * 0.12) * fade;
    if (orb.age >= orb.life) {
      this.deactivatePowerOrb();
      if (this.state === "playing") this.schedulePower(6, 10);
    }
  }

  deactivatePowerOrb() {
    if (!this.powerOrb) return;
    this.powerOrb.active = false;
    this.powerOrb.group.visible = false;
    this.updatePowerStatus();
  }

  takePaddlePower(owner) {
    const orb = this.powerOrb;
    if (!orb?.active || orb.owner !== owner) return null;
    const type = POWER_TYPES[orb.type];
    this.spawnPowerBurst(orb.group.position, type.color);
    this.playSound("power");
    this.deactivatePowerOrb();
    this.schedulePower(10, 16);
    return type;
  }

  applyBallPowerVisual(type) {
    this.ballPowerVisual = type;
    this.ball.material.emissive.setHex(type.color);
    this.ball.material.emissiveIntensity = 0.9;
    this.ballAura.material.color.setHex(type.color);
    this.ballAura.material.opacity = 0.7;
    this.ballLight.color.setHex(type.color);
    this.ballLight.intensity = 2;
    this.trailBoost = 1.6;
    this.updateTrailOpacity();
    this.setTrailColor(type.trail);
    this.updatePowerStatus();
  }

  clearBallPowerVisual() {
    if (!this.ball) return;
    this.ballPowerVisual = null;
    this.ball.material.emissive.setHex(0x8b7e3d);
    this.ball.material.emissiveIntensity = 0.25;
    this.ball.scale.setScalar(1);
    this.ballAura.material.opacity = 0;
    this.ballLight.color.setHex(0xffedb0);
    this.ballLight.intensity = 1.3;
    this.trailBoost = 1;
    this.updateTrailOpacity();
    this.updatePowerStatus();
  }

  updateTrailOpacity() {
    const boost = this.trailBoost || 1;
    for (const mesh of this.trailMeshes) {
      mesh.material.opacity = mesh.userData.baseOpacity * boost;
    }
  }

  updatePowerStatus() {
    if (!this.ui.powerStatus) return;
    let type = null;
    let label = "";
    if (this.powerOrb?.active) {
      type = POWER_TYPES[this.powerOrb.type];
      label = this.powerOrb.owner === "bot" ? `${type.orbLabel} · rival` : type.orbLabel;
    } else if (this.ballPowerVisual) {
      type = this.ballPowerVisual;
      label = type.ballLabel;
    }
    if (!type || !label) {
      this.ui.powerStatus.hidden = true;
      return;
    }
    this.ui.powerStatus.hidden = false;
    this.ui.powerStatus.style.setProperty("--power-color", type.cssColor);
    this.ui.powerStatusText.textContent = label;
  }

  updateHeat() {
    const streak = Math.max(0, this.heatStreak || 0);
    let nextLevel = 0;
    for (const tier of HEAT_TIERS) {
      if (streak >= tier.threshold) nextLevel = tier.level;
    }
    if (nextLevel !== this.heatLevel) this.applyHeatLevel(nextLevel);
    this.updateHeatMeter();
  }

  applyHeatLevel(level, { silent = false } = {}) {
    const previous = this.heatLevel;
    this.heatLevel = level;
    this.updateHeatMeter();

    if (level < previous) {
      this.heatToastUntil = 0;
      this.pendingHeatTier = null;
      if (this.ui.heatToast) this.ui.heatToast.hidden = true;
      return;
    }

    if (!silent && level > previous) {
      const tier = HEAT_TIERS[Math.min(level, HEAT_TIERS.length) - 1];
      if (tier) {
        if (this.state === "point" || this.state === "gameover") {
          this.pendingHeatTier = tier;
        } else {
          this.showHeatToast(tier);
        }
      }
      this.playSound("heatUp");
      if (navigator.vibrate) navigator.vibrate([18, 30, 24]);
    }
  }

  resetHeat() {
    this.heatLevel = 0;
    this.heatStreak = 0;
    this.heatGlow = { ball: 0, net: 0, arena: 0, aura: 0 };
    this.heatToastUntil = 0;
    this.pendingHeatTier = null;
    if (this.ui.heatToast) this.ui.heatToast.hidden = true;
    this.updateHeatMeter();
  }

  // =====================================================================
  // MULTIJUGADOR (código de invitación)
  // =====================================================================

  createMultiplayer() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
    this.mpError = null;
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;
    this.mode = "multiplayer";
    this.side = "left";

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "create" }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "created") {
        this.showLobby(msg.code);
      } else if (msg.type === "state") {
        this.applyRemoteState(msg);
      } else if (msg.type === "opponent_joined") {
        this.remote.connected = true;
        // El servidor ya arrancó la partida al unirse el segundo jugador.
        // Entramos al juego inmediatamente; el primer estado del servidor nos sincronizará.
        this.enterMultiplayerGame();
      } else if (msg.type === "opponent_left") {
        this.remote.connected = false;
        this.mpError = "El oponente abandonó la sala.";
        this.updateLobbyStatus(this.mpError);
      } else if (msg.type === "error") {
        this.mpError = msg.message;
        this.updateLobbyStatus(this.mpError);
      }
    };

    ws.onerror = () => {
      this.mpError = "No se pudo conectar al servidor de partidas.";
      this.updateLobbyStatus(this.mpError);
    };

    ws.onclose = () => {
      if (this.mode === "multiplayer") {
        this.remote.connected = false;
        this.updateLobbyStatus("Desconectado del servidor.");
      }
    };
  }

  joinMultiplayer(code) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.close();
    this.mpError = null;
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;
    this.mode = "multiplayer";
    this.side = "right";

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "join", code }));
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "joined") {
        this.remote.connected = true;
        // El servidor ya arrancó la partida al unirse el segundo jugador.
        this.enterMultiplayerGame();
      } else if (msg.type === "state") {
        this.applyRemoteState(msg);
      } else if (msg.type === "opponent_joined") {
        this.remote.connected = true;
        this.updateLobbyStatus("Oponente conectado.");
      } else if (msg.type === "opponent_left") {
        this.remote.connected = false;
        this.mpError = "El oponente abandonó la sala.";
        this.updateLobbyStatus(this.mpError);
      } else if (msg.type === "error") {
        this.mpError = msg.message;
        this.updateLobbyStatus(this.mpError);
      }
    };

    ws.onerror = () => {
      this.mpError = "No se pudo conectar al servidor de partidas.";
      this.updateLobbyStatus(this.mpError);
    };

    ws.onclose = () => {
      if (this.mode === "multiplayer") {
        this.remote.connected = false;
        this.updateLobbyStatus("Desconectado del servidor.");
      }
    };
  }

  multiplayerReady() {
    this.pendingLocalReady = true;
    this.updateLobbyStatus("Listo. Esperando al oponente…");
  }

  sendInput(targetX, targetY, action) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.localInputSeq += 1;
    // El jugador de la derecha ve la mesa girada 180°: su x local es la opuesta en el mundo.
    const worldX = this.side === "right" ? -targetX : targetX;
    this.ws.send(
      JSON.stringify({
        type: "input",
        targetX: clamp(worldX, -1.48, 1.48),
        targetY: clamp(targetY, 0.26, 1.5),
        action,
        seq: this.localInputSeq,
      }),
    );
  }

  applyRemoteState(msg) {
    const r = this.remote;
    r.state = msg.state;
    r.scores = msg.scores || r.scores;
    r.rally = msg.rally ?? 0;
    r.seq = msg.seq ?? 0;

    // El jugador de la derecha mira la mesa desde el otro lado: reflejamos x y z.
    const m = this.side === "right" ? -1 : 1;

    if (msg.leftPaddle) {
      r.leftPaddle.x = m * msg.leftPaddle.x;
      r.leftPaddle.y = msg.leftPaddle.y;
    }
    if (msg.rightPaddle) {
      r.rightPaddle.x = m * msg.rightPaddle.x;
      r.rightPaddle.y = msg.rightPaddle.y;
    }
    if (msg.ball) {
      r.ball.x = m * msg.ball.x;
      r.ball.y = msg.ball.y;
      r.ball.z = m * msg.ball.z;
    }

    // Sincronizar puntuación y estado visibles
    const left = this.side === "left" ? r.scores.left : r.scores.right;
    const right = this.side === "left" ? r.scores.right : r.scores.left;
    this.scores = { player: left, bot: right };
    this.updateScoreboard();
    this.ui.rally.textContent = `Rally ${r.rally}`;

    if (r.state === "playing" || r.state === "serve") {
      this.hideLobby();
      this.ui.menu.hidden = true;
      this.ui.hud.hidden = false;
      this.canvas.inert = false;
      this.ui.hud.inert = false;
      this.ball.visible = true;
      this.state = r.state;
      this.ui.servePrompt.hidden = true;
      this.ui.pointToast.hidden = true;
    }
    if (r.state === "playing") {
      this.ball.visible = true;
    } else if (r.state === "serve") {
      this.state = "serve";
      this.ui.servePrompt.hidden = false;
      this.ui.servePromptText.textContent =
        this.side === (msg.serveSide || "left") ? "Haz clic o pulsa espacio para sacar" : "Esperando saque del rival…";
      this.ui.pointToast.hidden = true;
      this.ball.visible = true;
    } else if (r.state === "point") {
      this.state = "point";
      this.ui.servePrompt.hidden = true;
    }

    // Marcar listo del oponente cuando ambos estén listos (el servidor ya lo manejó)
    if (r.state !== "waiting") this.remote.ready = true;
  }

  updateMultiplayer(dt, time) {
    // Si no hay conexión todavía, no hacer nada.
    if (!this.remote.connected && this.remote.state !== "playing") return;

    // Enviar input local continuo (posición de pala). La acción puntual (serve/swing)
    // va por primaryAction, así que aquí va null para no duplicarla.
    this.sendInput(this.input.targetX, this.input.targetY, null);

    // Aplicar estado del servidor a los objetos de escena.
    const r = this.remote;
    const myPad = this.side === "left" ? r.leftPaddle : r.rightPaddle;
    const oppPad = this.side === "left" ? r.rightPaddle : r.leftPaddle;

    // Mi pala: interpolar suavemente hacia el target del servidor (evita tirones).
    this.player.x = damp(this.player.x, myPad.x, 20, dt);
    this.player.y = damp(this.player.y, myPad.y, 20, dt);
    this.input.targetX = myPad.x;
    this.input.targetY = myPad.y;

    // Pala remota (oponente): renderizar en la pala del bot, siempre al fondo.
    this.bot.x = damp(this.bot.x, oppPad.x, 20, dt);
    this.bot.y = damp(this.bot.y, oppPad.y, 20, dt);
    this.bot.paddle.position.set(this.bot.x, this.bot.y, TABLE.botZ);

    // Bola: autoridad del servidor.
    this.ball.position.set(r.ball.x, r.ball.y, r.ball.z);
    this.ball.visible = r.state === "serve" || r.state === "playing" || r.state === "point";

    // Actualizar nombre del oponente en el HUD
    if (this.ui.botName) this.ui.botName.textContent = this.opponentName;

    // Calor: usar el nivel del servidor si viene.
    if (r.state && r.scores) {
      this.ui.rally.textContent = `Rally ${r.rally}`;
    }

    // Si el partido terminó en el servidor, volver al menú.
    if (r.state === "gameover" || this.isMatchOverMp()) {
      this.finishMultiplayerMatch();
    }
  }

  isMatchOverMp() {
    const { player, bot } = this.scores;
    return (player >= WINNING_SCORE || bot >= WINNING_SCORE) && Math.abs(player - bot) >= 2;
  }

  finishMultiplayerMatch() {
    this.state = "gameover";
    this.ui.endScreen.hidden = false;
    this.ui.endTitle.textContent = this.scores.player > this.scores.bot ? "Has ganado" : "Has perdido";
    this.ui.endSummary.textContent = `Partido contra ${this.opponentName}`;
    this.ui.finalPlayerScore.textContent = this.scores.player;
    this.ui.finalBotScore.textContent = this.scores.bot;
    this.leaveMultiplayer();
  }

  leaveMultiplayer() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.remote.connected = false;
    this.mode = "bot";
  }

  // ---------------------------------------------------------------------
  // UI de lobby (se inyecta en el DOM)
  // ---------------------------------------------------------------------
  showLobby(code) {
    this.hideLobby();
    const panel = document.createElement("section");
    panel.id = "mpLobby";
    panel.className = "modal-screen";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "mpLobbyTitle");
    panel.innerHTML = `
      <div class="modal-card modal-card--compact" style="max-width:460px">
        <p class="eyebrow">Multijugador</p>
        <h2 id="mpLobbyTitle">Partida creada</h2>
        <p>Invita a tu amigo con este código:</p>
        <div style="display:flex;gap:8px;align-items:center;justify-content:center;margin:14px 0">
          <code id="mpCode" style="font-size:2rem;letter-spacing:4px;background:#12141a;padding:8px 14px;border-radius:8px;border:1px solid #333">${code}</code>
          <button id="mpCopyCode" class="text-button" type="button" style="padding:6px 12px">Copiar</button>
        </div>
        <p id="mpStatus" style="color:#d7f171">Esperando oponente… La partida empieza al unirse.</p>
        <div class="modal-actions" style="justify-content:center;gap:12px">
          <button id="mpCancel" class="secondary-button" type="button">Cancelar</button>
        </div>
      </div>
    `;
    document.getElementById("app").appendChild(panel);
    this.mpLobby = panel;

    document.getElementById("mpCopyCode").addEventListener("click", () => {
      navigator.clipboard.writeText(code).then(() => {
        const btn = document.getElementById("mpCopyCode");
        const old = btn.textContent;
        btn.textContent = "¡Copiado!";
        setTimeout(() => (btn.textContent = old), 1200);
      });
    });

    document.getElementById("mpCancel").addEventListener("click", () => {
      this.leaveMultiplayer();
      this.hideLobby();
    });

    this.updateLobbyStatus("Esperando oponente…");
  }

  hideLobby() {
    if (this.mpLobby) {
      this.mpLobby.remove();
      this.mpLobby = null;
    }
  }

  updateLobbyStatus(text) {
    this.mpError = text.includes("No se pudo") || text.includes("Desconectado") || text.includes("abandonó") ? text : null;
    const el = document.getElementById("mpStatus");
    if (el) el.textContent = text;
    const btn = document.getElementById("mpReady");
    if (btn) btn.disabled = !this.remote.connected;
  }

  enterMultiplayerGame() {
    this.hideLobby();
    this.ui.menu.hidden = true;
    this.ui.hud.hidden = false;
    this.canvas.inert = false;
    this.ui.hud.inert = false;
    this.ball.visible = true;
    this.state = "playing";
    this.ui.servePrompt.hidden = true;
    this.ui.pointToast.hidden = true;
    this.ui.playerName.textContent = this.config.nickname;
    this.ui.botName.textContent = this.opponentName;
    this.ui.rally.textContent = "Rally 0";
    this.updateScoreboard();
    this.resumeAudio();
  }

  joinLobbyUI() {
    // Panel rápido para unirse con código
    this.hideLobby();
    const panel = document.createElement("section");
    panel.id = "mpJoinLobby";
    panel.className = "modal-screen";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "mpJoinTitle");
    panel.innerHTML = `
      <div class="modal-card modal-card--compact" style="max-width:460px">
        <p class="eyebrow">Unirse a partida</p>
        <h2 id="mpJoinTitle">Código de invitación</h2>
        <div class="field-group" style="margin:16px 0">
          <label for="mpJoinCode">Código (6 caracteres)</label>
          <input id="mpJoinCode" type="text" maxlength="6" autocapitalize="off" spellcheck="false" style="width:100%;padding:10px;border-radius:8px;border:1px solid #333;background:#0b0d10;color:#fff" />
        </div>
        <p id="mpJoinError" class="field-error" style="margin:8px 0"></p>
        <div class="modal-actions" style="justify-content:center;gap:12px">
          <button id="mpJoinGo" class="primary-button" type="button">Unirse</button>
          <button id="mpJoinCancel" class="secondary-button" type="button">Cancelar</button>
        </div>
      </div>
    `;
    document.getElementById("app").appendChild(panel);
    this.mpLobby = panel;

    const input = document.getElementById("mpJoinCode");
    const btn = document.getElementById("mpJoinGo");
    input.addEventListener("input", () => {
      btn.disabled = input.value.trim().length !== 6;
    });
    btn.disabled = true;

    document.getElementById("mpJoinGo").addEventListener("click", () => {
      const code = input.value.trim().toUpperCase();
      if (code.length !== 6) return;
      document.getElementById("mpJoinError").textContent = "";
      this.joinMultiplayer(code);
    });

    document.getElementById("mpJoinCancel").addEventListener("click", () => {
      this.hideLobby();
    });
  }

  updateHeatMeter() {
    if (!this.ui.heatMeter) return;
    const streak = Math.max(0, this.heatStreak || 0);
    const progress = clamp(streak / 10, 0, 1);
    this.ui.heatFill.style.transform = `scaleX(${progress})`;
    this.ui.heatMeter.dataset.level = String(this.heatLevel || 0);
    this.ui.heatStage.textContent = HEAT_STAGE_NAMES[this.heatLevel] || HEAT_STAGE_NAMES[0];
    this.ui.heatMeter.setAttribute(
      "aria-label",
      `Racha de ${streak} pongs. ${HEAT_STAGE_NAMES[this.heatLevel] || HEAT_STAGE_NAMES[0]}`,
    );
  }

  showHeatToast(tier) {
    if (!this.ui.heatToast) return;
    this.ui.heatToastKicker.textContent = tier.kicker;
    this.ui.heatToastTitle.textContent = tier.label;
    this.ui.heatToast.hidden = true;
    void this.ui.heatToast.offsetWidth;
    this.ui.heatToast.hidden = false;
    this.heatToastUntil = performance.now() + 1800;
  }

  getHeatTrailColor(fallback) {
    return this.heatLevel >= 1 ? 0xff8a3d : fallback;
  }

  updateHeatVisuals(dt, time) {
    const targets = {
      ball: this.heatLevel >= 1 ? 1 : 0,
      net: this.heatLevel >= 2 ? 1 : 0,
      arena: this.heatLevel >= 3 ? 1 : 0,
      aura: this.heatLevel >= 4 ? 1 : 0,
    };
    this.heatGlow.ball = damp(this.heatGlow.ball, targets.ball, targets.ball > this.heatGlow.ball ? 3.2 : 8, dt);
    this.heatGlow.net = damp(this.heatGlow.net, targets.net, targets.net > this.heatGlow.net ? 2.6 : 7, dt);
    this.heatGlow.arena = damp(this.heatGlow.arena, targets.arena, targets.arena > this.heatGlow.arena ? 1.8 : 5.5, dt);
    this.heatGlow.aura = damp(this.heatGlow.aura, targets.aura, targets.aura > this.heatGlow.aura ? 2.2 : 7, dt);

    const ballGlow = this.heatGlow.ball;
    const netGlow = this.heatGlow.net;
    const arenaGlow = this.heatGlow.arena;
    const auraGlow = this.heatGlow.aura;
    const power = this.ballPowerVisual;
    const flicker = 0.82 + Math.sin(time * 13) * 0.1 + Math.sin(time * 31) * 0.06;

    if (this.ballFlameGroup) {
      this.ballFlameGroup.visible = ballGlow > 0.01;
      if (this.ballFlameGroup.visible) {
        this.ballFlameGroup.position.copy(this.ball.position);
        const flameColor = power?.color ?? 0xff6a10;
        // El fuego crece desde la base según el encendido (ballGlow) y se apaga desde arriba.
        const uniforms = this.ballFire.material.uniforms;
        uniforms.uTime.value = time;
        uniforms.uIgnite.value = ballGlow;
        uniforms.uIntensity.value = clamp(ballGlow, 0, 1) * (0.95 + flicker * 0.12);
        uniforms.uMid.value.setHex(flameColor);
        if (this.ballEmbers) {
          const embers = this.ballEmbers;
          embers.points.visible = true;
          for (let i = 0; i < embers.speeds.length; i += 1) {
            embers.positions[i * 3 + 1] += embers.speeds[i] * dt * 0.9 * FIRE_STYLE.sparkSpeed;
            embers.positions[i * 3] += Math.sin(time * 2.4 + embers.phases[i]) * dt * 0.16;
            if (embers.positions[i * 3 + 1] > 0.55) {
              embers.positions[i * 3 + 1] = -0.05;
              embers.positions[i * 3] = random(-0.12, 0.12);
              embers.positions[i * 3 + 2] = random(-0.09, 0.09);
            }
          }
          embers.geometry.attributes.position.needsUpdate = true;
          embers.material.opacity = ballGlow * 0.85;
        }
      } else if (this.ballEmbers) {
        this.ballEmbers.points.visible = false;
      }
    }

    if (!power) {
      if (ballGlow > 0.01) {
        this.ball.material.emissive.setHex(0xff6a2a);
        this.ball.material.emissiveIntensity = 0.35 + ballGlow * 0.45;
        this.ballLight.color.setHex(0xff8a3d);
        this.ballLight.intensity = 1.2 + ballGlow * (1 + Math.sin(time * 9) * 0.15);
        this.ballAura.material.color.setHex(0xff7a2f);
        this.ballAura.material.opacity = ballGlow * (0.35 + Math.sin(time * 11) * 0.1);
      } else {
        this.ball.material.emissive.setHex(0x8b7e3d);
        this.ball.material.emissiveIntensity = 0.25;
        this.ballLight.color.setHex(0xffedb0);
        this.ballLight.intensity = 1.3;
        this.ballAura.material.opacity = 0;
      }
      const targetTrail = ballGlow > 0.15 ? 0xff8a3d : 0xd7f171;
      if (this.trailColor !== targetTrail) this.setTrailColor(targetTrail);
    }

    // Prendido de la red: la bola marca el punto de cruce; al encenderse, el fuego
    // se propaga desde ese punto hacia los lados.
    const ballZ = this.ball.position.z;
    if (this.prevBallZ !== undefined && Math.sign(this.prevBallZ) !== Math.sign(ballZ)) {
      this.netCrossX = clamp(this.ball.position.x, -TABLE.width / 2, TABLE.width / 2);
    }
    this.prevBallZ = ballZ;
    const netLit = netGlow > 0.05;
    if (netLit && !this.netWasLit) {
      this.netIgniteX = this.netCrossX;
      this.netIgniteAt = time;
    }
    this.netWasLit = netLit;

    if (this.netFlameGroup) {
      this.netFlameGroup.visible = netGlow > 0.01;
      if (this.netFlameGroup.visible) {
        const uniforms = this.netFire.material.uniforms;
        uniforms.uTime.value = time;
        uniforms.uIgniteX.value = this.netIgniteX;
        uniforms.uSpreadDist.value = (time - this.netIgniteAt) * FIRE_STYLE.netSpreadSpeed;
        uniforms.uIntensity.value = netGlow * (0.92 + Math.sin(time * 9) * 0.08);
      }
    }

    if (this.netEmbers) {
      const embers = this.netEmbers;
      embers.points.visible = netGlow > 0.01;
      if (embers.points.visible) {
        for (let i = 0; i < embers.speeds.length; i += 1) {
          embers.positions[i * 3 + 1] += embers.speeds[i] * dt * (0.8 + netGlow * 0.5) * FIRE_STYLE.sparkSpeed;
          embers.positions[i * 3] += Math.sin(time * 1.8 + embers.phases[i]) * dt * 0.12;
          if (embers.positions[i * 3 + 1] > TABLE.netHeight + 1.15) {
            embers.positions[i * 3 + 1] = TABLE.netHeight + random(0, 0.04);
            embers.positions[i * 3] = random(-TABLE.width / 2, TABLE.width / 2);
            embers.positions[i * 3 + 2] = random(-0.06, 0.06);
          }
        }
        embers.geometry.attributes.position.needsUpdate = true;
        embers.material.opacity = netGlow * 0.8;
      }
    }

    if (this.netMaterial) {
      if (netGlow > 0.001) {
        this.netMaterial.color.copy(this.netBaseColor).lerp(this.netHotColor, netGlow * 0.9);
        this.netMaterial.opacity = 0.78 + netGlow * 0.18;
      } else {
        this.netMaterial.color.copy(this.netBaseColor);
        this.netMaterial.opacity = 0.78;
      }
    }
    if (this.netTapeMaterial) {
      this.netTapeMaterial.emissive.setHex(0xff5a1a);
      this.netTapeMaterial.emissiveIntensity = netGlow * 0.8;
    }
    if (this.netHeatLight) {
      this.netHeatLight.intensity = netGlow * (1.4 + Math.sin(time * 12) * 0.3);
    }

    if (arenaGlow > 0.001) {
      if (this.tableMaterial) {
        this.tableMaterial.emissive.setHex(0xff5a1f);
        this.tableMaterial.emissiveIntensity = arenaGlow * 0.07;
      }
      if (this.floorMaterial) {
        this.floorMaterial.emissive.setHex(0xff3a00);
        this.floorMaterial.emissiveIntensity = arenaGlow * 0.05;
      }
      if (this.underGlowMaterial) {
        this.underGlowMaterial.color.copy(this.underGlowBaseColor).lerp(this.hotUnderGlowColor, arenaGlow);
        this.underGlowMaterial.opacity = 0.32 + arenaGlow * 0.35;
      }
      if (this.gridMaterial) {
        this.gridMaterial.color.copy(this.gridBaseColor).lerp(this.hotGridColor, arenaGlow * 0.7);
      }
      if (this.dustMaterial) {
        this.dustMaterial.color.copy(this.dustBaseColor).lerp(this.hotDustColor, arenaGlow);
        this.dustMaterial.opacity = 0.36 + arenaGlow * 0.14;
      }
      if (this.scene.background) {
        this.scene.background.copy(this.baseBackground).lerp(this.hotBackground, arenaGlow * 0.85);
      }
      if (this.scene.fog) {
        this.scene.fog.color.copy(this.baseFog).lerp(this.hotFog, arenaGlow * 0.85);
      }
      if (this.renderer) this.renderer.toneMappingExposure = 1.02 + arenaGlow * 0.08;
      this.setSkyHeat(arenaGlow);
      if (this.hemisphereLight) this.hemisphereLight.intensity = 0.9 + arenaGlow * 0.12;
      if (this.spotLight) this.spotLight.intensity = 78 + arenaGlow * 10;
      if (this.heatAmbientLight) {
        this.heatAmbientLight.intensity = arenaGlow * (4.5 + Math.sin(time * 2.4) * 0.6);
      }
      if (this.heatRimLight) {
        this.heatRimLight.intensity = arenaGlow * (8 + Math.sin(time * 3.1) * 1);
      }
      if (this.arenaRing) this.arenaRing.material.opacity = 0.2 + arenaGlow * 0.25;
      if (this.outerRing) this.outerRing.material.opacity = 0.09 + arenaGlow * 0.2;
    } else {
      if (this.tableMaterial) this.tableMaterial.emissiveIntensity = 0;
      if (this.floorMaterial) this.floorMaterial.emissiveIntensity = 0;
      if (this.underGlowMaterial) {
        this.underGlowMaterial.color.copy(this.underGlowBaseColor);
        this.underGlowMaterial.opacity = 0.32;
      }
      if (this.gridMaterial) this.gridMaterial.color.copy(this.gridBaseColor);
      if (this.dustMaterial) {
        this.dustMaterial.color.copy(this.dustBaseColor);
        this.dustMaterial.opacity = 0.36;
      }
      if (this.scene.background) this.scene.background.copy(this.baseBackground);
      if (this.scene.fog) this.scene.fog.color.copy(this.baseFog);
      if (this.renderer) this.renderer.toneMappingExposure = 1.02;
      this.setSkyHeat(0);
      if (this.hemisphereLight) this.hemisphereLight.intensity = 0.9;
      if (this.spotLight) this.spotLight.intensity = 78;
      if (this.heatAmbientLight) this.heatAmbientLight.intensity = 0;
      if (this.heatRimLight) this.heatRimLight.intensity = 0;
      if (this.arenaRing) this.arenaRing.material.opacity = 0.2;
      if (this.outerRing) this.outerRing.material.opacity = 0.09;
    }

    this.updatePaddleAura(this.player.paddle, auraGlow, time, 0xff6a10);
    this.updatePaddleAura(this.bot.paddle, auraGlow, time + 1.7, 0xff5a08);

    if (this.playerGlow) {
      this.playerGlow.position.set(
        this.player.paddle.position.x,
        this.player.paddle.position.y + 0.02,
        this.player.paddle.position.z + 0.03,
      );
      this.playerGlow.material.color.setHex(auraGlow > 0.1 ? 0xffb347 : 0xd7f171);
      this.playerGlow.material.opacity = 0.12 + auraGlow * 0.16;
      this.playerGlow.scale.setScalar(0.9 + auraGlow * 0.22);
    }

    if (this.heatToastUntil && performance.now() > this.heatToastUntil) {
      this.ui.heatToast.hidden = true;
      this.heatToastUntil = 0;
    }
  }

  updatePaddleAura(paddle, glow, time, color) {
    const aura = paddle.userData.aura;
    if (!aura) return;
    aura.group.visible = glow > 0.01;
    if (!aura.group.visible) return;
    for (const material of aura.materials) {
      material.uniforms.uTime.value = time;
      material.uniforms.uOpacity.value = glow;
      if (!material.userData.keepColor) material.uniforms.uColor.value.setHex(color);
    }
  }

  spawnPowerBurst(position, color) {
    if (!this.powerBursts?.length) return;
    const burst = this.powerBursts.find((item) => item.age >= item.life) || this.powerBursts[0];
    burst.sprite.position.copy(position);
    burst.sprite.material.color.setHex(color);
    burst.sprite.material.opacity = 0.75;
    burst.sprite.scale.setScalar(0.6);
    burst.sprite.visible = true;
    burst.age = 0;
    burst.life = 0.55;
  }

  updatePowerBursts(dt) {
    for (const burst of this.powerBursts || []) {
      if (!burst.sprite.visible) continue;
      burst.age += dt;
      const progress = clamp(burst.age / burst.life, 0, 1);
      burst.sprite.scale.setScalar(0.6 + progress * 2.2);
      burst.sprite.material.opacity = (1 - progress) * 0.7;
      if (progress >= 1) burst.sprite.visible = false;
    }
  }

  updateBallPowerVisual(time) {
    const type = this.ballPowerVisual;
    if (!type) return;
    this.ballAura.material.opacity = 0.62 + Math.sin(time * 11) * 0.14;
    this.ballLight.intensity = 1.8 + Math.sin(time * 9) * 0.3;
    if (type.key === "shock") {
      this.ball.scale.setScalar(1 + Math.sin(time * 42) * 0.06);
    } else {
      this.ball.scale.setScalar(1 + Math.sin(time * 8) * 0.02);
    }
  }

  setPaddleAccent(entity, color) {
    if (entity.accentColor === color) return;
    entity.accentColor = color;
    const rim = entity.paddle.userData.rimMaterial;
    rim.color.setHex(color);
    rim.emissive.setHex(color);
  }

  showHitFeedback(text, tone = "") {
    this.ui.hitFeedback.className = "hit-feedback";
    if (tone) this.ui.hitFeedback.classList.add(`hit-feedback--${tone}`);
    this.ui.hitFeedback.textContent = text;
    this.ui.hitFeedback.classList.remove("is-visible");
    void this.ui.hitFeedback.offsetWidth;
    this.ui.hitFeedback.classList.add("is-visible");
  }

  renderRecords() {
    const matches = this.db.matches;
    const wins = matches.filter((match) => match.won).length;
    this.ui.totalWins.textContent = wins;
    this.ui.totalMatches.textContent = matches.length;
    this.ui.bestRally.textContent = this.db.bestRally || 0;
    this.ui.clearRecords.disabled = matches.length === 0;
    this.ui.history.replaceChildren();

    if (!matches.length) {
      const empty = document.createElement("li");
      empty.className = "empty-history";
      empty.textContent = "Todavía no hay partidas.";
      this.ui.history.append(empty);
      return;
    }

    matches.slice(0, 5).forEach((match) => {
      const item = document.createElement("li");
      item.className = "match-item";

      const result = document.createElement("span");
      result.className = `result-mark${match.won ? "" : " result-mark--loss"}`;
      result.textContent = match.won ? "V" : "D";

      const info = document.createElement("span");
      info.className = "match-info";
      const name = document.createElement("strong");
      name.textContent = String(match.name || "Jugador");
      const detail = document.createElement("small");
      const date = new Date(match.date);
      const validDate = Number.isNaN(date.getTime()) ? "" : dateFormatter.format(date);
      detail.textContent = `vs ${match.bot || "Fantasma"} · ${validDate}`;
      info.append(name, detail);

      const score = document.createElement("span");
      score.className = "match-score";
      score.textContent = `${Number(match.playerScore) || 0}–${Number(match.botScore) || 0}`;

      item.append(result, info, score);
      this.ui.history.append(item);
    });
  }

  saveDatabase() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.db));
    } catch {
      // The game remains fully playable when storage is blocked.
    }
  }

  initAudio() {
    if (this.audioContext) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    try {
      this.audioContext = new AudioContext();
      this.masterGain = this.audioContext.createGain();
      this.masterGain.gain.value = 0.42;
      this.masterGain.connect(this.audioContext.destination);
    } catch {
      this.audioContext = null;
    }
  }

  resumeAudio() {
    if (this.audioContext?.state === "suspended") this.audioContext.resume().catch(() => {});
  }

  tone(startFrequency, duration, type = "sine", volume = 0.08, endFrequency = startFrequency, delay = 0) {
    if (this.db.muted || !this.audioContext || !this.masterGain) return;
    const context = this.audioContext;
    const start = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(30, startFrequency), start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, endFrequency), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + Math.min(0.012, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(this.masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  playSound(name) {
    if (this.db.muted || !this.audioContext) return;
    switch (name) {
      case "select":
        this.tone(430, 0.07, "sine", 0.035, 570);
        break;
      case "powerSpawn":
        this.tone(640, 0.09, "sine", 0.022, 820);
        break;
      case "power":
        this.tone(520, 0.11, "sine", 0.05, 780);
        this.tone(780, 0.15, "sine", 0.04, 1040, 0.06);
        break;
      case "powerHit":
        this.tone(170, 0.08, "triangle", 0.035, 90);
        this.tone(900, 0.12, "sine", 0.04, 1320, 0.02);
        break;
      case "heatUp":
        this.tone(220, 0.16, "sawtooth", 0.035, 440);
        this.tone(440, 0.26, "sine", 0.05, 880, 0.08);
        this.tone(660, 0.3, "sine", 0.035, 990, 0.16);
        break;
      case "hardHit":
        this.tone(120, 0.1, "square", 0.035, 58);
        this.tone(760, 0.075, "sine", 0.05, 320);
        break;
      case "softHit":
        this.tone(320, 0.065, "sine", 0.05, 230);
        break;
      case "serve":
        this.tone(230, 0.11, "triangle", 0.11, 420);
        break;
      case "swing":
        this.tone(150, 0.07, "sine", 0.022, 90);
        break;
      case "playerHit":
        this.tone(190, 0.09, "triangle", 0.13, 95);
        this.tone(620, 0.055, "sine", 0.04, 360);
        break;
      case "botHit":
        this.tone(155, 0.1, "triangle", 0.11, 80);
        break;
      case "perfect":
        this.tone(740, 0.13, "sine", 0.055, 1040, 0.02);
        break;
      case "bounce":
        this.tone(440, 0.045, "sine", 0.04, 310);
        break;
      case "pointWin":
        this.tone(440, 0.18, "sine", 0.07, 620);
        this.tone(660, 0.22, "sine", 0.06, 880, 0.1);
        break;
      case "pointLose":
        this.tone(230, 0.22, "triangle", 0.06, 130);
        break;
      case "matchWin":
        [440, 554, 660, 880].forEach((note, index) => {
          this.tone(note, 0.34, "sine", 0.065, note * 1.02, index * 0.11);
        });
        break;
      case "matchLose":
        this.tone(300, 0.45, "triangle", 0.06, 140);
        this.tone(210, 0.45, "sine", 0.04, 105, 0.15);
        break;
      default:
        break;
    }
  }

  updateSoundButton() {
    const muted = this.db.muted;
    this.ui.soundButton.setAttribute("aria-label", muted ? "Activar sonido" : "Silenciar sonido");
    this.ui.soundButton.querySelector(".sound-on").hidden = muted;
    this.ui.soundButton.querySelector(".sound-off").hidden = !muted;
  }

  onResize() {
    this.updateViewport();
  }

  monitorPerformance() {
    const stats = this.performance;
    stats.frames += 1;
    const now = performance.now();
    const elapsed = now - stats.start;
    if (elapsed < 4000) return;
    const fps = (stats.frames * 1000) / elapsed;
    stats.frames = 0;
    stats.start = now;
    if (fps < 45 && this.pixelRatio > 1.01 && stats.checks < 2) {
      stats.checks += 1;
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(this.viewport.width, this.viewport.height);
    }
  }

  updateCamera(dt, time) {
    const framing = this.cameraFraming;
    const sway = this.reducedMotion ? 0 : Math.sin(time * 0.6) * 0.008;
    this.cameraKick = damp(this.cameraKick, 0, 10, dt);
    const tracking = this.ball.visible && ["playing", "serve", "point"].includes(this.state);
    const ballX = tracking ? this.ball.position.x : 0;
    const ballY = tracking ? this.ball.position.y : 0.5;
    const follow = 0.04 + framing.narrow * 0.2;
    const lookFollow = 0.1 + framing.narrow * 0.28;
    this.cameraX = damp(
      this.cameraX,
      clamp(this.player.x * 0.04 + ballX * follow, -1.8, 1.8),
      4.5,
      dt,
    );
    this.cameraLookX = damp(
      this.cameraLookX,
      clamp(this.player.x * 0.02 + ballX * lookFollow, -2.4, 2.4),
      5,
      dt,
    );
    const lookY = 0.5
      + this.cameraKick * 0.4
      + clamp((ballY - 0.5) * (0.08 + framing.narrow * 0.1), -0.25, 0.35);
    this.camera.position.set(this.cameraX, framing.y + sway + this.cameraKick, framing.z);
    this.cameraTarget.set(this.cameraLookX, lookY, framing.targetZ);
    this.camera.lookAt(this.cameraTarget);
  }

  animate() {
    this.timer.update();
    if (document.hidden) return;
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.elapsed += dt;
    const time = this.elapsed;

    if (["playing", "serve", "point"].includes(this.state)) {
      this.updatePlayer(dt);
    }

    if (this.mode === "multiplayer") {
      this.updateMultiplayer(dt, time);
    } else {
      if (["playing", "serve", "point", "menu"].includes(this.state)) {
        this.updateBot(dt, time);
      }

      if (this.state === "playing") {
        this.updateBall(dt);
        if (this.elapsed >= this.nextPowerAt && this.currentRally >= 2 && !this.powerOrb.active) {
          this.spawnPowerOrb();
        }
        this.updatePowerOrb(dt, time);
        this.updateBallPowerVisual(time);
      } else if (this.state === "point" && performance.now() >= this.pointResetAt) {
        if (this.isMatchOver()) this.finishMatch();
        else this.prepareServe();
      } else if (this.state === "menu") {
        this.bot.paddle.visible = true;
      }
    }

    this.updatePowerBursts(dt);
    this.updateTrail();
    this.updateHeatVisuals(dt, time);
    this.updateCamera(dt, time);
    if (!this.reducedMotion) {
      this.dust.rotation.y += dt * 0.004;
      this.arenaRing.rotation.z += dt * 0.018;
      this.outerRing.rotation.z -= dt * 0.011;
    }
    this.renderer.render(this.scene, this.camera);
    this.monitorPerformance();
  }
}

const game = new NeonPingPong();
if (new URLSearchParams(window.location.search).has("debug")) {
  window.__neon = game;
}