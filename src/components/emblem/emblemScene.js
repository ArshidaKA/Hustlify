// WebGL scene for the hero: the Hustlify emblem drawn from 66,000 golden dots.
// Plain three.js (no React) so the component only has to mount it and dispose it.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BURSTS = 10;          // ring buffer of live burst impulses
const BURST_STEP = 0.3;     // world units the cursor travels over the emblem between bursts
const SPIN_SECONDS = 18;    // one full swing: left -> right -> left
const SPIN_RANGE = 90;      // total swing in degrees, centred on the front
const DENSITY_GAIN = 0.55;  // the emblem packs dots densely; keeps additive glow below white
const FIT_W = 4.4, FIT_H = 2.5; // world size the emblem (plus burst room) must fit into
const TAN15 = Math.tan(THREE.MathUtils.degToRad(15));
const RING_PX = 92;         // loader ring radius in CSS px (matches the DOM ring)

const COLORS = {
  ink: '#e6d9b2',    // champagne base
  gold: '#e8b84a',   // deep gold specks
  cream: '#fff3d1',  // shine sweep and burst glow
  glint: '#fffbea',  // outline glint
  dust: '#d6b46a',
  clear: 0x050505,
};

const bustVert = /* glsl */`
uniform float uTime, uAssemble, uSize, uGlint, uShine, uRingRadius, uSpin, uClock;
uniform vec3 uLight, uRingCenter;
uniform vec4 uBursts[BURSTS];
uniform float uBurstStr[BURSTS];
attribute float aRand, aPart;
attribute vec2 aShade;
varying float vB, vA, vShine, vGlint, vGold;
mat3 rotY(float a){ float c = cos(a), s = sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
void main(){
  mat3 R = rotY(uSpin);
  vec3 home = R * position;
  vec3 n = normalize(R * normal);
  vec3 turned = home;
  home += n * sin(uTime * 1.4 + aRand * 60.) * 0.006;
  float r2 = fract(sin(aRand * 91.7) * 43758.5453);

  // Burst: dots under the cursor pop outward in scattered directions, then settle.
  vec3 burst = vec3(0.);
  float burstGlow = 0.;
  vec3 scatter = normalize(vec3(sin(aRand * 113.), cos(aRand * 71.), 0.35 + r2 * 0.5));
  for (int i = 0; i < BURSTS; i++) {
    float age = uClock - uBursts[i].w;
    if (age < 0. || age > 1.6) continue;
    vec2 d = turned.xy - uBursts[i].xy;
    float near = exp(-dot(d, d) / 0.12);
    float pop = (1. - exp(-age * 30.)) * exp(-age * 4.);
    float amt = near * pop * uBurstStr[i];
    vec2 dir = d / max(length(d), 1e-3);
    burst += (vec3(dir * 0.9, 0.) + scatter) * (0.09 + r2 * 0.12) * amt;
    burstGlow += amt;
  }
  home += burst;

  // Entrance: every dot leaves the loader ring and arcs into place.
  float t = clamp((uAssemble - aRand * 0.45) / 0.55, 0., 1.);
  float e = t < 0.5 ? 4. * t * t * t : 1. - pow(-2. * t + 2., 3.) / 2.;
  float ang = aRand * 6.2831853 - 1.5707963;
  float rr = uRingRadius * (1. + (r2 - 0.5) * 0.06);
  vec3 start = uRingCenter + vec3(cos(ang) * rr, -sin(ang) * rr, 0.);
  vec3 p = mix(start, home, e)
         + vec3(sin(aRand * 40. + uTime * 0.3), cos(aRand * 31.), 0.9 + r2 * 1.4) * sin(e * 3.14159265) * 0.45;

  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float facing = normalize(normalMatrix * n).z;
  if (facing < 0.) { n = -n; facing = -facing; }
  vec3 toL = uLight - p;
  float lit = max(dot(n, normalize(toL)), 0.) / (1. + dot(toL, toL) * 0.32);
  float key = max(dot(n, normalize(vec3(-0.5, 0.6, 0.7))), 0.);
  float rim = pow(1. - facing, 3.);

  float b = 0.3 + key * 0.22 + lit * 1.5 + rim * 0.14;
  b *= mix(0.55, 1., smoothstep(-0.3, 0.25, facing));
  float ridge = aShade.x, thin = aShade.y;
  b *= ridge > 0. ? 1. + ridge * 0.7 : 1. + ridge * 0.5;
  b += thin * (0.26 + key * 0.3);
  float accent = step(1.5, aPart);
  b *= mix(1., 0.9, accent);
  b *= 0.7 + r2 * 0.5;

  float glint = accent * smoothstep(0.09, 0., abs(position.x - uGlint));
  b += glint * 1.2;
  float band = turned.y - turned.x * 0.5 - uShine;
  float shine = exp(-band * band * 4.);
  b += shine * 1.3;
  float bg = min(burstGlow, 1.) * e;
  b += bg * 0.2;

  vGold = 0.3 + step(0.68, fract(aRand * 57.31)) * 0.45;
  vB = b; vA = mix(0.75, 1., e); vShine = min(1., shine + bg * 0.25); vGlint = glint;
  gl_PointSize = uSize * (0.45 + r2 * r2 * 1.3) * (1. + shine * 0.6 + bg * 0.15) / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const bustFrag = /* glsl */`
