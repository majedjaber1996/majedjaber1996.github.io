/* =========================================================
   motion.js — scroll-driven and graph animations.
   Every function is safe to call when its markup is absent
   and does nothing visible under prefers-reduced-motion.
   ========================================================= */

const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const SVG_NS = 'http://www.w3.org/2000/svg';

const clamp = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));

/* ---------- hero: interactive node-link network on a canvas ---------- */
export function initHeroNetwork() {
  const hero = document.getElementById('hero');
  if (!hero || hero.querySelector('.hero-net')) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'hero-net';
  canvas.setAttribute('aria-hidden', 'true');
  hero.prepend(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const mouse = { x: -9999, y: -9999 };
  let nodes = [];
  let w = 0;
  let h = 0;
  let color = '#34d399';
  let frame = 0;
  let raf = 0;
  let visible = true;

  const readColor = () => {
    color = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || color;
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = hero.clientWidth;
    h = hero.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.round(clamp((w * h) / 15000, 24, 90));
    nodes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.35,
      vy: (Math.random() - 0.5) * 0.35,
      r: 1.2 + Math.random() * 1.8
    }));
  };

  const LINK = 135;
  const MOUSE = 190;

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    if (++frame % 90 === 1) readColor();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    for (const n of nodes) {
      if (!prefersReduced) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;

        // gentle pull towards the cursor
        const dx = mouse.x - n.x;
        const dy = mouse.y - n.y;
        const d = Math.hypot(dx, dy);
        if (d < MOUSE && d > 1) {
          n.x += (dx / d) * 0.35;
          n.y += (dy / d) * 0.35;
        }
      }
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.lineWidth = 1;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > LINK) continue;
        ctx.globalAlpha = (1 - d / LINK) * 0.32;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      const m = Math.hypot(a.x - mouse.x, a.y - mouse.y);
      if (m < MOUSE) {
        ctx.globalAlpha = (1 - m / MOUSE) * 0.6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(mouse.x, mouse.y);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };

  const loop = () => {
    raf = 0;
    if (!visible) return;
    draw();
    raf = requestAnimationFrame(loop);
  };

  hero.addEventListener('pointermove', (e) => {
    const rect = hero.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
  }, { passive: true });
  hero.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); if (prefersReduced) draw(); }, 150);
  });

  // only animate while the hero is on screen
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf && !prefersReduced) raf = requestAnimationFrame(loop);
    }).observe(hero);
  }

  readColor();
  resize();
  if (prefersReduced) draw();
  else raf = requestAnimationFrame(loop);
}

/* ---------- skills: node-link graph drawn as it scrolls into view ----------
   Two layouts, picked from the container width so nothing is ever clipped
   and no scrollbar is needed:
     wide   — hub in the middle, skill areas in the corners, tools fanned out
     narrow — hub on top, each skill area a branch with its tools listed below
   The viewBox is computed from the real node + label extents. */
