// Observer: the station as a spinning ring seen from above. Deck rows become
// concentric rings, corridors become ring corridors and spokes. Reads the sim;
// only pause, speed and "new station" change anything.

import { createSim, step, DAY, JOB_LABEL } from '../core/sim.js';
import { TYPES, WEARS, roomAt } from '../core/station.js';
import { hourOf } from '../core/ai.js';
import { cover } from '../core/policy.js';
import { STATION_TYPES, TYPE_NAMES, RATE } from '../core/rules.js';

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1;
let type = TYPE_NAMES.includes(params.get('type')) ? params.get('type') : 'ice';
let sim = createSim(seed, { type });

const SPEEDS = [1, 4, 15, 60, 240];
let speed = 1, paused = false, selected = null, selectedRoom = null, tab = 'log';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (id) => document.getElementById(id);
const canvas = $('ring'), ctx = canvas.getContext('2d');
const layer = document.createElement('canvas'), lctx = layer.getContext('2d');

// Module palette: glassy fills over the ring.
const HUE = {
  hab: '#c9926a', hydro: '#79b85f', ice: '#a9dcee', life: '#53bfb0', galley: '#e8b950', commons: '#cf86c3',
  med: '#ece6dc', dock: '#8b9bc4', eng: '#a9b0b6', store: '#a8875e', admin: '#7a9cf0', sealed: '#1b252b',
  mine: '#c48a5c', refinery: '#e57a52', workshop: '#6fa3bf', lab: '#bba8f0',
};
const ACT = {
  work:   { color: '#7fd19b', tag: 'working' },
  sleep:  { color: '#6f86d6', tag: 'asleep' },
  eat:    { color: '#f0c25e', tag: 'eating' },
  drink:  { color: '#9fd3e6', tag: 'drinking' },
  social: { color: '#d58be0', tag: 'socialising' },
  med:    { color: '#ef6f5f', tag: 'in the med bay' },
  home:   { color: '#b9c4c6', tag: 'off duty' },
  wander: { color: '#ffffff', tag: 'walking the ring' },
};

