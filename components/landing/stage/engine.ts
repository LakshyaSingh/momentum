import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { APP_SCREENS, FUNNEL, stageBus } from "./bus";
import { COUNT, app, appTurn, funnelX, hash, pose, setAppShape } from "./layouts";
import type { Pose, SceneName, SceneState } from "./layouts";

/** Fractions of the stage (the width, and 100svh) the scene's subject should fill. */
type Rect = [left: number, top: number, right: number, bottom: number];

export type Shot = {
  /** Camera direction in degrees: around the subject, then above it. */
  az: number;
  el: number;
  /** World size to fit inside the rect, and the point to centre on. */
  w: number;
  h: number;
  at: [number, number, number];
  rect: Rect;
};

export type SceneDef = { wide: Shot; tall: Shot; drift?: (shot: Shot, local: number) => void };

/**
 * One camera set-up per scene, for wide and for portrait screens. The engine
 * works out the distance from the size and the rect, so a scene keeps its
 * composition at any window size.
 */
const SCENES: Record<SceneName, SceneDef> = {
  skyline: {
    wide: { az: -38, el: 24, w: 31, h: 13, at: [6, 1.5, 0], rect: [0, 0.42, 1, 1] },
    tall: { az: -52, el: 30, w: 15, h: 14, at: [17, 1.5, 0], rect: [0, 0.52, 1, 0.98] },
  },
  page: {
    wide: { az: -24, el: 7, w: 28, h: 23, at: [0, 0, 0], rect: [0.52, 0.12, 0.97, 0.92] },
    tall: { az: -16, el: 6, w: 29, h: 23, at: [0, 0, 0], rect: [0.06, 0.27, 0.94, 0.53] },
    drift: (shot, l) => { shot.az += l * 14; },
  },
  goal: {
    wide: { az: 20, el: -7, w: 24, h: 24, at: [0, 0, 0], rect: [0.52, 0.14, 0.96, 0.9] },
    tall: { az: 12, el: -6, w: 24, h: 24, at: [0, 0, 0], rect: [0.1, 0.1, 0.9, 0.42] },
  },
  ring: {
    wide: { az: 20, el: -7, w: 24, h: 24, at: [0, 0, 0], rect: [0.05, 0.13, 0.5, 0.93] },
    tall: { az: 12, el: -6, w: 24, h: 24, at: [0, 0, 0], rect: [0.08, 0.1, 0.92, 0.52] },
    drift: (shot, l) => { shot.az -= l * 26; },
  },
  board: {
    wide: { az: -22, el: 8, w: 28, h: 15, at: [0, 0, 0], rect: [0.1, 0.32, 0.9, 0.88] },
    tall: { az: -10, el: 6, w: 27, h: 15, at: [0, 0, 0], rect: [0.03, 0.42, 0.97, 0.8] },
    drift: (shot, l) => { shot.az += l * 38; },
  },
  funnel: {
    wide: { az: -20, el: 11, w: 34, h: 21, at: [0, 7.6, 0], rect: [0.42, 0.1, 0.98, 0.87] },
    tall: { az: -12, el: 12, w: 32, h: 20, at: [0, 8.4, 0], rect: [0.04, 0.38, 0.96, 0.86] },
    drift: (shot, l) => { shot.az += l * 22; },
  },
  app: {
    wide: { az: 0, el: 0, w: 24, h: 15, at: [0, 0, 0], rect: [0.14, 0.255, 0.86, 0.965] },
    tall: { az: 0, el: 0, w: 13, h: 28, at: [0, 0, 0], rect: [0.14, 0.27, 0.86, 0.97] },
    drift: (shot, l) => {
      // Arrive at an angle, then square up so the screenshot can be read.
      const settle = Math.min(1, Math.max(0, l / 0.12));
      shot.az += (1 - settle) * -26;
      shot.el += (1 - settle) * 12;
    },
  },
  field: {
    wide: { az: 14, el: 17, w: 30, h: 9, at: [0, 0, 2], rect: [0, 0.62, 1, 1.12] },
    tall: { az: 14, el: 22, w: 15, h: 12, at: [0, 0, 2], rect: [0, 0.62, 1, 1.1] },
  },
  year: {
    wide: { az: 26, el: 30, w: 26, h: 10, at: [17, 0, 0], rect: [0, 0.5, 1, 1] },
    tall: { az: 40, el: 34, w: 13, h: 12, at: [22, 0, 0], rect: [0, 0.56, 1, 1] },
  },
};

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const damp = (from: number, to: number, rate: number, dt: number) =>
  lerp(from, to, 1 - Math.exp(-rate * dt));