export function initSkillGraph(groups = []) {
  const host = document.getElementById('skillGraph');
  if (!host || !groups.length) return;

  const data = groups.slice(0, 4).map((g) => ({ name: g.group, items: Array.from(new Set(g.items || [])) }));
  const WIDE_MIN = 760;
  const CHAR = 7.4; // rough px per label character at 13.5px
  let mode = '';
  let drawn = prefersReduced || !('IntersectionObserver' in window);

  const el = (name, attrs = {}, parent) => {
    const node = document.createElementNS(SVG_NS, name);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
    parent?.appendChild(node);
    return node;
  };

  function build(nextMode) {
    const narrow = nextMode === 'narrow';
    const svg = el('svg', { role: 'img', 'aria-label': 'Graph of skill areas and the tools in each' });
    const edges = el('g', { class: 'sg-edges' }, svg);
    const nodesLayer = el('g', { class: 'sg-nodes' }, svg);
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const grow = (x0, y0, x1 = x0, y1 = y0) => {
      box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0);
      box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1);
    };

    const line = (x1, y1, x2, y2, cls, delay) => {
      const l = el('line', { x1, y1, x2, y2, class: cls, pathLength: 1 }, edges);
      l.style.setProperty('--d', `${delay}ms`);
    };

    const addLabel = (parent, text, x, y, anchor, cls) => {
      const t = el('text', { class: cls, x, y, 'text-anchor': anchor }, parent);
      t.textContent = text;
      return t;
    };

    const skillNode = (cluster, gi, name, px, py, side, delay, i) => {
      const node = el('g', { class: `sg-node sg-skill g${gi}`, transform: `translate(${px.toFixed(1)} ${py.toFixed(1)})` }, cluster);
      node.style.setProperty('--d', `${delay + 200}ms`);
      const inner = el('g', { class: 'sg-float' }, node);
      inner.style.setProperty('--f', `${(i % 5) * 0.45}s`);
      el('circle', { r: 5.5, class: 'sg-dot' }, inner);

      const w = name.length * CHAR;
      if (side === 'right') { addLabel(inner, name, 12, 4, 'start', 'sg-label'); grow(px - 6, py - 8, px + 12 + w, py + 8); }
      else if (side === 'left') { addLabel(inner, name, -12, 4, 'end', 'sg-label'); grow(px - 12 - w, py - 8, px + 6, py + 8); }
      else if (side === 'below') { addLabel(inner, name, 0, 24, 'middle', 'sg-label'); grow(px - w / 2, py - 6, px + w / 2, py + 30); }
      else { addLabel(inner, name, 0, -14, 'middle', 'sg-label'); grow(px - w / 2, py - 24, px + w / 2, py + 6); }
    };

    const groupNode = (cluster, gi, g, gx, gy, delay, titleSpec) => {
      const gnode = el('g', { class: `sg-node sg-group g${gi}`, transform: `translate(${gx} ${gy})` }, cluster);
      gnode.style.setProperty('--d', `${delay}ms`);
      el('circle', { r: 34, class: 'sg-halo' }, gnode);
      el('circle', { r: 24, class: 'sg-dot' }, gnode);
      const count = el('text', { class: 'sg-count', 'text-anchor': 'middle', dy: '.35em' }, gnode);
      count.textContent = String(g.items.length);
      const title = el('text', { class: 'sg-group-text', 'text-anchor': titleSpec.anchor, x: titleSpec.x, y: titleSpec.y }, gnode);
      title.textContent = g.name;
      const tw = g.name.length * 8.4;
      const tx = gx + titleSpec.x;
      const ty = gy + titleSpec.y;
      const x0 = titleSpec.anchor === 'start' ? tx : titleSpec.anchor === 'end' ? tx - tw : tx - tw / 2;
      grow(x0, ty - 16, x0 + tw, ty + 6);
      grow(gx - 34, gy - 34, gx + 34, gy + 34);
    };

    const hubNode = (x, y) => {
      const hub = el('g', { class: 'sg-node sg-hub', transform: `translate(${x} ${y})` }, nodesLayer);
      el('circle', { r: 46, class: 'sg-halo' }, hub);
      el('circle', { r: 34, class: 'sg-dot' }, hub);
      const t = el('text', { class: 'sg-hub-text', 'text-anchor': 'middle', dy: '.35em' }, hub);
      t.textContent = 'Skills';
      grow(x - 46, y - 46, x + 46, y + 46);
    };

    const clusters = [];

    if (!narrow) {
      const offsets = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
      hubNode(0, 0);

      data.forEach((g, gi) => {
        const [sx, sy] = offsets[gi];
        const gx = sx * 300;
        const gy = sy * 175;
        const base = gi * 380;
        line(0, 0, gx, gy, `sg-edge sg-edge-hub g${gi}`, base);

        const cluster = el('g', { class: `sg-cluster g${gi}` }, nodesLayer);
        clusters.push(cluster);

        const outward = Math.atan2(sy, sx);
        const spread = Math.min(Math.PI * 0.95, 0.38 * g.items.length + 0.7);
        const radius = 88 + g.items.length * 5;

        g.items.forEach((name, i) => {
          const t = g.items.length === 1 ? 0 : i / (g.items.length - 1) - 0.5;
          const angle = outward + t * spread;
          const px = gx + Math.cos(angle) * radius;
          const py = gy + Math.sin(angle) * radius;
          const delay = base + 260 + i * 70;
          line(gx, gy, px, py, `sg-edge g${gi}`, delay);
          const cos = Math.cos(angle);
          const side = cos > 0.25 ? 'right' : cos < -0.25 ? 'left' : Math.sin(angle) > 0 ? 'below' : 'above';
          skillNode(cluster, gi, name, px, py, side, delay, i);
        });

        groupNode(cluster, gi, g, gx, gy, base + 120, { anchor: 'middle', x: 0, y: sy < 0 ? -46 : 56 });
      });
    } else {
      let y = 0;
      hubNode(0, y);
      y += 110;

      data.forEach((g, gi) => {
        const base = gi * 380;
        const gy = y;
        line(0, 0, 0, gy, `sg-edge sg-edge-hub g${gi}`, base);

        const cluster = el('g', { class: `sg-cluster g${gi}` }, nodesLayer);
        clusters.push(cluster);

        g.items.forEach((name, i) => {
          const px = 96;
          const py = gy + 44 + i * 30;
          const delay = base + 260 + i * 70;
          line(0, gy, px, py, `sg-edge g${gi}`, delay);
          skillNode(cluster, gi, name, px, py, 'right', delay, i);
        });

        groupNode(cluster, gi, g, 0, gy, base + 120, { anchor: 'start', x: 44, y: -2 });
        y = gy + 44 + g.items.length * 30 + 50;
      });
    }

    const pad = 18;
    svg.setAttribute('viewBox', `${box.x0 - pad} ${box.y0 - pad} ${box.x1 - box.x0 + pad * 2} ${box.y1 - box.y0 + pad * 2}`);
    svg.classList.add(narrow ? 'sg-narrow' : 'sg-wide');

    host.textContent = '';
    host.classList.remove('has-focus');
    delete host.dataset.focus;
    host.appendChild(svg);

    clusters.forEach((cluster, gi) => {
      cluster.addEventListener('pointerenter', () => {
        host.classList.add('has-focus');
        host.dataset.focus = String(gi);
        cluster.classList.add('is-focus');
      });
      cluster.addEventListener('pointerleave', () => {
        host.classList.remove('has-focus');
        delete host.dataset.focus;
        cluster.classList.remove('is-focus');
      });
    });
  }

  function layout() {
    const next = host.clientWidth >= WIDE_MIN ? 'wide' : 'narrow';
    if (next === mode) return;
    mode = next;
    build(mode);
    if (drawn) host.classList.add('is-drawn');
  }

  layout();

  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(host);
  else window.addEventListener('resize', layout);

  if (drawn) { host.classList.add('is-drawn'); return; }
  const io = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    drawn = true;
    host.classList.add('is-drawn');
    io.disconnect();
  }, { threshold: 0.15 });
  io.observe(host);
}