const living = () => sim.colonists.filter((c) => c.alive && !c.gone);
const fmt = (n) => Math.round(n).toLocaleString('en');
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const hhmm = (t) => `${String(hourOf(t)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
const hsh = (x, y, s) => (((x * 73856093) ^ (y * 19349663) ^ s) >>> 0) % 100;
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---------- ring geometry ----------
let cx = 0, cy = 0, Rout = 100, Rin = 40, rot = 0, cssW = 0, cssH = 0, dpr = 1;
const W = () => sim.station.W, H = () => sim.station.H;
const rAt = (y) => Rout - (y / H()) * (Rout - Rin);
const aAt = (x) => (x / W()) * Math.PI * 2 - Math.PI / 2;
function polar(x, y, r = rot) {
  const a = aAt(x) + r, rad = rAt(y);
  return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad];
}
function sector(g, x0, x1, y0, y1, gap = 0) {
  const r0 = rAt(y1) + gap, r1 = rAt(y0) - gap;
  const ga = gap / ((r0 + r1) / 2);
  const a0 = aAt(x0) + ga, a1 = aAt(x1) - ga;
  g.beginPath(); g.arc(cx, cy, r1, a0, a1); g.arc(cx, cy, Math.max(0, r0), a1, a0, true); g.closePath();
}
function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1; cssW = r.width; cssH = r.height;
  for (const c of [canvas, layer]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx = r.width / 2; cy = r.height / 2;
  Rout = Math.max(80, Math.min(r.width, r.height) / 2 - 46);
  Rin = Rout * 0.3;
  paintLayer();
}
window.addEventListener('resize', resize);

// ---------- the static ring (repainted when modules change) ----------
function tileAlpha(room, x, y) {
  const lx = x - room.x0, ly = y - room.y0, h = hsh(x, y, room.decor);
  switch (room.type) {
    case 'hab': return room.bunks.some((b) => b.x === x && b.y === y) ? 0.85 : 0.16;
    case 'hydro': return ly % 2 === 1 ? 0.55 + (h % 30) / 100 : 0.14;
    case 'ice': return h < 55 ? 0.5 + (h % 30) / 100 : 0.14;
    case 'life': return lx % 2 === 0 ? 0.7 : 0.14;
    case 'galley': case 'admin': return lx % 2 === 1 && ly % 2 === 1 ? 0.85 : 0.15;
    case 'commons': return h < 30 ? 0.8 : 0.15;
    case 'med': return (ly === 1 || ly === 3) && lx % 2 === 0 ? 0.75 : 0.12;
    case 'eng': return h < 40 ? 0.65 : 0.14;
    case 'store': return h < 62 ? 0.45 + (h % 25) / 100 : 0.13;
    case 'mine': return h < 50 ? 0.55 + (h % 30) / 100 : 0.14;
    case 'refinery': return ly % 2 === 0 && lx % 3 !== 1 ? 0.75 : 0.14;
    case 'workshop': return (lx + ly) % 2 === 0 ? 0.65 : 0.15;
    case 'lab': return lx % 2 === 1 ? 0.7 : 0.13;
    case 'dock': return 0.2;
    default: return 0.9;
  }
}
function paintLayer() {
  const g = lctx;
  g.clearRect(0, 0, cssW, cssH);
  // hull and hub
  g.fillStyle = '#0d161b'; g.beginPath(); g.arc(cx, cy, Rout + 10, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(159,211,230,.28)'; g.lineWidth = 1;
  g.beginPath(); g.arc(cx, cy, Rout + 10, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#0a1115'; g.beginPath(); g.arc(cx, cy, Rin - 4, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(cx, cy, Rin - 4, 0, Math.PI * 2); g.stroke();
  // corridors
  g.fillStyle = '#16232a';
  sector(g, 0, W(), 0, H()); g.fill();
  // modules, tile by tile
  const gap = Math.max(0.4, (Rout - Rin) / H() * 0.08);
  for (const room of sim.station.rooms) {
    for (let y = room.y0; y < room.y0 + room.h; y++) for (let x = room.x0; x < room.x0 + room.w; x++) {
      g.fillStyle = room.type === 'sealed' ? ((x + y) % 2 ? '#141d22' : '#18232a') : rgba(HUE[room.type], tileAlpha(room, x, y));
      sector(g, x, x + 1, y, y + 1, gap); g.fill();
    }
    if (room.type !== 'sealed') {
      g.strokeStyle = rgba(HUE[room.type], 0.75); g.lineWidth = 1;
      sector(g, room.x0, room.x0 + room.w, room.y0, room.y0 + room.h, 0.5); g.stroke();
    }
  }
  // deck letters on the first spoke
  g.fillStyle = 'rgba(214,228,230,.55)'; g.font = `500 ${Math.max(9, Math.round((Rout - Rin) / H() * 3))}px ${getComputedStyle(document.body).getPropertyValue('--mono')}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = 0; d < 6; d++) {
    const [x, y] = polar(0.5, 1 + d * 6 + 2.5, 0);
    g.fillText('ABCDEF'[d], x, y);
  }
  layerStamp = layerKey();
}
let layerStamp = '';
const layerKey = () => sim.station.rooms.map((r) => r.type).join('') + sim.seed;