const newPose = (): Pose => ({
  x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, lit: 0, hue: -1, screen: 0,
});

export type StageOptions = {
  canvas: HTMLCanvasElement;
  sections: { el: HTMLElement; scene: SceneName }[];
  /**
   * Plays the sections as steps instead of by scroll position: returns the one
   * to show and how far through it is. The blocks fly over in FLIGHT seconds.
   */
  cue?: () => { index: number; local: number };
  /** Framing that differs from the landing page's. */
  shots?: () => Partial<Record<SceneName, SceneDef>>;
  labels: HTMLElement[];
  reducedMotion: boolean;
  onReady: () => void;
};

/** Seconds the blocks take between two steps of a cued stage. */
const FLIGHT = 1.5;

export function createStage({ canvas, sections, labels, reducedMotion, onReady, cue, shots }: StageOptions) {
  const renderer = new THREE.WebGLRenderer({
    canvas, alpha: true, antialias: true, powerPreference: "high-performance",
  });
  renderer.setClearAlpha(0);

  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0x000000, 40, 90);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 400);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  room.dispose();
  pmrem.dispose();

  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  const rim = new THREE.DirectionalLight(0xffffff, 1.4);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.shadow.radius = 5;
  renderer.shadowMap.enabled = true;
  scene.add(key, key.target, rim, rim.target);

  /* ---------- Blocks ---------- */

  const geometry = new RoundedBoxGeometry(1, 1, 1, 3, 0.09);
  const cells = new Float32Array(COUNT * 2);
  // lit, screen amount, which screen (as a number of half turns)
  const fx = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
  fx.setUsage(THREE.DynamicDrawUsage);
  const cellAttribute = new THREE.InstancedBufferAttribute(cells, 2);
  geometry.setAttribute("aCell", cellAttribute);
  // Position up the block, for light that gathers towards the top.
  const fade = new THREE.InstancedBufferAttribute(new Float32Array(COUNT), 1);
  fade.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aFade", fade);
  geometry.setAttribute("aFx", fx);

  const blank = new THREE.DataTexture(new Uint8Array([20, 20, 24, 255]), 1, 1);
  blank.needsUpdate = true;
  const uniforms = {
    uScreens: { value: [blank, blank, blank, blank] as THREE.Texture[] },
    uGlow: { value: 1 },
    uFade: { value: 1 },
    uGrid: { value: new THREE.Vector2(24, 15) },
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.46, metalness: 0.08 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec2 aCell; attribute vec3 aFx; attribute float aFade;
        uniform vec2 uGrid; uniform float uFade; varying float vShade;
        varying vec2 vScreenUv; varying vec3 vFx; varying float vFace;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFx = aFx;
        vFace = normal.z;
        float up = position.y + 0.5;
        vShade = mix(1.0, 0.03 + 0.97 * up * up, aFade * uFade);
        // The back face is seen after a half turn about Y, so its u is mirrored.
        float side = normal.z < 0.0 ? -1.0 : 1.0;
        vScreenUv = (aCell + vec2(position.x * side, position.y) + 0.5) / uGrid;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D uScreens[4]; uniform float uGlow; varying float vShade;
        varying vec2 vScreenUv; varying vec3 vFx; varying float vFace;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vColor.rgb * vFx.x * vFx.x * uGlow;
        diffuseColor.rgb *= vShade;
        totalEmissiveRadiance *= vShade;`,
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        gl_FragColor.rgb *= mix(1.0, vShade, 0.6);
        // Screenshot pixels go in last, untouched by lighting, so they match the app.
        vec3 s0 = texture2D(uScreens[0], vScreenUv).rgb;
        vec3 s1 = texture2D(uScreens[1], vScreenUv).rgb;
        vec3 s2 = texture2D(uScreens[2], vScreenUv).rgb;
        vec3 s3 = texture2D(uScreens[3], vScreenUv).rgb;
        float pick = floor(vFx.z + 0.5);
        vec3 shot = pick < 0.5 ? s0 : pick < 1.5 ? s1 : pick < 2.5 ? s2 : s3;
        float turning = abs(sin(vFx.z * 3.14159265));
        shot *= 1.0 - turning * 0.45;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, shot, vFx.y * smoothstep(0.55, 0.8, abs(vFace)));`,
      );
  };

  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  /**
   * Once the blocks have settled into the app, one flat pane with the same
   * screenshot covers them, so the seams close and the text is readable.
   */
  const paneUniforms = {
    uScreens: uniforms.uScreens,
    uPick: { value: 0 },
    uAlpha: { value: 0 },
    uEdge: { value: new THREE.Color() },
    uGrid: uniforms.uGrid,
  };
  const paneMaterial = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: paneUniforms,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform sampler2D uScreens[4]; uniform float uPick; uniform float uAlpha; uniform vec3 uEdge; uniform vec2 uGrid;
      varying vec2 vUv;
      void main() {
        vec3 shot = uPick < 0.5 ? texture2D(uScreens[0], vUv).rgb
          : uPick < 1.5 ? texture2D(uScreens[1], vUv).rgb
          : uPick < 2.5 ? texture2D(uScreens[2], vUv).rgb
          : texture2D(uScreens[3], vUv).rgb;
        // Phones get rounder corners than the desktop window.
        float round = uGrid.x < uGrid.y ? 1.5 : 0.42;
        vec2 q = abs((vUv - 0.5) * uGrid) - uGrid * 0.5 + round;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round;
        float px = fwidth(d);
        float edge = smoothstep(-2.0 * px, -px, d);
        gl_FragColor = vec4(mix(shot, uEdge, edge), uAlpha * (1.0 - smoothstep(-px, 0.0, d)));
      }`,
  });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), paneMaterial);
  pane.position.z = 0.17;
  pane.visible = false;
  scene.add(pane);

  /* ---------- Theme ---------- */

  const empty = new THREE.Color();
  const full = new THREE.Color();
  const hues = FUNNEL.map(() => new THREE.Color());
  const loader = new THREE.TextureLoader();
  let screensTheme = "";
  let disposed = false;

  function loadScreens() {
    const mode = document.documentElement.classList.contains("dark") ? "dark" : "light";
    const theme = portrait() ? `phone-${mode}` : mode;
    if (screensTheme === theme) return;
    screensTheme = theme;
    APP_SCREENS.forEach((name, i) => {
      loader.load(`/landing/app/${theme}-${name}.webp`, (texture) => {
        if (disposed || screensTheme !== theme) return texture.dispose();
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        const old = uniforms.uScreens.value[i];
        uniforms.uScreens.value[i] = texture;
        if (old && old !== blank) old.dispose();
        dirty = true;
      });
    });
  }

  function readTheme() {
    const dark = document.documentElement.classList.contains("dark");
    const css = getComputedStyle(document.documentElement);
    const hsl = (name: string, out: THREE.Color) => {
      const [h = 0, s = 0, l = 0] = css.getPropertyValue(name).trim().split(/\s+/).map(parseFloat);
      out.setHSL(h / 360, s / 100, l / 100, THREE.SRGBColorSpace);
    };
    empty.set(dark ? "#1d1e23" : "#d5d7de");
    full.set(dark ? "#f3f4f7" : "#0b0c0f");
    FUNNEL.forEach((f, i) => hsl(`--status-${f.token}`, hues[i]!));
    hsl("--background", fog.color);
    uniforms.uGlow.value = dark ? 0.3 : 0.02;
    paneUniforms.uEdge.value.set(dark ? "#3b3c44" : "#d3d5dc");
    uniforms.uFade.value = dark ? 1 : 0;
    scene.environmentIntensity = dark ? 0.4 : 0.62;
    key.intensity = dark ? 1.7 : 1.45;
    rim.intensity = dark ? 0.9 : 0.4;
    if (screensTheme) loadScreens();
    dirty = true;
  }

  /* ---------- Timeline ---------- */

  /** Scroll range over which each section's scene takes over, plus its pin. */
  let marks: { from: number; to: number; pin: number; clear: number; floor: number }[] = [];
  /**
   * Phone browsers change the window's height as their bars slide away. The
   * page's text is laid out in `svh`, which ignores that, so scenes are framed
   * in the same unit: S. The canvas is `lvh` tall, H, and never resizes while
   * scrolling. Sizing either from innerHeight slides the blocks over the text.
   */
  let W = 0;
  let H = 0;
  let S = 0;
  const ruler = document.createElement("div");
  ruler.style.cssText = "position:fixed;top:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
  document.body.append(ruler);
  const wide = window.matchMedia(
    "(min-width: 1024px) and (min-aspect-ratio: 9/10), (min-width: 560px) and (max-height: 600px) and (orientation: landscape)",
  );
  let dirty = true;

  function measure() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    S = ruler.offsetHeight || window.innerHeight;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const ratio = Math.min(window.devicePixelRatio, coarse ? 1.75 : 2);
    // Setting the size blanks the canvas, so only do it when it changed.
    if (w !== W || h !== H || ratio !== renderer.getPixelRatio()) {
      W = w;
      H = h;
      renderer.setPixelRatio(ratio);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
    }
    // A desktop window is 24 by 15 blocks, a phone 13 by 28.
    setAppShape(portrait());
    uniforms.uGrid.value.set(app.w, app.h);
    pane.scale.set(app.w, app.h, 1);
    for (let i = 0; i < COUNT; i++) {
      cellAttribute.setXY(i, i % app.w, app.h - 1 - Math.floor(i / app.w));
    }
    cellAttribute.needsUpdate = true;
    if (screensTheme) loadScreens();
    // With the bars hidden the page ends sooner; the last scene must still land.
    const end = document.documentElement.scrollHeight - H;
    marks = sections.map(({ el }) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Text above the subject has a fixed size, so in a low window it reaches
      // further down than the shot expects. `data-stage-clear` marks its end;
      // "tall" means the text sits beside the subject on wide screens.
      const text = el.querySelector<HTMLElement>("[data-stage-clear]");
      const pinned = text?.closest<HTMLElement>("[data-stage-pin]") ?? el;
      const above = text && !(text.dataset.stageClear === "tall" && !portrait());
      const clear = above ? (text.getBoundingClientRect().bottom - pinned.getBoundingClientRect().top) / S : 0;
      // `data-stage-floor` marks what sits below the subject on tall screens.
      const base = portrait() ? el.querySelector<HTMLElement>("[data-stage-floor]") : null;
      const pin = base?.closest<HTMLElement>("[data-stage-pin]") ?? el;
      const floor = base ? (base.getBoundingClientRect().top - pin.getBoundingClientRect().top - 12) / S : Infinity;
      // The blocks leave as the section before lets go of the screen, and land
      // as this one's text fades in, so no stop on the way looks unfinished.
      return { from: top - S, to: cue ? top : Math.min(top - S * 0.12, end - 2), pin: Math.max(1, el.offsetHeight - S), clear, floor };
    });
    // Words that sit inside a subject follow its centre.
    if (!cue) {
      sections.forEach(({ el }, k) => {
        fillShot(k, shotA);
        el.style.setProperty("--stage-y", `${(((shotA.rect[1] + shotA.rect[3]) / 2) * S).toFixed(1)}px`);
      });
    }
    dirty = true;
  }

  /** A sliding browser bar also fires "resize"; nothing here depends on it. */
  function onResize() {
    if (canvas.clientWidth === W && canvas.clientHeight === H && ruler.offsetHeight === S) return;
    measure();
  }

  /** Matches the `wide:` variant in tailwind.config.ts, where text sits beside the scene. */
  const portrait = () => !wide.matches;

  /* ---------- Pointer ---------- */

  const pointer = { x: -9999, y: -9999, on: 0, seen: false };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.seen = true;
    dirty = true;
  };
  const onLeave = () => { pointer.seen = false; };

  /* ---------- Frame ---------- */

  const a = newPose();
  const b = newPose();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const projected = new THREE.Vector3();
  const boardFlip = new Float32Array(COUNT);
  const lift = new Float32Array(COUNT);
  const shotA: Shot = { ...SCENES.skyline.wide };
  const shotB: Shot = { ...SCENES.skyline.wide };

  // A wheel moves in jumps that need smoothing. A finger is smooth already, and
  // blocks trailing a flick would still be in the air when the text arrives.
  const chase = window.matchMedia("(pointer: coarse)").matches ? 20 : 9;
  let scroll = window.scrollY;
  let time = 0;
  let last = performance.now();
  let frame = 0;
  let ring = 0;
  let goalParts = stageBus.goal;
  // Cued stages only: the step on stage, the one before it, and the flight.
  let step = cue?.().index ?? 0;
  let stepBefore = step;
  let flight = 1;
  let stepLocal = 0;
  let leftLocal = 0;
  let chat = 0;
  let today = 0;
  let ripple = 1;
  let pulseSeen = stageBus.pulse;
  let first = true;
  let paneRest = 0;

  const localAt = (k: number) => {
    if (cue) return k === step ? stepLocal : leftLocal;
    const m = marks[k]!;
    const top = m.from + S;
    return clamp01((scroll - top) / m.pin);
  };

  function fillShot(k: number, out: Shot) {
    const def = shots?.()[sections[k]!.scene] ?? SCENES[sections[k]!.scene];
    Object.assign(out, portrait() ? def.tall : def.wide);
    // On a phone held sideways the headline needs the left side to itself.
    if (S <= 600 && !portrait() && sections[k]!.scene === "skyline") out.rect = [0.3, 0.34, 1.15, 1];
    const [left, top, right, low] = out.rect;
    const { clear, floor } = marks[k]!;
    // Sideways, the header takes a fifth of the screen.
    const lid = S <= 600 && !portrait() ? 76 / S : 0;
    const bottom = Math.min(low, Math.max(floor, top + 0.2));
    out.rect = [left, Math.max(top, lid, Math.min(clear, bottom - 0.2)), right, bottom];
    def.drift?.(out, localAt(k));
  }

  /** Visible world height that makes the subject fit its rect. */
  function viewHeight(shot: Shot) {
    const [l, t, r, btm] = shot.rect;
    return Math.max(shot.w / ((r - l) * camera.aspect), (shot.h * H) / ((btm - t) * S));
  }

  function placeCamera(t: number) {
    const vh = Math.exp(lerp(Math.log(viewHeight(shotA)), Math.log(viewHeight(shotB)), t));
    const az = THREE.MathUtils.degToRad(lerp(shotA.az, shotB.az, t));
    const el = THREE.MathUtils.degToRad(lerp(shotA.el, shotB.el, t));
    const dist = vh / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const x = lerp(shotA.at[0], shotB.at[0], t);
    const y = lerp(shotA.at[1], shotB.at[1], t);
    const z = lerp(shotA.at[2], shotB.at[2], t);
    camera.position.set(
      x + Math.sin(az) * Math.cos(el) * dist,
      y + Math.sin(el) * dist,
      z + Math.cos(az) * Math.cos(el) * dist,
    );
    camera.lookAt(x, y, z);
    const cx = lerp((shotA.rect[0] + shotA.rect[2]) / 2, (shotB.rect[0] + shotB.rect[2]) / 2, t);
    const cy = lerp((shotA.rect[1] + shotA.rect[3]) / 2, (shotB.rect[1] + shotB.rect[3]) / 2, t);
    camera.setViewOffset(W, H, (0.5 - cx) * W, 0.5 * H - cy * S, W, H);
    camera.updateMatrixWorld();
    fog.near = dist * 1.02;
    fog.far = dist * 1.9;
    key.position.set(x - dist * 0.5, y + dist * 0.8, z + dist * 0.5);
    key.target.position.set(x, y, z);
    const span = vh * Math.max(1, camera.aspect) * 0.75;
    const box = key.shadow.camera;
    box.left = box.bottom = -span;
    box.right = box.top = span;
    box.near = 0.1;
    box.far = dist * 3;
    box.updateProjectionMatrix();
    rim.position.set(x + dist * 0.7, y + dist * 0.35, z - dist * 0.6);
    rim.target.position.set(x, y, z);
  }

  function render(now: number) {
    frame = requestAnimationFrame(render);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;

    const goal = window.scrollY;
    const before = scroll;
    scroll = reducedMotion || Math.abs(goal - scroll) > S * 2.5 ? goal : damp(scroll, goal, chase, dt);
    if (Math.abs(goal - scroll) < 0.2) scroll = goal;

    // Which two scenes are on stage, and how far between them we are.
    let k = 0;
    let t: number;
    let from: number;
    let cueMoving = false;
    if (cue) {
      const want = cue();
      // A step change waits for the blocks in the air to land, sped up.
      if (want.index !== step && flight >= 1) {
        stepBefore = step;
        step = want.index;
        flight = 0;
        leftLocal = stepLocal;
        stepLocal = 0;
      }
      const hurry = want.index !== step ? 2.5 : 1;
      const local = want.index === step ? want.local : stepLocal;
      cueMoving = flight < 1 || Math.abs(local - stepLocal) > 0.001;
      flight = Math.min(1, flight + (dt / (reducedMotion ? 0.5 : FLIGHT)) * hurry);
      stepLocal = reducedMotion ? local : damp(stepLocal, local, 1.7, dt);
      k = step;
      from = stepBefore;
      t = flight;
    } else {
      while (k < marks.length - 1 && scroll >= marks[k + 1]!.from) k++;
      const mark = marks[k]!;
      t = k === 0 ? 1 : clamp01((scroll - mark.from) / (mark.to - mark.from));
      from = k === 0 ? 0 : k - 1;
    }
    if (reducedMotion) {
      // No flight: fade out, swap, fade in.
      canvas.style.opacity = String(t < 1 ? Math.abs(t - 0.5) * 2 : 1);
      t = t < 0.5 ? 0 : 1;
    }

    const names = [sections[from]!.scene, sections[k]!.scene];
    const alive = names.some((n) => n === "skyline" || n === "field" || n === "year");
    const settling =
      Math.abs(ring - stageBus.ring) > 0.002 || Math.abs(chat - stageBus.chat) > 0.002 ||
      Math.abs(goalParts - stageBus.goal) > 0.002 || cueMoving || ripple < 1;
    if (stageBus.pulse !== pulseSeen) { pulseSeen = stageBus.pulse; ripple = reducedMotion ? 1 : 0; }
    if (scroll !== before || settling || (alive && !reducedMotion)) dirty = true;
    if (!dirty) return;
    dirty = false;

    time = reducedMotion ? 10 : time + dt;
    ring = reducedMotion ? stageBus.ring : damp(ring, stageBus.ring, 7, dt);
    goalParts = reducedMotion ? stageBus.goal : damp(goalParts, stageBus.goal, 6, dt);
    chat = reducedMotion ? stageBus.chat : damp(chat, stageBus.chat, 5, dt);
    today = reducedMotion ? Number(stageBus.today) : damp(today, stageBus.today ? 1 : 0, 9, dt);
    ripple = Math.min(1, ripple + dt / 1.1);
    pointer.on = damp(pointer.on, pointer.seen ? 1 : 0, 8, dt);

    // Load the screenshots a couple of scenes before they are needed.
    const appAt = sections.findIndex((s) => s.scene === "app");
    if (!screensTheme && appAt >= 0 && k >= appAt - 3) loadScreens();

    fillShot(from, shotA);
    fillShot(k, shotB);
    placeCamera(ease(t));

    const shared = { time, ring, ripple, chat, today, goal: goalParts };
    const stateA: SceneState = { ...shared, local: localAt(from) };
    const stateB: SceneState = { ...shared, local: localAt(k) };
    const flat = names[1] === "skyline" || names[1] === "field" || names[1] === "year";
    const reach = Math.min(W, H) * 0.2;

    // Fully formed and between flips: hand over to the flat pane.
    let rest = 0;
    if (names[1] === "app" && t >= 1) {
      const l = stateB.local;
      const early = appTurn(0, l);
      const late = appTurn(app.w * app.h - 1, l);
      const still = 1 - Math.min(1, Math.abs(early - Math.round(late)) * 40 + Math.abs(late - Math.round(late)) * 40);
      rest = clamp01((l - 0.02) / 0.05) * Math.max(0, still);
      paneUniforms.uPick.value = Math.round(late);
    }
    paneRest = reducedMotion ? rest : damp(paneRest, rest, rest > paneRest ? 9 : 40, dt);
    if (Math.abs(paneRest - rest) > 0.004) dirty = true;
    pane.visible = paneRest > 0.004;
    // Covered blocks are skipped, so the pane keeps its rounded corners.
    mesh.visible = paneRest < 0.99;
    paneUniforms.uAlpha.value = paneRest;

    for (let i = 0; i < COUNT; i++) {
      // Blocks leave one after another rather than as a sheet.
      const delay = 0.35 * (i / COUNT) + 0.2 * hash(i, 5);
      const u = t >= 1 ? 1 : t <= 0 ? 0 : ease(clamp01(t * 1.55 - delay));

      pose(names[1]!, i, stateB, b);
      if (u < 1) pose(names[0]!, i, stateA, a);
      const p = u >= 1 ? b : a;

      // The streak board flips each block on its own clock, like a flip-dot sign.
      if (names[0] === "board" || names[1] === "board") {
        const side = names[1] === "board" ? b : a;
        const target = side.lit;
        boardFlip[i] = reducedMotion || first ? target : damp(boardFlip[i]!, target, 13, dt);
        if (Math.abs(boardFlip[i]! - target) > 0.004) dirty = true;
        side.rx = boardFlip[i]! * Math.PI;
        side.z = boardFlip[i]! * 0.55 + Math.sin(boardFlip[i]! * Math.PI) * 0.9;
        side.lit = boardFlip[i]!;
      }

      qb.setFromEuler(euler.set(b.rx, b.ry, b.rz));
      let lit = b.lit;
      let screen = b.screen;
      position.set(b.x, b.y, b.z);
      scale.set(b.sx, b.sy, b.sz);
      if (u < 1) {
        qa.setFromEuler(euler.set(a.rx, a.ry, a.rz));
        qa.slerp(qb, u);
        const arc = Math.sin(u * Math.PI);
        position.set(
          lerp(a.x, b.x, u) + arc * (hash(i, 11) - 0.5) * 9,
          lerp(a.y, b.y, u) + arc * (1.5 + hash(i, 12) * 5),
          lerp(a.z, b.z, u) + arc * (hash(i, 13) - 0.35) * 11,
        );
        euler.set(arc * (hash(i, 14) - 0.5) * 4, arc * (hash(i, 15) - 0.5) * 4, 0);
        qb.setFromEuler(euler);
        qa.multiply(qb);
        const shrink = 1 - arc * 0.25;
        scale.set(lerp(a.sx, b.sx, u), lerp(a.sy, b.sy, u), lerp(a.sz, b.sz, u)).multiplyScalar(shrink);
        lit = lerp(a.lit, b.lit, u);
        screen = lerp(a.screen, b.screen, u * u);
      } else {
        qa.copy(qb);
      }

      // Blocks rise towards the cursor.
      if (pointer.on > 0.01) {
        projected.copy(position).project(camera);
        const dx = (projected.x * 0.5 + 0.5) * W - pointer.x;
        const dy = (-projected.y * 0.5 + 0.5) * H - pointer.y;
        const near = clamp01(1 - Math.hypot(dx, dy) / reach);
        const want = near * near * pointer.on * (1 - screen);
        lift[i] = damp(lift[i]!, want, 10, dt);
        if (Math.abs(lift[i]! - want) > 0.004) dirty = true;
      } else if (lift[i]! > 0.002) {
        lift[i] = damp(lift[i]!, 0, 10, dt);
        dirty = true;
      } else lift[i] = 0;
      if (lift[i]! > 0) {
        if (flat) {
          position.y += lift[i]! * 0.9;
          scale.y += lift[i]! * 1.8;
        } else position.z += lift[i]! * 1.5;
        lit = Math.min(1, lit + lift[i]! * 0.25);
      }

      matrix.compose(position, qa, scale);
      mesh.setMatrixAt(i, matrix);

      color.copy(empty).lerp(full, Math.max(0, lit));
      if (lit < 0) color.lerp(fog.color, -lit);
      const hueB = b.hue >= 0 ? hues[b.hue]! : null;
      const hueA = u < 1 && p.hue >= 0 ? hues[p.hue]! : null;
      if (hueB || hueA) {
        const amount = (hueA ? 1 - u : 0) + (hueB ? u : 0);
        color.lerp(hueB && (!hueA || u > 0.5) ? hueB : hueA!, Math.min(1, amount));
      }
      mesh.setColorAt(i, color);

      const appLocal = names[1] === "app" ? stateB.local : stateA.local;
      fade.setX(i, lerp(names[0] === "skyline" ? 1 : 0, names[1] === "skyline" ? 1 : 0, u));
      fx.setXYZ(i, Math.max(0, lit), screen, screen > 0 && i < app.w * app.h ? appTurn(i, appLocal) : 0);
    }
    first = false;

    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    fx.needsUpdate = true;
    fade.needsUpdate = true;
    renderer.render(scene, camera);

    // Funnel labels are page text pinned under their columns.
    const funnelOn = names[1] === "funnel" ? ease(t) : names[0] === "funnel" ? 1 - ease(clamp01(t * 2.5)) : 0;
    labels.forEach((label, n) => {
      label.style.opacity = String(clamp01(funnelOn * 3 - 2));
      if (funnelOn <= 0) return;
      projected.set(funnelX(n), -0.9, 0.5).project(camera);
      label.style.transform = `translate3d(${((projected.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-projected.y * 0.5 + 0.5) * H).toFixed(1)}px, 0) translateX(-50%)`;
    });
  }

  /* ---------- Lifecycle ---------- */

  measure();
  readTheme();
  const resize = new ResizeObserver(measure);
  resize.observe(document.body);
  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onLeave);
  const themeWatch = new MutationObserver(readTheme);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  frame = requestAnimationFrame((now) => {
    last = now;
    render(now);
    onReady();
  });

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    themeWatch.disconnect();
    window.removeEventListener("resize", onResize);
    ruler.remove();
    window.removeEventListener("pointermove", onMove);
    document.documentElement.removeEventListener("pointerleave", onLeave);
    uniforms.uScreens.value.forEach((texture) => texture.dispose());
    blank.dispose();
    geometry.dispose();
    material.dispose();
    mesh.dispose();
    pane.geometry.dispose();
    paneMaterial.dispose();
    env.dispose();
    renderer.dispose();
  };
}

