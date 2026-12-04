(() => {
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const NS = 'http://www.w3.org/2000/svg';
  const css = getComputedStyle(document.documentElement);
  const C = k => css.getPropertyValue(k).trim();
  const ACC = C('--accent'), INK = C('--ink'), INK2 = C('--ink-2'), MUTED = C('--muted'), GRID = C('--grid'), GRAY = C('--gray-mark');
  function el(tag, attrs = {}, parent) {
    const svgTags = ['svg', 'g', 'rect', 'line', 'text', 'path', 'circle'];
    const e = svgTags.includes(tag) ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v);
    }
    if (parent) parent.appendChild(e);
    return e;
  }
  function hbars(box, rows, { max, fmt, unit = '', W = 520, labelW = 160, rowH = 32, font = 13.5, label }) {
    const m = { l: labelW, r: 64, t: 2, b: 2 }, H = m.t + m.b + rowH * rows.length;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label }, box);
    const sx = v => (v / max) * (W - m.l - m.r);
    el('line', { x1: m.l, x2: m.l, y1: m.t, y2: H - m.b, stroke: GRID, 'stroke-width': 1 }, svg);
    rows.forEach(([name, v, ours], i) => {
      const y = m.t + i * rowH + rowH / 2, w = Math.max(3, sx(v)), bh = Math.round(rowH * .56);
      el('text', { x: m.l - 10, y: y + font * .35, 'text-anchor': 'end', 'font-size': font, fill: ours ? INK : INK2,
                   'font-weight': ours ? 700 : 400, text: name }, svg);
      el('path', { d: `M${m.l},${y - bh / 2}h${w - 4}a4,4 0 0 1 4,4v${bh - 8}a4,4 0 0 1 -4,4h${-(w - 4)}z`, fill: ours ? ACC : GRAY }, svg);
      el('text', { x: m.l + w + 8, y: y + font * .35, 'font-size': font, fill: ours ? INK : INK2, 'font-weight': ours ? 700 : 400,
                   class: 'num', text: fmt(v) + unit }, svg);
    });
  }
  function table(box, head, rows, oursIdx, dirs) {
    const rank = dirs.map((d, j) => {
      if (!d) return {};
      const vals = rows.map(r => parseFloat(r[j])).filter(v => !isNaN(v));
      const sorted = [...new Set(vals)].sort((a, b) => d > 0 ? b - a : a - b);
      return { best: sorted[0], second: sorted[1] };
    });
    let h = '<table class="t"><thead><tr>' + head.map(x => `<th>${x}</th>`).join('') + '</tr></thead><tbody>';
    rows.forEach((r, i) => {
      h += `<tr class="${i === oursIdx ? 'ours' : ''}">` + r.map((c, j) => {
        const v = parseFloat(c), k = rank[j];
        const cls = [j ? 'num' : '', k.best === v ? 'best' : k.second === v ? 'second' : ''].join(' ').trim();
        return `<td class="${cls}">${c}</td>`;
      }).join('') + '</tr>';
    });
    box.innerHTML = h + '</tbody></table>';
  }
  const GEN = [['URDF-Anything+', '0.622', '0.626', '0.143', '0.197', '0.1940'], ['PAct', '0.632', '0.640', '0.093', '0.129', '0.0516'],
               ['MonoArt', '0.644', '0.648', '0.168', '0.225', '0.3667'], ['SINGAPO', '0.671', '0.674', '0.101', '0.124', '0.0129'],
               ['Articulate-Anything', '0.876', '0.883', '0.157', '0.190', '0.0118'], ['PWM-ArtGen', '1.095', '1.091', '0.266', '0.253', '0.0929'],
               ['PhysX-Omni', '1.119', '1.125', '0.204', '0.253', '0.0082'], ['PhysX-Anything', '1.255', '1.256', '0.238', '0.279', '0.0077'],
               ['RealMobility (ours)', '0.517', '0.525', '0.060', '0.072', '0.0041']];
  table($('#genTable'), ['Method', 'RS-dgIoU', 'AS-dgIoU', 'RS-dcDist', 'AS-dcDist', 'AOR'], GEN, 8, [0, -1, -1, -1, -1, -1]);
  hbars($('#genChart'), GEN.map((r, i) => [r[0].replace(' (ours)', ''), +r[1], i === 8]).sort((a, b) => a[1] - b[1]),
        { max: 1.3, fmt: v => v.toFixed(3), W: 520, labelW: 168, rowH: 40, font: 14, label: 'Rest-state dgIoU by method, lower is better' });
  const STUDY = [['Motion correctness', 'share judged correct', [87.7, 88.8, 86.1]],
                 ['Fidelity to the input', 'share of votes', [4.8, 18.3, 76.9]],
                 ['Texture quality', 'share of votes', [4.8, 15.5, 79.7]]];
  const AG = ['GPT-6 Astra + Codex', 'GPT-6 Astra + Articraft', 'RealMobility (ours)'];
  STUDY.forEach(([t, sub, vals]) => {
    const p = el('div', { class: 'panel' }, $('#study'));
    el('div', { class: 'ptitle', html: `${t} <span>${sub}</span>` }, p);
    const c = el('div', { class: 'chart' }, p);
    hbars(c, AG.map((n, i) => [n.replace('GPT-6 Astra + ', '').replace(' (ours)', ''), vals[i], i === 2]),
          { max: 100, fmt: v => v.toFixed(1), unit: '%', W: 400, labelW: 110, rowH: 38, font: 15, label: t });
  });
  hbars($('#learnChart'), [['PartNet-Mobility', .295], ['Articraft-10K', .171], ['RealMobility-117K', .452, 1]],
        { max: .5, fmt: v => v.toFixed(3), W: 600, labelW: 180, rowH: 40, font: 14.5, label: 'Rest-state gIoU by training data' });
  table($('#learnTable'), ['Training data', 'gIoU ↑', 'PC ↓', 'mIoU ↑', 'gIoU ↑<br><small>open</small>', 'PC ↓<br><small>open</small>', 'OC ↓<br><small>open</small>'],
        [['PartNet-Mobility', '0.295', '0.109', '0.464', '0.282', '0.166', '0.0071'],
         ['Articraft-10K', '0.171', '0.130', '0.390', '0.164', '0.199', '0.0076'],
         ['RealMobility-117K', '0.452', '0.071', '0.578', '0.439', '0.143', '0.0059']], 2, [0, 1, -1, 1, 1, -1, -1]);
  const sim = $('#simVideo');
  const autoPaused = new WeakSet();
  const io = new IntersectionObserver(es => es.forEach(e => {
    const v = e.target;
    if (e.isIntersecting) {
      if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src;
      if (v.paused && !v.dataset.userPaused) v.play().catch(() => {});
    } else if (!v.paused) { autoPaused.add(v); v.pause(); }
  }), { threshold: .35 });
  [sim, ...$$('video.autoplay')].filter(Boolean).forEach(v => {
    io.observe(v);
    v.addEventListener('pause', () => { if (autoPaused.has(v)) autoPaused.delete(v); else v.dataset.userPaused = 1; });
    v.addEventListener('play', () => delete v.dataset.userPaused);
  });
  const tocLinks = $$('.toc a[href^="#"]:not(.toc-brand)');
  const secs = tocLinks.map(a => document.getElementById(a.getAttribute('href').slice(1)));
  const mark = sec => tocLinks.forEach((a, i) => {
    const on = secs[i] === sec;
    a.classList.toggle('on', on);
    if (on && getComputedStyle($('#toc')).position === 'sticky') a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) mark(e.target); }),
                           { rootMargin: '-45% 0px -50% 0px' }).observe($('#top'));
  const spy = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) mark(e.target); }), { rootMargin: '-45% 0px -50% 0px' });
  secs.forEach(s => s && spy.observe(s));
  addEventListener('scroll', () => {
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) mark(secs[secs.length - 1]);
  }, { passive: true });
  $('#copyBib').onclick = e => {
    const txt = $('#bib').childNodes[0].textContent.trim();
    navigator.clipboard?.writeText(txt).then(() => { e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1400); });
  };
})();