// ---------- each frame ----------
const trails = new Map();
function draw(now) {
  ctx.clearRect(0, 0, cssW, cssH);
  // faint star field
  ctx.fillStyle = 'rgba(214,228,230,.25)';
  for (let i = 0; i < 60; i++) ctx.fillRect((hsh(i, 7, 91) / 100) * cssW, (hsh(i, 13, 37) / 100) * cssH, 1, 1);

  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(rot); ctx.translate(-cx, -cy);
  ctx.drawImage(layer, 0, 0, cssW, cssH);

  // failing modules pulse red
  const pulse = 0.55 + 0.45 * Math.sin(now / 320);
  for (const room of sim.station.rooms) {
    if (WEARS.includes(room.type) && room.condition < 450) {
      ctx.fillStyle = `rgba(239,111,95,${((1 - room.condition / 450) * 0.55 * pulse).toFixed(3)})`;
      sector(ctx, room.x0, room.x0 + room.w, room.y0, room.y0 + room.h); ctx.fill();
    }
    if (room === selectedRoom) {
      ctx.strokeStyle = '#e8c36a'; ctx.lineWidth = 2;
      sector(ctx, room.x0, room.x0 + room.w, room.y0, room.y0 + room.h, -1); ctx.stroke();
    }
  }
  ctx.restore();

  // the tender, tethered off the rim at its dock
  if (sim.ship) {
    const d = sim.station.rooms[sim.ship.dock];
    const [px, py] = polar(d.x0 + d.w / 2, -2.2);
    const [qx, qy] = polar(d.x0 + d.w / 2, 0);
    ctx.strokeStyle = 'rgba(159,211,230,.6)'; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(qx, qy); ctx.lineTo(px, py); ctx.stroke(); ctx.setLineDash([]);
    ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(py - cy, px - cx) + Math.PI / 2);
    ctx.fillStyle = '#c9d6e8'; ctx.fillRect(-14, -5, 28, 10);
    ctx.fillStyle = '#8b9bc4'; ctx.fillRect(-18, -3, 4, 6); ctx.fillRect(14, -3, 4, 6);
    ctx.restore();
    ctx.fillStyle = '#c9d6e8'; ctx.font = `500 12px ${getComputedStyle(document.body).getPropertyValue('--sans')}`;
    ctx.textAlign = 'center'; ctx.fillText(sim.ship.name, px, py + (py > cy ? 22 : -16));
  }

  // crew: points with short trails
  const tileR = (Rout - Rin) / H();
  const dot = Math.max(1.8, Math.min(tileR * 0.42, 4.2));
  for (const c of living()) {
    const [x, y] = polar(c.x + 0.5, c.y + 0.5);
    const t = trails.get(c.id) ?? [];
    if (!t.length || t[t.length - 1][0] !== c.x || t[t.length - 1][1] !== c.y) { t.push([c.x, c.y]); if (t.length > 5) t.shift(); trails.set(c.id, t); }
    const color = c.needs.health < 400 ? '#ef6f5f' : ACT[c.act ? c.act.type : 'home'].color;
    if (t.length > 1) {
      ctx.strokeStyle = rgba(color, 0.28); ctx.lineWidth = dot * 0.8; ctx.beginPath();
      for (let i = 1; i < t.length; i++) {
        if (Math.abs(t[i][0] - t[i - 1][0]) + Math.abs(t[i][1] - t[i - 1][1]) > 3) continue; // no streaks across the ring
        const [a, b] = polar(t[i - 1][0] + 0.5, t[i - 1][1] + 0.5), [p, q] = polar(t[i][0] + 0.5, t[i][1] + 0.5);
        ctx.moveTo(a, b); ctx.lineTo(p, q);
      }
      ctx.stroke();
    }
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, dot, 0, Math.PI * 2); ctx.fill();
  }
  if (selected && selected.alive && !selected.gone) {
    const [x, y] = polar(selected.x + 0.5, selected.y + 0.5);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, dot + 5, 0, Math.PI * 2); ctx.stroke();
    if (selected.act) {
      const [tx, ty] = polar(selected.act.tx + 0.5, selected.act.ty + 0.5);
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
    }
  }

  // hub: the station clock, which does not spin
  const night = hourOf(sim.tick) >= 22 || hourOf(sim.tick) < 6;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#7f939a'; ctx.font = `500 ${Math.round(Rin * 0.14)}px ${getComputedStyle(document.body).getPropertyValue('--mono')}`;
  ctx.fillText(`DAY ${Math.floor(sim.tick / DAY) + 1}`, cx, cy - Rin * 0.24);
  ctx.fillStyle = night ? '#9fb3e6' : '#d6e4e6'; ctx.font = `500 ${Math.round(Rin * 0.3)}px ${getComputedStyle(document.body).getPropertyValue('--mono')}`;
  ctx.fillText(hhmm(sim.tick), cx, cy + Rin * 0.04);
  ctx.fillStyle = '#7f939a'; ctx.font = `${Math.round(Rin * 0.12)}px ${getComputedStyle(document.body).getPropertyValue('--sans')}`;
  ctx.fillText(!living().length ? 'gone dark' : paused ? 'paused' : night ? 'night shift' : 'day shift', cx, cy + Rin * 0.32);
}

