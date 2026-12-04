(() => {
const $ = s => document.querySelector(s);
const root = $('#simv2');
if (root) {
  const video = $('#simVideo'), panel = $('#simPanel'), picker = $('#simPicker'), seg = $('#simSeg');
  let data, item, sim = 'mujoco';
  const fmt = (v, u) => (u === 'deg' ? `${(+v).toFixed(1)}°` : `${(+v).toFixed(1)} cm`);
  const setVideo = keepTime => {
    const t = keepTime && video.currentTime ? video.currentTime : 0;
    const src = `media/sim/v2/${item.key}_${sim}.mp4`;
    video.poster = `media/sim/v2/${item.key}_${sim}.jpg`;
    if (video.dataset.src !== src) {
      video.dataset.src = src;
      const r = video.getBoundingClientRect(), onScreen = r.bottom > 0 && r.top < innerHeight;
      if (video.getAttribute('src') || onScreen) {
        video.src = src;
        video.addEventListener('loadedmetadata', () => { if (t) video.currentTime = Math.min(t, video.duration - .05); }, { once: true });
        video.play().catch(() => {});
      }
    }
    seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.sim === sim));
    panel.querySelectorAll('.simrow').forEach(r => r.classList.toggle('on', r.dataset.sim === sim));
  };
  const build = () => {
    const what = item.kind === 'separable' ? 'lift' : 'opening';
    const target = item.sims[0].commanded, unit = item.sims[0].unit;
    let h = `<div class="vcat">${item.name} · ${item.kind_label}</div><h3>${item.action}</h3>
      <div class="vmeta">
        <div><b class="num">${fmt(target, unit)}</b><span>target ${what}</span></div>
        <div><b class="num">${(+item.part_mass).toFixed(2)} kg</b><span>${item.part} mass</span></div>
        <div><b class="num">${item.part_mu != null ? (+item.part_mu).toFixed(2) : '–'}</b><span>${item.part} friction μ<sub>s</sub></span></div>
      </div><div class="vsub">${what === 'lift' ? 'Lift' : 'Opening'} reached in each simulator</div>`;
    item.sims.forEach(s => {
      h += `<button class="simrow" data-sim="${s.sim}"><span class="jt"><b>${s.label}</b><span class="badge p">v${s.version}</span>
        <span class="jval num"><b>${fmt(s.reached, s.unit)}</b> / ${fmt(s.commanded, s.unit)}</span></span>
        <span class="bar"><i style="width:${(s.frac * 100).toFixed(1)}%"></i></span></button>`;
    });
    h += `<div class="vsub">Setup</div><p class="simnote">A Franka arm grasps the ${item.kind === 'separable' ? 'knob' : 'handle'} and
      ${item.kind === 'separable' ? 'lifts the lid' : item.kind === 'revolute' ? 'swings the door open' : 'pulls the drawer out'}.
      The gripper holds the part by friction alone: no welds and no scripted part motion. The same exported URDF / MJCF with its
      colliders and physical properties is loaded in all three simulators.</p>`;
    panel.innerHTML = h;
    panel.querySelectorAll('.simrow').forEach(r => r.onclick = () => { sim = r.dataset.sim; setVideo(true); });
  };
  const select = key => {
    item = data.items.find(i => i.key === key);
    picker.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.key === key));
    build(); setVideo(false);
  };
  seg.querySelectorAll('button').forEach(b => b.onclick = () => { sim = b.dataset.sim; setVideo(true); });
  fetch('data/sim_v2.json').then(r => r.json()).then(d => {
    data = d;
    picker.style.setProperty('--n', data.items.length);
    data.items.forEach(it => {
      const b = document.createElement('button');
      b.dataset.key = it.key; b.title = `${it.name}: ${it.action.toLowerCase()}`;
      b.innerHTML = `<img src="media/sim/v2/${it.key}_thumb.jpg" alt="${b.title}" loading="lazy"><span>${it.name}</span>`;
      b.onclick = () => select(it.key);
      picker.appendChild(b);
    });
    select(data.items[0].key);
  });
}
})();
