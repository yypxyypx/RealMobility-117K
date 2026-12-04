import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/controls/OrbitControls.js';
import { MeshoptDecoder } from '../vendor/libs/meshopt_decoder.module.js';
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  const float StartCompression = 0.8 - 0.04;
  const float Desaturation = 0.15;
  color *= toneMappingExposure;
  float x = min( color.r, min( color.g, color.b ) );
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max( color.r, max( color.g, color.b ) );
  if ( peak < StartCompression ) return color;
  float d = 1. - StartCompression;
  float newPeak = 1. - d * d / ( peak + d - StartCompression );
  color *= newPeak / peak;
  float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
  return mix( color, vec3( newPeak ), g );
}`);
const CM_GLSL = `
uniform vec3 cmMean, cmScale, cmShift;
const mat3 cmM = mat3(0.4124, 0.2126, 0.0193, 0.3576, 0.7152, 0.1192, 0.1805, 0.0722, 0.9505);
const vec3 cmW = vec3(0.95047, 1.0, 1.08883);
const float cmE = 216.0 / 24389.0, cmK = 24389.0 / 27.0;
float cmF(float t) { return t > cmE ? pow(t, 1.0 / 3.0) : (cmK * t + 16.0) / 116.0; }
float cmFi(float f) { float f3 = f * f * f; return f3 > cmE ? f3 : (116.0 * f - 16.0) / cmK; }
vec3 cmLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 cmSrgb(vec3 c) { return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
vec3 colourMatch(vec3 srgb) {
  vec3 xyz = (cmM * cmLin(clamp(srgb, 0.0, 1.0))) / cmW;
  vec3 f = vec3(cmF(xyz.x), cmF(xyz.y), cmF(xyz.z));
  vec3 lab = vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z));
  lab = (lab - cmMean) * cmScale + cmMean + cmShift;
  float fy = (lab.x + 16.0) / 116.0;
  xyz = vec3(cmFi(fy + lab.y / 500.0), cmFi(fy), cmFi(fy - lab.z / 200.0)) * cmW;
  return cmSrgb(clamp(inverse(cmM) * xyz, 0.0, 1.0));
}
`;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const FOV = 35;
const rowMajor = a => new THREE.Matrix4().set(...a);
const bufCache = new Map();
const fetchBuf = url => { if (!bufCache.has(url)) bufCache.set(url, fetch(url).then(r => r.arrayBuffer())); return bufCache.get(url); };
const fetchJson = url => { if (!bufCache.has(url)) bufCache.set(url, fetch(url).then(r => r.json())); return bufCache.get(url); };
export class CmpView {
  constructor(stage, { interactive = true, preserve = false, margin = 1.14 } = {}) {
    this.el = stage; this.margin = margin;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: preserve });
    r.setClearColor(0x000000, 0);
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.CustomToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    stage.prepend(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(0.9, 0.9, 0.9), 2.0));
    const key = new THREE.DirectionalLight(0xffffff, 1.9);
    key.position.set(-0.35, 0.2, 0); key.target.position.set(0, 0, -1);
    this.camera.add(key, key.target); this.scene.add(this.camera);
    const sun = new THREE.DirectionalLight(0xffffff, 0.2);
    sun.position.set(0.12, 3, 0.2); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 6; sun.shadow.bias = -0.0005;
    Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.1, far: 6 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ opacity: 0.1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.001; ground.receiveShadow = true;
    this.scene.add(sun, sun.target, ground);
    if (interactive) {
      const c = this.controls = new OrbitControls(this.camera, r.domElement);
      c.enablePan = false; c.enableZoom = false;
      c.rotateSpeed = 0.8; c.maxPolarAngle = Math.PI * 0.495;
      c.addEventListener('change', () => this.draw());
      r.domElement.addEventListener('dblclick', () => this.resetView());
    }
    this.joints = []; this.t = 0;
    new ResizeObserver(() => this.resize()).observe(stage);
    this.resize();
  }
  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.home) this.resetView(); else this.draw();
  }
  clear() {
    if (!this.holder) return;
    this.scene.remove(this.holder);
    this.holder.traverse(o => { if (o.isMesh) { o.geometry.dispose(); [].concat(o.material).forEach(m => { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); }); } });
    this.holder = null; this.home = null; this.joints = [];
  }
  async show(m, exposure) {
    const seq = this.seq = (this.seq || 0) + 1;
    const [buf, info] = await Promise.all([fetchBuf(m.model + '.glb'), fetchJson(m.model + '.json')]);
    const gltf = await new Promise((res, rej) => loader.parse(buf.slice(0), '', res, rej));
    if (seq !== this.seq) return false;
    this.clear();
    gltf.scene.updateMatrixWorld(true);
    const cmU = m.colour && { cmMean: { value: new THREE.Vector3(...m.colour.mean) }, cmScale: { value: new THREE.Vector3(...m.colour.scale) },
                              cmShift: { value: new THREE.Vector3(...m.colour.shift) } };
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const c = o.geometry.getAttribute('color');
      if (c) { const col = new THREE.Color(); for (let i = 0; i < c.count; i++) { col.fromBufferAttribute(c, i).convertSRGBToLinear(); c.setXYZ(i, col.r, col.g, col.b); } c.needsUpdate = true; }
      for (const mat of [].concat(o.material)) {
        if (!mat.isMeshStandardMaterial) continue;
        mat.metalnessMap = null; mat.roughnessMap = null; mat.metalness = 0; mat.roughness = 1;
        if (cmU) {
          mat.onBeforeCompile = sh => {
            Object.assign(sh.uniforms, cmU);
            sh.fragmentShader = CM_GLSL + sh.fragmentShader.replace('#include <dithering_fragment>',
              '#include <dithering_fragment>\n  gl_FragColor.rgb = colourMatch(gl_FragColor.rgb);');
          };
          mat.customProgramCacheKey = () => 'colour-match';
        }
        mat.needsUpdate = true;
      }
    });
    const links = {};
    for (const name of info.links) links[name] = new THREE.Group();
    const found = [];
    gltf.scene.traverse(n => { if (n !== gltf.scene && links[n.name] && !found.some(f => f.node === n)) found.push({ node: n, world: n.matrixWorld.clone() }); });
    for (const { node, world } of found) {
      node.parent.remove(node); node.matrix.copy(world); node.matrix.decompose(node.position, node.quaternion, node.scale);
      links[node.name].add(node);
    }
    const zup = new THREE.Group(), children = new Set(info.joints.map(j => j.child));
    for (const name of info.links) if (!children.has(name)) zup.add(links[name]);
    for (const j of info.joints) {
      const origin = new THREE.Group(); origin.matrixAutoUpdate = false; origin.matrix.copy(rowMajor(j.origin));
      const motion = new THREE.Group();
      const offset = new THREE.Group(); offset.matrixAutoUpdate = false; offset.matrix.copy(rowMajor(j.child_offset));
      (links[j.parent] || zup).add(origin); origin.add(motion); motion.add(offset);
      offset.add(links[j.child] || (links[j.child] = new THREE.Group()));
      this.joints.push({ j, motion, axis: new THREE.Vector3(...j.axis).normalize() });
    }
    zup.rotation.x = -Math.PI / 2;
    this.holder = new THREE.Group(); this.holder.add(zup); this.scene.add(this.holder);
    this.tmax = m.tmax ?? 1;
    this.setT(0, false);
    const box = new THREE.Box3().setFromObject(this.holder), size = box.getSize(new THREE.Vector3());
    this.holder.scale.setScalar(1 / Math.max(size.x, size.y, size.z, 1e-6));
    box.setFromObject(this.holder);
    const c = box.getCenter(new THREE.Vector3());
    this.holder.position.set(-c.x, -box.min.y, -c.z);
    this.holder.updateMatrixWorld(true);
    for (const x of this.joints) {
      if (x.j.type !== 'separable') continue;
      const toWorld = new THREE.Matrix3().setFromMatrix4(x.motion.parent.matrixWorld);
      if (Math.abs(x.axis.clone().applyMatrix3(toWorld).normalize().y) < Math.cos(THREE.MathUtils.degToRad(20))) continue;
      const up = new THREE.Vector3(0, 1, 0).applyMatrix3(toWorld.clone().invert()).normalize();
      x.axis.copy(up.dot(x.axis) < 0 ? up.negate() : up);
    }
    this.holder.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    const both = new THREE.Box3().setFromObject(this.holder);
    this.setT(1, false); both.union(new THREE.Box3().setFromObject(this.holder)); this.setT(0, false);
    this.home = { box: both, front: new THREE.Vector3(info.front[0], info.front[2], -info.front[1]), az: m.az, el: m.el };
    this.renderer.toneMappingExposure = exposure || 1;
    this.resetView();
    return true;
  }
  view(az, el) {
    const { box, front } = this.home;
    const d = front.clone().setY(0).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(az));
    const e = THREE.MathUtils.degToRad(el);
    const dir = new THREE.Vector3(d.x * Math.cos(e), Math.sin(e), d.z * Math.cos(e));
    const center = box.getCenter(new THREE.Vector3()), radius = box.getBoundingSphere(new THREE.Sphere()).radius;
    const half = THREE.MathUtils.degToRad(FOV / 2), halfH = Math.atan(Math.tan(half) * Math.max(this.camera.aspect, 1e-3));
    this.camera.position.copy(center).addScaledVector(dir, radius / Math.sin(Math.min(half, halfH)) * this.margin);
    this.camera.lookAt(center);
    if (this.controls) { this.controls.target.copy(center); this.controls.update(); }
    this.draw();
  }
  resetView() { if (this.home) this.view(this.home.az, this.home.el); }
  setT(t, draw = true) {
    this.t = t;
    const q = {};
    for (const x of this.joints) q[x.j.name] = x.j.q0 + t * (this.tmax ?? 1) * (x.j.q1 - x.j.q0);
    for (const x of this.joints) {
      const m = x.j.mimic;
      const v = m && q[m.joint] !== undefined ? m.multiplier * q[m.joint] + m.offset : q[x.j.name];
      x.motion.position.set(0, 0, 0); x.motion.quaternion.identity();
      if (x.j.type === 'revolute' || x.j.type === 'continuous') x.motion.quaternion.setFromAxisAngle(x.axis, v);
      else if (x.j.type === 'prismatic' || x.j.type === 'separable') x.motion.position.copy(x.axis).multiplyScalar(v);
    }
    if (draw) this.draw();
  }
  draw() {
    if (this.pending) return;
    this.pending = requestAnimationFrame(() => { this.pending = 0; this.renderNow(); });
  }
  renderNow() { this.renderer.render(this.scene, this.camera); }
}
const root = document.getElementById('cmp3d');
if (root) {
  const $ = s => root.querySelector(s);
  let data = null, cur = 0, views = null;
  const cells = [...root.querySelectorAll('.cmp-cell')];
  function paint() {
    const it = data.items[cur];
    $('#cmpName').textContent = it.name;
    $('#cmpCount').textContent = `${cur + 1} / ${data.items.length}`;
    root.querySelectorAll('.cmp-dots button').forEach((b, i) => b.classList.toggle('on', i === cur));
    cells.forEach((cell, k) => {
      const m = it.methods[k];
      cell.querySelector('.cmp-label').innerHTML = m.label.replace(/^(GPT-6 Astra \+ )/, '<span>$1</span>');
      cell.classList.toggle('ours', m.key === 'ours');
      const img = cell.querySelector('.cmp-in img'); img.src = it.input; img.alt = `Input image: ${it.name}`;
      const r = cell.querySelector('input[type=range]'); r.value = 0; r.style.setProperty('--p', '0%');
    });
  }
  async function go(i) {
    cur = (i + data.items.length) % data.items.length;
    paint();
    const it = data.items[cur];
    cells.forEach(c => c.classList.add('loading'));
    await Promise.all(views.map(async (v, k) => { if (await v.show(it.methods[k], it.exposure)) cells[k].classList.remove('loading'); }));
    const next = data.items[(cur + 1) % data.items.length];
    next.methods.forEach(m => { fetchBuf(m.model + '.glb'); fetchJson(m.model + '.json'); });
  }
  function init() {
    views = cells.map(cell => new CmpView(cell.querySelector('.cmp-stage')));
    cells.forEach((cell, k) => {
      const r = cell.querySelector('input[type=range]');
      r.addEventListener('input', () => { const s = r.value / 1000; r.style.setProperty('--p', s * 100 + '%'); views[k].setT(s); });
    });
    const dots = $('.cmp-dots');
    data.items.forEach((it, i) => { const b = document.createElement('button'); b.setAttribute('aria-label', it.name); b.onclick = () => go(i); dots.appendChild(b); });
    $('#cmpPrev').onclick = () => go(cur - 1);
    $('#cmpNext').onclick = () => go(cur + 1);
    root.addEventListener('keydown', e => {
      if (e.target.matches('input')) return;
      if (e.key === 'ArrowLeft') { go(cur - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { go(cur + 1); e.preventDefault(); }
    });
    go(0);
  }
  fetch(root.dataset.src || 'data/compare.json').then(r => r.json()).then(d => {
    data = d;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); init(); } }, { rootMargin: '600px 0px' });
    io.observe(root);
  });
  window.cmpPause = () => views?.forEach(v => { cancelAnimationFrame(v.pending); v.pending = 1; });
}