/* ---------- one rAF-throttled scroll loop: parallax + timeline progress ---------- */
export function initScrollEffects() {
  if (prefersReduced) {
    document.querySelectorAll('.timeline-dot').forEach((d) => d.classList.add('is-passed'));
    document.querySelectorAll('.timeline').forEach((t) => t.style.setProperty('--p', '1'));
    return;
  }

  const parallax = Array.from(document.querySelectorAll('[data-parallax]'));
  const timelines = Array.from(document.querySelectorAll('.timeline'));
  const dots = timelines.map((t) => Array.from(t.querySelectorAll('.timeline-dot')));
  const hero = document.getElementById('hero');
  let frame = 0;

  const update = () => {
    frame = 0;
    const vh = window.innerHeight;

    parallax.forEach((node) => {
      const rect = node.parentElement.getBoundingClientRect();
      if (rect.bottom < -200 || rect.top > vh + 200) return;
      const speed = Number(node.dataset.parallax) || 0;
      node.style.transform = `translate3d(0, ${(rect.top + rect.height / 2 - vh / 2) * -speed}px, 0)`;
    });

    if (hero) {
      const p = clamp(window.scrollY / (hero.offsetHeight * 0.9));
      hero.style.setProperty('--hero-fade', String(1 - p * 0.65));
    }

    timelines.forEach((tl, i) => {
      const rect = tl.getBoundingClientRect();
      const mark = vh * 0.6;
      tl.style.setProperty('--p', clamp((mark - rect.top) / rect.height).toFixed(3));
      dots[i].forEach((dot) => {
        dot.classList.toggle('is-passed', dot.getBoundingClientRect().top < mark);
      });
    });
  };

  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
  window.addEventListener('resize', () => { if (!frame) frame = requestAnimationFrame(update); });
  update();
}

/* ---------- cursor-following glow on cards ---------- */
export function initCardGlow() {
  if (!finePointer || prefersReduced) return;
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest?.('.card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    card.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, { passive: true });
}