// ---------- picking ----------
function toTile(mx, my) {
  const dx = mx - cx, dy = my - cy, r = Math.hypot(dx, dy);
  let a = Math.atan2(dy, dx) - rot + Math.PI / 2;
  a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return { x: Math.floor((a / (Math.PI * 2)) * W()), y: Math.floor(((Rout - r) / (Rout - Rin)) * H()), r };
}
function personAt(mx, my) {
  let best = null, bd = 10;
  for (const c of living()) {
    const [x, y] = polar(c.x + 0.5, c.y + 0.5);
    const d = Math.hypot(x - mx, y - my);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
function local(e) { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
canvas.addEventListener('click', (e) => {
  const [mx, my] = local(e);
  const p = personAt(mx, my);
  if (p) { selected = p; selectedRoom = null; }
  else { const t = toTile(mx, my); selectedRoom = t.r <= Rout && t.r >= Rin ? roomAt(sim.station, t.x, t.y) : null; selected = null; }
  card(true);
});
canvas.addEventListener('mousemove', (e) => {
  const [mx, my] = local(e), tip = $('tip');
  const p = personAt(mx, my);
  const t = toTile(mx, my);
  const room = t.r <= Rout && t.r >= Rin ? roomAt(sim.station, t.x, t.y) : null;
  const text = p ? `${p.name} · ${ACT[p.act ? p.act.type : 'home'].tag}` : room && room.type !== 'sealed' ? room.name : '';
  if (!text) { tip.style.display = 'none'; return; }
  tip.textContent = text; tip.style.display = 'block';
  tip.style.left = `${Math.min(mx + 14, cssW - 200)}px`; tip.style.top = `${my + 12}px`;
});
canvas.addEventListener('mouseleave', () => { $('tip').style.display = 'none'; });

// ---------- left rail ----------
function gauge(label, v, max, coverDays, warnAt, badAt) {
  const p = Math.max(0, Math.min(100, (v / max) * 100));
  const cls = coverDays !== null && coverDays < badAt ? 'bad' : coverDays !== null && coverDays < warnAt ? 'warn' : '';
  const right = coverDays === null ? fmt(v) : `${fmt(v)} · ${coverDays.toFixed(1)}d`;
  return `<div class="gauge ${cls}"><span>${label}</span><div class="tr"><div class="fi" style="width:${p}%"></div></div><span class="v">${right}</span></div>`;
}
function leftRail() {
  const L = living(), st = sim.stocks, c = cover(st, L.length);
  $('seed').textContent = `seed ${seed}`;
  $('title').textContent = sim.station.name; $('kind').textContent = sim.T.label;
  const sells = Object.keys(sim.T.sell);
  $('cargo').innerHTML = sells.map((k) => `<div class="stat"><span>${{ he3: 'Helium-3', o2: 'Oxygen' }[k] ?? k[0].toUpperCase() + k.slice(1)}</span><b>${fmt(st[k])}</b></div>`).join('');
  $('gauges').innerHTML =
    gauge('Air', st.o2, sim.caps.o2, c.o2, 3, 1.5) + gauge('Water', st.water, sim.caps.water, c.water, 3, 1.5)
    + gauge('Food', st.food, sim.caps.food, c.food, 4, 2) + gauge('Parts', st.parts, sim.caps.parts, null)
    + gauge('Medicine', st.medicine, sim.caps.medicine, null);
  const pop = L.length || 1;
  const morale = L.reduce((a, x) => a + x.morale, 0) / pop / 10;
  $('people').innerHTML = `<div class="gauge"><span>Aboard</span><div class="tr"><div class="fi" style="width:${(L.length / 104) * 100}%"></div></div><span class="v">${L.length} / 104</span></div>`
    + `<div class="gauge ${morale < 35 ? 'bad' : morale < 50 ? 'warn' : ''}"><span>Morale</span><div class="tr"><div class="fi" style="width:${morale}%;background:${morale < 35 ? '' : '#e8c36a'}"></div></div><span class="v">${Math.round(morale)}%</span></div>`
    + `<div class="stat"><span>Deaths · left · arrived</span><b>${sim.counters.deaths} · ${sim.counters.left} · ${sim.counters.arrived}</b></div>`;
  const nextH = Math.max(0, Math.round((sim.nextShip - sim.tick) / 60));
  $('supply').innerHTML = `<div class="stat"><span>${sim.ship ? `The ${esc(sim.ship.name)}` : 'Next tender'}</span><b>${sim.ship ? 'unloading' : `${nextH} h`}</b></div>`
    + `<div class="stat"><span>Credits</span><b style="color:${sim.credits < 5000 ? 'var(--warn)' : ''}">${fmt(sim.credits)}</b></div>`
    + (sim.T.deposit ? `<div class="stat"><span>Seam left</span><b>${fmt(st.deposit)}</b></div>` : '');
}
function legends() {
  $('types').innerHTML = TYPE_NAMES.map((t) => `<button data-type="${t}" aria-pressed="${t === type}">${STATION_TYPES[t].label.replace(/ station$/, '').replace('Agricultural', 'Farm').replace('Fuel refinery', 'Refinery')}</button>`).join('');
  $('chips').innerHTML = Object.entries(TYPES).filter(([k]) => k !== 'sealed' && sim.station.byType[k].length)
    .map(([k, v]) => `<span><i style="background:${HUE[k]}"></i>${v.label}</span>`).join('');
  $('acts').innerHTML = Object.values(ACT).map((a) => `<span><i class="dot" style="background:${a.color}"></i>${a.tag}</span>`).join('');
}

// ---------- right rail ----------
// The log reads at any speed: events are tiered, minor ones fold into a
// per-day summary as the speed rises, and the log holds still while you read it.
const MINOR_TEXT = /cast off|Admin reassigned|arrived on the|Output is up|is coming in|rush order|back up|flowing again|recovering/;
const tierOf = (e) => (e.kind === 'death' ? 3 : e.kind === 'friend' || e.kind === 'rival' || e.kind === 'info' || MINOR_TEXT.test(e.text) ? 1 : 2);
const minorWord = (e) => (e.kind === 'friend' ? 'friendship' : /shouting/.test(e.text) ? 'argument' : e.kind === 'rival' ? 'rivalry'
  : /arrived on/.test(e.text) ? 'arrival' : /reassigned/.test(e.text) ? 'reassignment' : /cast off/.test(e.text) ? 'departure' : 'other event');
const plural = (w, n) => (n === 1 ? w : w === 'rivalry' ? 'rivalries' : `${w}s`);
const expanded = new Set();
let logSig = '', lastShownSeq = 0;
function logPane(force) {
  const box = $('log'), ev = sim.events;
  const newest = ev.length ? ev[ev.length - 1].seq : 0;
  if (!force && (box.matches(':hover') || box.scrollTop > 4)) {          // reading: hold still
    let n = 0; for (let i = ev.length - 1; i >= 0 && ev[i].seq > lastShownSeq; i--) n++;
    pill(n); return;
  }
  const sig = `${newest}:${speed}:${[...expanded].join(',')}`;
  if (sig === logSig && !force) return;
  logSig = sig; lastShownSeq = newest; pill(0);
  const minTier = speed <= 2 ? 1 : 2, maxLines = speed >= 4 ? 4 : Infinity;
  const days = new Map();
  for (let i = ev.length - 1; i >= 0 && days.size < 40; i--) {
    const d = Math.floor(ev[i].t / DAY) + 1;
    if (!days.has(d)) days.set(d, []);
    days.get(d).push(ev[i]);
  }
  let html = '';
  for (const [d, list] of days) {
    const open = expanded.has(d);
    const shown = open ? list : list.filter((e) => tierOf(e) >= minTier)
      .sort((a, b) => tierOf(b) - tierOf(a) || b.seq - a.seq).slice(0, maxLines).sort((a, b) => b.seq - a.seq);
    const hidden = list.filter((e) => !shown.includes(e));
    html += `<div class="day">DAY ${d}</div>`;
    for (const e of shown) html += `<div class="ev k-${e.kind}${tierOf(e) === 3 ? ' major' : ''}"><span class="t">${hhmm(e.t)}</span><span>${esc(e.text)}</span></div>`;
    if (hidden.length) {
      const counts = new Map();
      for (const e of hidden) { const w = tierOf(e) === 1 ? minorWord(e) : 'other event'; counts.set(w, (counts.get(w) ?? 0) + 1); }
      const words = [...counts].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${n} ${plural(w, n)}`).join(' · ');
      html += `<button class="more" data-day="${d}">${words}<span>show</span></button>`;
    } else if (open) html += `<button class="more" data-day="${d}">Fold this day<span>hide</span></button>`;
  }
  box.innerHTML = html;
}
function pill(n) {
  const p = $('newpill');
  p.classList.toggle('hidden', !n || tab !== 'log');
  if (n) p.textContent = `${n} new ↑`;
}
$('log').addEventListener('click', (e) => {
  const b = e.target.closest('.more'); if (!b) return;
  const d = Number(b.dataset.day);
  if (expanded.has(d)) expanded.delete(d); else expanded.add(d);
  logPane(true);
});
$('newpill').addEventListener('click', () => { $('log').scrollTop = 0; logPane(true); });

// Headlines: major events show over the ring for a few real seconds.
const banners = [];
let seenSeq = sim.eventSeq ?? 0, bannerUntil = 0, pauseMajor = false;
try { pauseMajor = localStorage.getItem('bb-pause-major') === '1'; } catch { /* storage unavailable */ }
function scanEvents() {
  let major = false;
  const ev = sim.events;
  for (let i = ev.length - 1; i >= 0 && ev[i].seq > seenSeq; i--) {
    if (tierOf(ev[i]) === 3) { banners.unshift({ e: ev[i], at: performance.now() }); major = true; }
  }
  seenSeq = sim.eventSeq ?? 0;
  if (banners.length > 3) banners.splice(0, banners.length - 3); // keep only the latest few
  return major;
}
function banner(now) {
  const b = $('banner');
  placeBanner(b);
  if (now < bannerUntil) return;
  while (banners.length && now - banners[0].at > 8000) banners.shift(); // stale: the sim has moved on
  const e = banners.shift()?.e;
  if (!e) { b.classList.remove('on'); return; }
  b.innerHTML = `<small>DAY ${Math.floor(e.t / DAY) + 1} · ${hhmm(e.t)}${banners.length ? ` · ${banners.length} more` : ''}</small>${esc(e.text)}`;
  b.classList.add('on');
  bannerUntil = now + (banners.length ? 2600 : 4200);
}
// Keep the banner clear of the inspector card: centre it in the space left of the card.
function placeBanner(b) {
  const box = $('card');
  const pane = $('centre').getBoundingClientRect();
  if (box.classList.contains('hidden')) { b.style.left = '50%'; b.style.maxWidth = ''; return; }
  const free = box.getBoundingClientRect().left - pane.left - 24;
  b.style.left = `${Math.max(12, free / 2 + 12)}px`;
  b.style.maxWidth = `${Math.max(180, free - 8)}px`;
}

function setPauseMajor(on) {
  pauseMajor = on; $('pausemajor').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('bb-pause-major', on ? '1' : '0'); } catch { /* storage unavailable */ }
}

function crewPane() {
  const groups = {};
  for (const c of living()) (groups[c.job] ??= []).push(c);
  const order = ['life', 'ice', 'mine', 'refinery', 'workshop', 'lab', 'hydro', 'eng', 'galley', 'med', 'dock', 'store', 'admin', 'none'];
  $('crew').innerHTML = order.filter((j) => groups[j]).map((j) => {
    const list = groups[j].sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
    return `<h4><span>${JOB_LABEL[j]}s</span><span>${list.length}</span></h4>` + list.map((c) => {
      const a = ACT[c.act ? c.act.type : 'home'], unwell = c.needs.health < 400;
      return `<button data-id="${c.id}"><span><span class="d" style="background:${unwell ? '#ef6f5f' : a.color}"></span>${esc(c.name)}</span><small>${unwell ? 'unwell' : a.tag}</small></button>`;
    }).join('');
  }).join('');
}
function booksPane() {
  const cond = (t) => sim.station.byType[t].reduce((a, r) => a + r.condition, 0) / sim.station.byType[t].length;
  const row = (l, v) => `<div class="mini"><span>${l}</span><div class="tr"><div class="fi" style="width:${v / 10}%;background:${v < 450 ? '#ef6f5f' : '#53bfb0'}"></div></div><span>${Math.round(v / 10)}%</span></div>`;
  const ins = Object.entries(sim.ledger.in), outs = Object.entries(sim.ledger.out);
  $('books').innerHTML = `<h4 class="sec" style="margin-top:12px">Module condition</h4>`
    + WEARS.filter((t) => sim.station.byType[t].length).map((t) => row(TYPES[t].label, cond(t))).join('')
    + (sim.rationing ? '<p style="color:var(--warn)">Hydroponics on water rationing</p>' : '')
    + `<h4 class="sec" style="margin-top:16px">Money in</h4>` + ins.map(([k, v]) => `<div class="ledger"><span>${esc(k)}</span><span>${fmt(v)}</span></div>`).join('')
    + `<h4 class="sec" style="margin-top:12px">Money out</h4>` + outs.map(([k, v]) => `<div class="ledger"><span>${esc(k)}</span><span>${fmt(v)}</span></div>`).join('')
    + `<p class="dim" style="font-size:12px;margin-top:12px">Untracked money: ${sim.ledger.untracked} cr. Money can only enter or leave through a named cause, so this should always read 0.</p>`;
}
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  setTab(b.dataset.tab);
});
function setTab(t) {
  tab = t;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === t));
  for (const p of ['log', 'crew', 'books']) $(p).classList.toggle('hidden', p !== t);
  pill(0);
  if (t === 'log') { logSig = ''; logPane(true); } else if (t === 'crew') crewPane(); else booksPane();
}
$('crew').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button[data-id]'); if (!b) return;
  selected = sim.colonists[Number(b.dataset.id)]; selectedRoom = null; card(true);
});

// ---------- inspector card ----------
function mini(label, v, color) {
  const p = Math.max(0, Math.min(100, Math.round(v / 10)));
  return `<div class="mini"><span class="dim">${label}</span><div class="tr"><div class="fi" style="width:${p}%;background:${p < 25 ? '#ef6f5f' : color}"></div></div><span>${p}%</span></div>`;
}
function card(force) {
  const box = $('card');
  if (!selected && !selectedRoom) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (!force && box.matches(':hover')) return;
  const close = '<button class="close" aria-label="Close">×</button>';
  if (selectedRoom) {
    const r = selectedRoom;
    const here = living().filter((c) => c.act && c.act.room === r.id && !c.moving);
    const crew = living().filter((c) => c.jobRoom === r.id);
    box.innerHTML = `${close}<h2>${esc(r.name)}</h2><p class="dim">Deck ${'ABCDEF'[r.r]} · ${TYPES[r.type].label}</p>
      ${WEARS.includes(r.type) ? mini('Condition', r.condition, '#53bfb0') : ''}
      <h3>Here now (${here.length})</h3><p>${here.map((c) => `<a href="#" data-id="${c.id}">${esc(c.first)}</a> <span class="dim">${ACT[c.act.type].tag}</span>`).join(', ') || '<span class="dim">nobody</span>'}</p>
      ${crew.length ? `<h3>Crew assigned (${crew.length})</h3><p>${crew.map((c) => `<a href="#" data-id="${c.id}">${esc(c.name)}</a>`).join(', ')}</p>` : ''}`;
    return;
  }
  const c = selected, a = c.act;
  const sh = c.job === 'none' ? 'no shift' : `${String(c.shift).padStart(2, '0')}:00–${String((c.shift + 8) % 24).padStart(2, '0')}:00`;
  const names = (ids) => ids.map((id) => `<a href="#" data-id="${id}">${esc(sim.colonists[id].name)}</a>`).join(', ');
  const status = !c.alive ? '<p style="color:var(--bad)">Deceased</p>' : c.gone ? '<p style="color:var(--warn)">Left the station</p>' : '';
  box.innerHTML = `${close}<h2>${esc(c.name)}</h2>
    <p class="dim">${c.age} · ${JOB_LABEL[c.job]} · ${sh}<br>Bunk in ${esc(sim.station.rooms[c.home].name)}</p>${status}
    ${a && c.alive && !c.gone ? `<h3>Now ${ACT[a.type].tag}${c.moving ? ', on the way' : ''}</h3><p class="why">Because ${esc(a.reason)}.</p>
    <h3>Weighing</h3>${c.options.map((o, i) => `<div class="opt${i === 0 ? ' win' : ''}"><span>${ACT[o.type].tag}</span><span>${o.score.toFixed(2)}</span></div>`).join('')}` : ''}
    <h3>Needs</h3>${mini('Fullness', c.needs.full, '#9fd3e6')}${mini('Hydration', c.needs.hyd, '#9fd3e6')}${mini('Energy', c.needs.energy, '#9fd3e6')}${mini('Social', c.needs.social, '#9fd3e6')}${mini('Health', c.needs.health, '#9fd3e6')}${mini('Morale', c.morale, '#e8c36a')}
    <h3>Temperament</h3>${mini('Curious', c.p.o * 10, '#d58be0')}${mini('Diligent', c.p.c * 10, '#d58be0')}${mini('Outgoing', c.p.e * 10, '#d58be0')}${mini('Agreeable', c.p.a * 10, '#d58be0')}${mini('Anxious', c.p.n * 10, '#d58be0')}
    <h3>Friends (${c.friends.length})</h3><p>${names(c.friends) || '<span class="dim">none yet</span>'}</p>
    <h3>Rivals (${c.rivals.length})</h3><p>${names(c.rivals) || '<span class="dim">none</span>'}</p>
    <h3>Remembers</h3>${c.memory.map((m) => `<p><span class="dim">Day ${Math.floor(m.t / DAY) + 1}</span> ${esc(m.text)}</p>`).join('') || '<p class="dim">nothing notable yet</p>'}`;
}
$('card').addEventListener('click', (e) => {
  if (e.target.closest('.close')) { selected = null; selectedRoom = null; card(true); return; }
  const l = e.target.closest('a[data-id]');
  if (l) { e.preventDefault(); selected = sim.colonists[Number(l.dataset.id)]; selectedRoom = null; card(true); }
});

// ---------- controls ----------
function setSpeed(s) {
  speed = s;
  for (const b of document.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === s));
}
function setPaused(p) { paused = p; $('play').textContent = p ? 'Play' : 'Pause'; $('play').setAttribute('aria-pressed', String(p)); }
$('time').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'play') setPaused(!paused);
  else if (b.id === 'pausemajor') setPauseMajor(!pauseMajor);
  else if (b.id === 'newseed') newStation();
  else if (b.dataset.type) return;
  else if (b.dataset.speed) setSpeed(Number(b.dataset.speed));
});
$('types').addEventListener('click', (e) => {
  const b = e.target.closest('[data-type]'); if (!b) return;
  type = b.dataset.type; newStation(seed);
});
function newStation(keepSeed) {
  seed = keepSeed ?? 1 + Math.floor(Math.random() * 99999); sim = createSim(seed, { type });
  selected = null; selectedRoom = null; logSig = ''; trails.clear();
  expanded.clear(); banners.length = 0; seenSeq = sim.eventSeq ?? 0; lastShownSeq = 0;
  try { history.replaceState(null, '', `?type=${type}&seed=${seed}`); } catch { /* sandboxed frame */ }
  legends(); paintLayer(); card(true);
}
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.code === 'Space' && !e.target.closest('button')) { setPaused(!paused); e.preventDefault(); }
  else if (['1', '2', '3', '4', '5'].includes(e.key)) setSpeed(Number(e.key));
  else if (e.key === 'b' || e.key === 'B') setTab(tab === 'books' ? 'log' : 'books');
  else if (e.key === 'Escape') { selected = null; selectedRoom = null; card(true); }
});

// ---------- loop ----------
let lastUi = 0, lastFrame = 0, lastLayer = 0;
function frame(now) {
  const dt = Math.min(100, now - (lastFrame || now)); lastFrame = now;
  if (!paused) {
    for (let i = 0; i < SPEEDS[speed - 1]; i++) {
      step(sim);
      if ((sim.eventSeq ?? 0) !== seenSeq && scanEvents() && pauseMajor) { setPaused(true); break; }
    }
    if (!reduceMotion) rot += dt * 0.00005;
  }
  banner(now);
  if (now - lastLayer > 1000 || layerStamp !== layerKey()) { lastLayer = now; paintLayer(); }
  draw(now);
  if (now - lastUi > 300) {
    lastUi = now; leftRail();
    if (tab === 'log') logPane(); else if (tab === 'crew' && !$('crew').matches(':hover')) crewPane(); else if (tab === 'books') booksPane();
    card(false);
  }
  requestAnimationFrame(frame);
}
legends(); resize(); leftRail(); logPane(true); setPauseMajor(pauseMajor);
requestAnimationFrame(frame);
document.fonts?.ready.then(() => paintLayer());
