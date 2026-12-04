import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { OrbitControls } from '../vendor/controls/OrbitControls.js';
const $ = s => document.querySelector(s);
const stage = $('#vstage'), panel = $('#vpanel'), picker = $('#picker'), loadMsg = $('#vload');
const START = 0.5;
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
let renderer, scene, camera, controls, ground, sun, data, current = null, loadSeq = 0;
let autoRot = false;
const loader = new GLTFLoader();
function init() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, new THREE.Color(0.9, 0.9, 0.9), 2.0));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(-0.35, 0.2, 0); key.target.position.set(0, 0, -1);
  camera.add(key, key.target); scene.add(camera);
  sun = new THREE.DirectionalLight(0xffffff, 0.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 6;
  scene.add(sun, sun.target);
  ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.12 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.autoRotateSpeed = 1.2;
  controls.maxPolarAngle = Math.PI * 0.495;
  new ResizeObserver(resize).observe(stage);
  resize();
  renderer.setAnimationLoop(loop);
  window.viewerPause = () => renderer.setAnimationLoop(null);
}
function resize() {
  const w = stage.clientWidth, h = Math.max(stage.clientHeight, 320);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
const tmpA = new THREE.Vector3(), tmpO = new THREE.Vector3();
function jointMatrix(j, s) {
  const q = j.range[0] + s * (j.range[1] - j.range[0]);
  tmpA.fromArray(j.axis).normalize();
  if (j.type === 'prismatic') return new THREE.Matrix4().makeTranslation(tmpA.x * q, tmpA.y * q, tmpA.z * q);
  tmpO.fromArray(j.origin_m);
  return new THREE.Matrix4().makeTranslation(tmpO.x, tmpO.y, tmpO.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(tmpA, q))
    .multiply(new THREE.Matrix4().makeTranslation(-tmpO.x, -tmpO.y, -tmpO.z));
}
function pose() {
  if (!current) return;
  const { parts, values } = current, world = {};
  const solve = name => {
    if (world[name]) return world[name];
    const p = parts[name];
    let M = new THREE.Matrix4();
    if (p.joint) M = solve(p.joint.parent).clone().multiply(jointMatrix(p.joint, values[name]));
    else if (p.free) M = solve('body').clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, p.lift * values[name]));
    return (world[name] = M);
  };
  for (const name of Object.keys(parts)) {
    const M = solve(name);
    for (const n of parts[name].nodes) { n.matrix.copy(M); n.matrixWorldNeedsUpdate = true; }
  }
}
function disposeCurrent() {
  if (!current) return;
  scene.remove(current.root);
  current.root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    ms.forEach(m => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); });
  });
  current = null;
}
function load(code) {
  const item = data.items.find(i => i.code === code);
  if (!item) return;
  if (picker) [...picker.children].forEach(b => b.classList.toggle('on', b.dataset.code === code));
  loadMsg.style.display = 'grid';
  loadMsg.textContent = 'Loading 3D asset…';
  const seq = ++loadSeq;
  loader.load(item.glb, gltf => {
    if (seq !== loadSeq) return;
    disposeCurrent();
    const root = new THREE.Group();
    root.rotation.x = -Math.PI / 2;
    const vis = gltf.scenes[0];
    root.add(vis);
    const parts = {}, values = {};
    for (const p of item.parts) parts[p.name] = { info: p, nodes: [], joint: null, free: false, lift: 0 };
    for (const j of item.joints) if (parts[j.child]) parts[j.child].joint = j;
    const register = o => {
      if (!o.isMesh && !(o.children && o.children.length && o.name)) return;
      const name = o.name;
      if (!parts[name] || o.parent === root) return;
      if (o.parent && parts[o.parent.name]) return;
      o.matrixAutoUpdate = false;
      parts[name].nodes.push(o);
    };
    vis.traverse(o => {
      register(o);
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m) continue;
        m.metalnessMap = null; m.roughnessMap = null; m.metalness = 0; m.roughness = 1; m.needsUpdate = true;
      }
    });
    for (const [name, p] of Object.entries(parts)) {
      if (p.info.kind !== 'body' && !p.joint) p.free = true;
      values[name] = p.joint ? START : 0;
    }
    scene.add(root);
    root.updateMatrixWorld(true);
    for (const p of Object.values(parts)) if (p.free) {
      const bb = new THREE.Box3();
      p.nodes.forEach(n => bb.union(new THREE.Box3().setFromObject(n)));
      p.lift = (bb.max.y - bb.min.y) * 0.9;
    }
    current = { item, root, parts, values, vis };
    pose();
    root.updateMatrixWorld(true);
    frame(root);
    buildPanel(item);
    loadMsg.style.display = 'none';
    document.dispatchEvent(new CustomEvent('viewer:loaded', { detail: { code } }));
  }, undefined, () => { if (seq === loadSeq) loadMsg.textContent = 'Could not load this asset.'; });
}
function frame(root) {
  const saved = { ...current.values };
  for (const k of Object.keys(current.values)) current.values[k] = 1;
  pose(); root.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(current.vis), size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
  Object.assign(current.values, saved); pose(); root.updateMatrixWorld(true);
  const r = size.length() / 2;
  const vfov = THREE.MathUtils.degToRad(camera.fov), hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const d = r / Math.sin(Math.min(vfov, hfov) / 2) * 1.02;
  const dir = new THREE.Vector3(-0.62, 0.42, 0.95).normalize();
  if (current.item && current.item.view_az) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(current.item.view_az));
  controls.target.copy(c);
  camera.position.copy(c).addScaledVector(dir, d);
  camera.near = d / 50; camera.far = d * 20; camera.updateProjectionMatrix();
  controls.minDistance = d * 0.5;
  controls.maxDistance = d * 2.2;
  controls.update();
  ground.scale.set(r * 8, r * 8, 1);
  ground.position.set(c.x, bb.min.y + 0.0005, c.z);
  sun.position.copy(c).add(new THREE.Vector3(r * 0.12, r * 3.0, r * 0.2));
  sun.target.position.copy(c);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 2; sc.right = sc.top = r * 2; sc.near = 0.01; sc.far = r * 10; sc.updateProjectionMatrix();
}
const fmtN = (v, d = 2) => (v == null ? '–' : (+v).toFixed(d));
const titleCase = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
function buildPanel(item) {
  const [w, dpt, h] = item.size_m.map(v => Math.round(v * 100));
  const CJK = /[㐀-鿿]/;
  const fromName = n => titleCase(n.replace(/^(door|drawer|part)_\d+_/, '').replace(/_/g, ' '));
  const plabel = p => (!p.label || CJK.test(p.label) ? fromName(p.name) : titleCase(p.label));
  const label = n => { const p = item.parts.find(q => q.name === n); return p ? plabel(p) : fromName(n); };
  const name = titleCase(CJK.test(item.name) ? item.cat : item.name);
  const nMov = Object.values(current.parts).filter(p => p.joint || p.free).length;
  let html = `<div class="vcat">${item.cat} · ${item.group}</div><h3>${name}</h3>
    <div class="vmeta">
      <div><b class="num">${w}×${dpt}×${h}</b><span>size (cm)</span></div>
      <div><b class="num">${fmtN(item.mass_kg, 1)} kg</b><span>total mass</span></div>
      <div><b class="num">${nMov}</b><span>movable part${nMov === 1 ? '' : 's'}</span></div>
    </div><div class="vsub">Joints</div>`;
  const movers = Object.values(current.parts).filter(p => p.joint || p.free);
  movers.forEach(p => {
    const j = p.joint, t = j ? j.type : 'free';
    const s = current.values[p.info.name];
    html += `<div class="joint"><div class="jt"><b>${label(p.info.name)}</b>
      <span class="badge${t === 'prismatic' ? ' p' : t === 'free' ? ' f' : ''}">${t === 'free' ? 'Free (lift)' : titleCase(t)}</span>
      <span class="jval num"><b data-v="${p.info.name}">${jval(p, s)}</b> / ${jval(p, 1)}</span></div>
      <input type="range" min="0" max="1000" value="${Math.round(s * 1000)}" style="--p:${s * 100}%" data-part="${p.info.name}" aria-label="${label(p.info.name)}">
      ${j ? `<div class="jd">attached to ${label(j.parent)} · damping ${fmtN(j.damping)} ${t === 'prismatic' ? 'N·s/m' : 'N·m·s/rad'}
             · friction ${fmtN(j.friction)} ${t === 'prismatic' ? 'N' : 'N·m'}</div>` : '<div class="jd">free part, can be lifted off</div>'}</div>`;
  });
  html += `<div class="vsub">Parts</div>`;
  item.parts.forEach(p => {
    html += `<div class="part"><div class="pt"><b>${plabel(p)}</b><span class="num">${fmtN(p.mass_kg, 2)} kg</span></div>
      <div class="pf">${p.function && !CJK.test(p.function) ? p.function : ''}</div>
      <div class="pp">${(p.material || '').replace('/', ' · ')} · μ<sub>s</sub> ${fmtN(p.static_friction)} · μ<sub>d</sub> ${fmtN(p.dynamic_friction)} · e ${fmtN(p.restitution)}</div></div>`;
  });
  panel.innerHTML = html;
  panel.querySelectorAll('input[type=range]').forEach(r => r.addEventListener('input', () => {
    const name = r.dataset.part, s = r.value / 1000;
    current.values[name] = s;
    r.style.setProperty('--p', s * 100 + '%');
    panel.querySelector(`[data-v="${name}"]`).textContent = jval(current.parts[name], s);
    pose();
  }));
}
function jval(p, s) {
  const j = p.joint;
  if (!j) return `${Math.round(s * p.lift * 100)} cm`;
  const q = s * (j.range[1] - j.range[0]);
  return j.type === 'prismatic' ? `${Math.round(q * 100)} cm` : `${Math.round(THREE.MathUtils.radToDeg(q))}°`;
}
let onScreen = true;
new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }).observe(stage);
function loop() {
  if (!onScreen) return;
  controls.autoRotate = autoRot;
  controls.update();
  renderer.render(scene, camera);
}
$('#tRotate').onclick = e => { autoRot = !autoRot; e.currentTarget.classList.toggle('on', autoRot); };
fetch(stage.dataset.src || 'data/viewer.json').then(r => r.json()).then(d => {
  data = d;
  window.viewerData = d;
  if (picker) picker.style.setProperty('--n', Math.min(12, data.items.length));
  if (picker) data.items.forEach(it => {
    const b = document.createElement('button');
    b.dataset.code = it.code; b.title = it.cat;
    b.innerHTML = `<img src="${it.poster}" alt="${it.cat}" loading="lazy">`;
    b.onclick = () => load(it.code);
    picker.appendChild(b);
  });
  window.loadViewerAsset = code => { if (!renderer) init(); load(code); };
  const io = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) { io.disconnect(); if (!renderer) init(); if (!loadSeq) load(data.items[0].code); }
  }, { rootMargin: '300px 0px' });
  io.observe(stage);
});