uniform vec3 uInk, uGold, uCream, uGlintC;
uniform float uGain;
varying float vB, vA, vShine, vGlint, vGold;
void main(){
  vec2 c = gl_PointCoord - 0.5; float r = length(c);
  if (r > 0.5) discard;
  float a = exp(-16. * r * r) * vA;
  vec3 ink = mix(uInk, uGold, vGold);
  ink = mix(ink, uCream, vShine * 0.6);
  ink = mix(ink, uGlintC, vGlint * 0.7);
  gl_FragColor = vec4(ink * vB * a * uGain, 1.);
}`;
const lightVert = /* glsl */`
uniform float uSize, uOn;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  gl_PointSize = uSize * uOn / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const lightFrag = /* glsl */`
uniform float uOn;
void main(){
  float r = length(gl_PointCoord - 0.5) * 2.;
  float v = smoothstep(0.14, 0.08, r) + exp(-4. * r) * 0.45 + exp(-12. * r) * 0.7;
  v *= 1. - smoothstep(0.9, 1., r);
  gl_FragColor = vec4(vec3(1., 0.93, 0.78) * v * uOn, 1.);
}`;
const dustVert = /* glsl */`
uniform float uTime, uSize;
attribute float aRand;
varying float vR;
void main(){
  vec3 p = position;
  p.y = mod(p.y + 7. + uTime * (0.03 + aRand * 0.05), 14.) - 7.;
  p.x += sin(uTime * 0.2 + aRand * 40.) * 0.15;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_PointSize = uSize * (0.5 + aRand) / -mv.z;
  gl_Position = projectionMatrix * mv;
  vR = aRand;
}`;
const dustFrag = /* glsl */`
uniform float uOn; uniform vec3 uInk;
varying float vR;
void main(){
  vec2 c = gl_PointCoord - 0.5; float r = length(c);
  if (r > 0.5) discard;
  float a = exp(-16. * r * r) * (0.1 + vR * 0.18) * uOn;
  gl_FragColor = vec4(uInk * a, 1.);
}`;

async function download(url, onProgress, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
  const total = +res.headers.get('Content-Length') || 0;
  const reader = res.body.getReader();
  const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onProgress(total ? Math.min(1, got / total) : Math.min(0.95, got / 1.5e6));
  }
  const buf = new Uint8Array(got); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  return buf.buffer;
}

function meshArrays(gltf) {
  let mesh = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
  const sp = mesh.geometry.attributes.position, v = new THREE.Vector3();
  const positions = new Float32Array(sp.count * 3);
  for (let i = 0; i < sp.count; i++) { // reads through the attribute, so quantised positions come out as floats
    v.fromBufferAttribute(sp, i).applyMatrix4(mesh.matrixWorld);
    positions[i * 3] = v.x; positions[i * 3 + 1] = v.y; positions[i * 3 + 2] = v.z;
  }
  const idx = mesh.geometry.index;
  const index = idx ? Uint32Array.from(idx.array) : null;
  return { positions, index };
}

/**
 * Mounts the emblem into `container`.
 * getFocus(w, h) -> { cx, cy, w, h }: the region (container px) the emblem must sit in.
 * Returns a dispose() function.
 */
export function mountEmblem({ container, eventTarget, url, getFocus, onProgress, onReady, onError }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const abort = new AbortController();
  let disposed = false, raf = 0, worker = null, cleanup = () => {};

  (async () => {
    let built;
    try {
      const buffer = await download(url, onProgress, abort.signal);
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await new Promise((res, rej) => loader.parse(buffer, './', res, rej));
      const arrays = meshArrays(gltf);
      worker = new Worker(new URL('./buildDots.worker.js', import.meta.url), { type: 'module' });
      built = await new Promise((res, rej) => {
        worker.onmessage = e => (e.data.error ? rej(new Error(e.data.error)) : res(e.data));
        worker.onerror = rej;
        worker.postMessage(arrays, [arrays.positions.buffer, ...(arrays.index ? [arrays.index.buffer] : [])]);
      });
      worker.terminate(); worker = null;
    } catch (err) {
      if (!disposed) { console.error(err); onError?.(err); }
      return;
    }
    if (disposed) return;
    onProgress(1);
    if (!reduced) await new Promise(r => setTimeout(r, 380));
    if (disposed) return;
    start(built);
  })();

  function start({ pos, nor, rand, shade, parts, minX, maxX }) {
    const dpr = Math.min(devicePixelRatio, 2);
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(COLORS.clear, 1);
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    const common = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
    geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 2));
    geo.setAttribute('aPart', new THREE.BufferAttribute(parts, 1));
    const U = {
      uTime: { value: 0 }, uAssemble: { value: reduced ? 1 : 0 }, uSize: { value: 26 * dpr },
      uGlint: { value: -9 }, uShine: { value: 99 }, uSpin: { value: 0 }, uClock: { value: 0 },
      uLight: { value: new THREE.Vector3(-1.4, 1.2, 1.6) },
      uRingCenter: { value: new THREE.Vector3() }, uRingRadius: { value: 1 },
      uGain: { value: DENSITY_GAIN },
      uBursts: { value: Array.from({ length: BURSTS }, () => new THREE.Vector4(0, 0, 0, -100)) },
      uBurstStr: { value: new Array(BURSTS).fill(0) },
      uInk: { value: new THREE.Color(COLORS.ink) }, uGold: { value: new THREE.Color(COLORS.gold) },
      uCream: { value: new THREE.Color(COLORS.cream) }, uGlintC: { value: new THREE.Color(COLORS.glint) },
    };
    const bustMat = new THREE.ShaderMaterial({ ...common, uniforms: U, defines: { BURSTS }, vertexShader: bustVert, fragmentShader: bustFrag });
    const bust = new THREE.Points(geo, bustMat);
    bust.frustumCulled = false;
    scene.add(bust);

    const lightGeo = new THREE.BufferGeometry();
    lightGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    const lightU = { uSize: { value: 240 * dpr }, uOn: { value: reduced ? 1 : 0 } };
    const lightMat = new THREE.ShaderMaterial({ ...common, uniforms: lightU, vertexShader: lightVert, fragmentShader: lightFrag });
    const lightPts = new THREE.Points(lightGeo, lightMat);
    lightPts.frustumCulled = false;
    scene.add(lightPts);

    const DUST = 1100, dp = new Float32Array(DUST * 3), dr = new Float32Array(DUST);
    for (let i = 0; i < DUST; i++) {
      dp[i * 3] = -16 + Math.random() * 32; dp[i * 3 + 1] = -7 + Math.random() * 14; dp[i * 3 + 2] = -6 + Math.random() * 8;
      dr[i] = Math.random();
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dustGeo.setAttribute('aRand', new THREE.BufferAttribute(dr, 1));
    const dustU = { uTime: { value: 0 }, uSize: { value: 22 * dpr }, uOn: { value: reduced ? 1 : 0 }, uInk: { value: new THREE.Color(COLORS.dust) } };
    const dustMat = new THREE.ShaderMaterial({ ...common, uniforms: dustU, vertexShader: dustVert, fragmentShader: dustFrag });
    const dust = new THREE.Points(dustGeo, dustMat);
    dust.frustumCulled = false;
    scene.add(dust);

    // Camera: fit the emblem into the focus region and centre it there.
    function resize() {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const f = getFocus(w, h);
      const wpp = Math.max(FIT_W / f.w, FIT_H / f.h);    // world units per CSS px at the emblem's depth
      const dist = (wpp * h) / (2 * TAN15);
      const ox = -(f.cx - w / 2) * wpp, oy = (f.cy - h / 2) * wpp;
      camera.position.set(ox, oy, dist);
      camera.lookAt(ox, oy, 0);
      camera.updateProjectionMatrix();
      U.uRingRadius.value = RING_PX * wpp;
    }
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    // Pointer: light on the plane z = 2.6; bursts on the emblem plane z = 0.
    const ndc = new THREE.Vector2(), ray = new THREE.Raycaster();
    const lightPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -2.6);
    const emblemPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3(), onEmblem = new THREE.Vector3(), lastEmit = new THREE.Vector3(), prevOn = new THREE.Vector3();
    let pointerOn = false, lastTouch = 0, burstIdx = 0, hasEmit = false, speed = 0, ready = false;
    const toNdc = (e, out) => {
      const r = container.getBoundingClientRect();
      return out.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const emitBurst = (at, strength) => {
      U.uBursts.value[burstIdx].set(at.x, at.y, 0, U.uClock.value);
      U.uBurstStr.value[burstIdx] = strength;
      burstIdx = (burstIdx + 1) % BURSTS;
      lastEmit.copy(at); hasEmit = true;
    };
    const onMove = e => {
      toNdc(e, ndc); pointerOn = true;
      if (e.pointerType === 'touch') lastTouch = performance.now();
    };
    const onDown = e => {
      onMove(e);
      if (reduced || !ready) return;
      ray.setFromCamera(ndc, camera);
      if (ray.ray.intersectPlane(emblemPlane, onEmblem)) emitBurst(onEmblem, 1.4);
    };
    const onLeave = () => { pointerOn = false; };
    eventTarget.addEventListener('pointermove', onMove);
    eventTarget.addEventListener('pointerdown', onDown);
    eventTarget.addEventListener('pointerleave', onLeave);

    // Only render while the hero is on screen.
    let visible = true;
    const io = new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      if (visible && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
    });
    io.observe(container);

    const light = U.uLight.value, lightTarget = new THREE.Vector3();
    const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
    const t0 = performance.now();
    let last = t0, spinSpeed = 0, spinPhase = 0;

    function frame(now) {
      raf = 0;
      if (!visible || disposed) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const t = (now - t0) / 1000;

      const assemble = reduced ? 1 : Math.min(1, t / 2.6);
      U.uAssemble.value = assemble;
      if (!ready && assemble > 0.55) { ready = true; onReady?.(); }
      U.uClock.value = t;

      if (!reduced) {
        spinSpeed += ((assemble >= 1 ? (Math.PI * 2) / SPIN_SECONDS : 0) - spinSpeed) * ease(dt, 0.8);
        spinPhase = (spinPhase + spinSpeed * dt) % (Math.PI * 2);
        U.uSpin.value = THREE.MathUtils.degToRad(SPIN_RANGE / 2) * Math.sin(spinPhase);

        if (ready && pointerOn) {
          ray.setFromCamera(ndc, camera);
          if (ray.ray.intersectPlane(emblemPlane, onEmblem)) {
            speed += (prevOn.distanceTo(onEmblem) / Math.max(dt, 1e-3) - speed) * ease(dt, 10);
            prevOn.copy(onEmblem);
            if (!hasEmit) { lastEmit.copy(onEmblem); hasEmit = true; }
            if (onEmblem.distanceTo(lastEmit) > BURST_STEP) emitBurst(onEmblem, THREE.MathUtils.clamp(speed / 5, 0.35, 1));
          }
        }

        lightU.uOn.value += (Math.min(1, 1.6 * assemble) - lightU.uOn.value) * ease(dt, 4);
        dustU.uOn.value += (1 - dustU.uOn.value) * ease(dt, 0.8);
        if (t >= 2.34 && t <= 4.54) {
          const s = (t - 2.34) / 2.2;
          U.uShine.value = 2.8 - (1 - (1 - s) * (1 - s)) * 7.4;
        } else U.uShine.value = 99;
        if (t >= 4.6) {
          const k = (t - 4.6) % 4.2;
          U.uGlint.value = k < 0.9 ? THREE.MathUtils.lerp(minX - 0.15, maxX + 0.15, k / 0.9) : -9;
        }
      }
      const tm = reduced ? 0 : t;
      U.uTime.value = tm; dustU.uTime.value = tm;

      if (lastTouch && now - lastTouch > 1500) { pointerOn = false; lastTouch = 0; }
      if (pointerOn) {
        ray.setFromCamera(ndc, camera);
        if (ray.ray.intersectPlane(lightPlane, hit)) lightTarget.copy(hit);
      } else {
        lightTarget.set(1.9 * Math.sin(0.45 * t), 0.5 + 0.8 * Math.cos(0.33 * t), 2.6);
      }
      if (reduced) light.copy(lightTarget); else light.lerp(lightTarget, ease(dt, 5));
      lightGeo.attributes.position.array.set([light.x, light.y, light.z]);
      lightGeo.attributes.position.needsUpdate = true;

      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    cleanup = () => {
      ro.disconnect(); io.disconnect();
      eventTarget.removeEventListener('pointermove', onMove);
      eventTarget.removeEventListener('pointerdown', onDown);
      eventTarget.removeEventListener('pointerleave', onLeave);
      [geo, lightGeo, dustGeo, bustMat, lightMat, dustMat].forEach(o => o.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }

  return () => {
    disposed = true;
    abort.abort();
    if (raf) cancelAnimationFrame(raf);
    worker?.terminate();
    cleanup();
  };
}
