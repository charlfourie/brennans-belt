// Observer view: watch the station run. Reads the sim, never changes it
// (apart from pausing, speed and starting a new seed).

import { createSim, step, DAY, JOB_LABEL } from '../core/sim.js';
import { TYPES, WEARS, roomAt } from '../core/station.js';
import { hourOf } from '../core/ai.js';

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1;
let sim = createSim(seed);

const SPEEDS = [1, 4, 15, 60];
let speed = 1, paused = false, selected = null, selectedRoom = null;

const $ = (id) => document.getElementById(id);
const canvas = $('map'), ctx = canvas.getContext('2d');
const ACT = {
  work:   { color: '#8fcf8a', tag: 'working' },
  sleep:  { color: '#5a78b8', tag: 'asleep' },
  eat:    { color: '#e0b35a', tag: 'eating' },
  drink:  { color: '#d9c27a', tag: 'drinking' },
  social: { color: '#c48ae0', tag: 'socialising' },
  med:    { color: '#e0705f', tag: 'med bay' },
  home:   { color: '#c9bfae', tag: 'off duty' },
  wander: { color: '#f0ebe0', tag: 'wandering' },
};
const NEED_COLOR = '#7ea6e0';

// ---------- helpers ----------
const living = () => sim.colonists.filter((c) => c.alive && !c.gone);
const clock = (t) => `Day ${Math.floor(t / DAY) + 1}  ${String(hourOf(t)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
const fmt = (n) => Math.round(n).toLocaleString('en');
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const hsh = (x, y, s) => (((x * 73856093) ^ (y * 19349663) ^ s) >>> 0) % 100;
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, ((n >> 16) & 255) * f), g = Math.min(255, ((n >> 8) & 255) * f), b = Math.min(255, (n & 255) * f);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

// ---------- layout ----------
let ts = 10, ox = 0, oy = 0;
function resize() {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = r.width * dpr; canvas.height = r.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { W, H } = sim.station;
  ts = Math.max(4, Math.floor(Math.min((r.width - 24) / W, (r.height - 24) / H)));
  ox = Math.floor((r.width - W * ts) / 2); oy = Math.floor((r.height - H * ts) / 2);
}
window.addEventListener('resize', resize);

// ---------- drawing ----------
function tileColor(room, x, y) {
  const lx = x - room.x0, ly = y - room.y0, h = hsh(x, y, room.decor);
  const base = TYPES[room.type].color;
  const floor = shade(base, 0.38);
  switch (room.type) {
    case 'hab': return room.bunks.some((b) => b.x === x && b.y === y) ? shade(base, 0.95 + (h % 10) / 50) : floor;
    case 'hydro': return ly % 2 === 1 ? shade(base, 0.8 + (h % 30) / 60) : floor;
    case 'ice': return h < 55 ? shade(base, 0.75 + (h % 20) / 40) : floor;
    case 'life': return lx % 2 === 0 ? shade(base, 0.9) : floor;
    case 'galley': return lx % 2 === 1 && ly % 2 === 1 ? shade(base, 0.95) : floor;
    case 'commons': return h < 30 ? shade(base, 0.9 + (h % 10) / 30) : floor;
    case 'med': if (lx === 3 && ly === 2) return '#c8564a'; return (ly === 1 || ly === 3) && lx % 2 === 0 ? shade(base, 0.85) : shade(base, 0.32);
    case 'dock': {
      const s = sim.ship && sim.ship.dock === room.id;
      return s && lx >= 1 && lx <= 5 && ly >= 1 && ly <= 3 ? (lx === 1 || ly === 2 ? '#a9b4c8' : '#7d8aa3') : floor;
    }
    case 'eng': return h < 40 ? shade(base, 0.85 + (h % 10) / 30) : floor;
    case 'store': return h < 62 ? shade(base, 0.8 + (h % 25) / 50) : floor;
    case 'admin': return lx % 2 === 1 && ly % 2 === 1 ? shade(base, 0.95) : floor;
    default: return (lx + ly) % 2 === 0 ? '#2b2e35' : '#24262c';
  }
}

function draw(now) {
  const r = canvas.getBoundingClientRect();
  ctx.fillStyle = '#15171c'; ctx.fillRect(0, 0, r.width, r.height);
  const { W, H } = sim.station;
  const g = ts > 6 ? 1 : 0;
  // hull and corridors
  ctx.fillStyle = '#0d0f12'; ctx.fillRect(ox - 4, oy - 4, W * ts + 8, H * ts + 8);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const room = roomAt(sim.station, x, y);
    ctx.fillStyle = room ? tileColor(room, x, y) : '#22252c';
    ctx.fillRect(ox + x * ts, oy + y * ts, ts - g, ts - g);
  }
  // wear: modules glow red as they fail
  const pulse = 0.6 + 0.4 * Math.sin(now / 300);
  for (const room of sim.station.rooms) {
    if (WEARS.includes(room.type) && room.condition < 450) {
      ctx.fillStyle = `rgba(224,80,60,${((1 - room.condition / 450) * 0.45 * pulse).toFixed(3)})`;
      ctx.fillRect(ox + room.x0 * ts, oy + room.y0 * ts, room.w * ts, room.h * ts);
    }
    if (room === selectedRoom) {
      ctx.strokeStyle = '#e0b35a'; ctx.lineWidth = 2;
      ctx.strokeRect(ox + room.x0 * ts - 1, oy + room.y0 * ts - 1, room.w * ts + 1, room.h * ts + 1);
    }
  }
  // people
  const s = Math.max(3, Math.round(ts * 0.62)), off = Math.floor((ts - g - s) / 2);
  for (const c of living()) {
    const a = c.act ? ACT[c.act.type] : ACT.home;
    ctx.fillStyle = '#0d0f12';
    ctx.fillRect(ox + c.x * ts + off - 1, oy + c.y * ts + off - 1, s + 2, s + 2);
    ctx.fillStyle = c.needs.health < 400 ? '#e0705f' : a.color;
    ctx.fillRect(ox + c.x * ts + off, oy + c.y * ts + off, s, s);
  }
  if (selected && selected.alive && !selected.gone) {
    const c = selected;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
    ctx.strokeRect(ox + c.x * ts + off - 3, oy + c.y * ts + off - 3, s + 6, s + 6);
    if (c.act) {
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(ox + c.x * ts + ts / 2, oy + c.y * ts + ts / 2);
      ctx.lineTo(ox + c.act.tx * ts + ts / 2, oy + c.act.ty * ts + ts / 2);
      ctx.stroke(); ctx.setLineDash([]);
    }
  }
}

// ---------- panels ----------
function topBar() {
  const L = living(), st = sim.stocks, pop = L.length || 1;
  const morale = Math.round(L.reduce((a, c) => a + c.morale, 0) / pop / 10);
  const cls = (v, warn, bad) => (v < bad ? 'bad' : v < warn ? 'warn' : '');
  const ship = sim.ship ? `<b>${esc(sim.ship.name)}</b> docked`
    : `next ship ~${Math.max(0, Math.round((sim.nextShip - sim.tick) / 60))}h`;
  $('top').innerHTML = [
    `<b>${esc(sim.station.name)}</b>`, clock(sim.tick),
    `Pop <b>${L.length}</b>`, `Morale <b>${morale}%</b>`,
    `Deaths <b>${sim.counters.deaths}</b>`, `Left <b>${sim.counters.left}</b>`,
    `<span class="${cls(st.food, 300, 80)}">Food <b>${fmt(st.food)}</b></span>`,
    `<span class="${cls(st.water, 500, 150)}">Water <b>${fmt(st.water)}</b></span>`,
    `<span class="${cls(st.o2, 150, 60)}">O₂ <b>${fmt(st.o2)}</b></span>`,
    `<span class="${cls(st.parts, 40, 10)}">Parts <b>${fmt(st.parts)}</b></span>`,
    `<span class="${cls(sim.credits, 5000, 0)}">Credits <b>${fmt(sim.credits)}</b></span>`,
    ship, paused ? '<span class="warn">[paused]</span>' : `[x${SPEEDS[speed - 1]}]`, `seed ${seed}`,
  ].map((x) => `<span>${x}</span>`).join('');
}

let feedLen = -1, feedLast = -1;
function feed() {
  const ev = sim.events;
  const last = ev.length ? ev[ev.length - 1].t : -1;
  if (ev.length === feedLen && last === feedLast) return;
  feedLen = ev.length; feedLast = last;
  $('feed').innerHTML = ev.slice(-80).reverse().map((e) =>
    `<div class="k-${e.kind}" title="${esc(e.text)}"><span class="t">${String(Math.floor(e.t / DAY) + 1).padStart(3, ' ')}·${String(hourOf(e.t)).padStart(2, '0')}:${String(e.t % 60).padStart(2, '0')}</span>${esc(e.text)}</div>`).join('');
}

function people() {
  const L = living();
  $('peopleh').textContent = `Colonists (${L.length})`;
  const rows = L.slice().sort((a, b) => (b.needs.health < 400) - (a.needs.health < 400) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
  $('people').innerHTML = rows.map((c) => {
    const a = c.act ? ACT[c.act.type] : ACT.home;
    const unwell = c.needs.health < 400;
    return `<button data-id="${c.id}"><span class="nm"><span class="sw" style="background:${unwell ? '#e0705f' : a.color}"></span>${esc(c.name)}</span>`
      + `<span class="tag" style="color:${unwell ? '#e0705f' : a.color}">${unwell ? 'unwell' : a.tag}</span></button>`;
  }).join('');
}
$('people').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]'); if (!b) return;
  selected = sim.colonists[Number(b.dataset.id)]; selectedRoom = null; inspector(true);
});

function legend() {
  const items = Object.entries(TYPES).filter(([k]) => k !== 'sealed');
  $('legend').innerHTML = `<div class="ph">Legend [L]</div>` + items.map(([, v]) =>
    `<span><i style="background:${v.color}"></i>${v.label}</span>`).join('')
    + `<div class="ph" style="padding-top:8px">People</div>`
    + Object.values(ACT).map((a) => `<span><i style="background:${a.color};width:9px;height:9px;margin-left:2px"></i>${a.tag}</span>`).join('');
}

function bar(label, v, color = NEED_COLOR) {
  const p = Math.max(0, Math.min(100, Math.round(v / 10)));
  return `<div class="bar"><span class="muted">${label}</span><div class="tr"><div class="fi" style="width:${p}%;background:${p < 25 ? '#e0705f' : color}"></div></div><span>${p}%</span></div>`;
}

function dashboard() {
  const d = $('dash'); if (d.classList.contains('hidden')) return;
  const L = living(), pop = L.length || 1, st = sim.stocks;
  const avg = (f) => Math.round(L.reduce((a, c) => a + f(c), 0) / pop);
  const cover = (v, per) => `${(v / (pop * per)).toFixed(1)} days`;
  const cond = (t) => Math.round(sim.station.byType[t].reduce((a, r) => a + r.condition, 0) / sim.station.byType[t].length / 10);
  const ins = Object.values(sim.ledger.in).reduce((a, b) => a + b, 0), outs = Object.values(sim.ledger.out).reduce((a, b) => a + b, 0);
  d.innerHTML = `<div class="ph">Station dashboard [E]</div>
    <h4>Population</h4>
    <p>Alive ${L.length} &nbsp; Avg age ${avg((c) => c.age)} &nbsp; Morale ${Math.round(avg((c) => c.morale) / 10)}%</p>
    <p>Friendships ${sim.counters.friendships} &nbsp; Rivalries ${sim.counters.rivalries}</p>
    <p>Deaths ${sim.counters.deaths} &nbsp; Left ${sim.counters.left} &nbsp; Arrived ${sim.counters.arrived}</p>
    <h4>Supplies</h4>
    <p>Food ${fmt(st.food)} (${cover(st.food, 3)}) &nbsp; Water ${fmt(st.water)} (${cover(st.water, 6)})</p>
    <p>O₂ ${fmt(st.o2)} (${cover(st.o2, 1)}) &nbsp; Parts ${fmt(st.parts)} &nbsp; Medicine ${fmt(st.medicine)}</p>
    <p>Fuel awaiting sale ${fmt(st.fuel)} &nbsp; Ice seam ${fmt(st.belt)} t</p>
    ${sim.rationing ? '<p class="k-warn">Hydroponics on water rationing</p>' : ''}
    <h4>Modules</h4>
    <p>Hydroponics ${cond('hydro')}% &nbsp; Ice plant ${cond('ice')}% &nbsp; Life support ${cond('life')}%</p>
    <p>Galleys ${cond('galley')}% &nbsp; Med bays ${cond('med')}%</p>
    <h4>Books</h4>
    <p>Credits ${fmt(sim.credits)} &nbsp; In ${fmt(ins)} &nbsp; Out ${fmt(outs)}</p>
    <p class="muted">Untracked money: ${sim.ledger.untracked} cr (should always be 0)</p>
    <h4>Supply line</h4>
    <p>${sim.ship ? `The ${esc(sim.ship.name)} is unloading` : `Next tender due in about ${Math.max(0, Math.round((sim.nextShip - sim.tick) / 60))} hours`}</p>`;
}

function inspector(force) {
  const box = $('insp');
  if (!selected && !selectedRoom) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  if (!force && box.matches(':hover')) return; // don't redraw under the pointer
  if (selectedRoom) {
    const r = selectedRoom;
    const here = living().filter((c) => c.act && c.act.room === r.id && !c.moving);
    const staff = sim.colonists.filter((c) => c.alive && !c.gone && c.jobRoom === r.id);
    box.innerHTML = `<button class="close" aria-label="Close inspector">×</button><div class="ph">${esc(r.name)}</div>
      <p class="muted">${TYPES[r.type].label}</p>
      ${WEARS.includes(r.type) ? bar('Condition', r.condition, '#6cc3b5') : ''}
      <h4>Here now (${here.length})</h4><p>${here.map((c) => esc(c.first) + ' (' + ACT[c.act.type].tag + ')').join(', ') || '<span class="muted">nobody</span>'}</p>
      ${staff.length ? `<h4>Assigned crew (${staff.length})</h4><p>${staff.map((c) => esc(c.name)).join(', ')}</p>` : ''}`;
    return;
  }
  const c = selected;
  const status = !c.alive ? '<p class="k-death">Deceased</p>' : c.gone ? '<p class="k-warn">Left the station</p>' : '';
  const a = c.act;
  const sh = c.job === 'none' ? 'no shift' : `${String(c.shift).padStart(2, '0')}:00–${String((c.shift + 8) % 24).padStart(2, '0')}:00`;
  const names = (ids) => ids.map((id) => `<a href="#" data-id="${id}" style="color:inherit">${esc(sim.colonists[id].name)}</a>`).join(', ');
  box.innerHTML = `<button class="close" aria-label="Close inspector">×</button><div class="ph">${esc(c.name)}</div>
    <p class="muted">${c.age} · ${JOB_LABEL[c.job]} · ${sh}</p>
    <p class="muted">Bunk in ${esc(sim.station.rooms[c.home].name)}</p>${status}
    ${a && c.alive && !c.gone ? `<h4>Now: ${ACT[a.type].tag}${c.moving ? ' (on the way)' : ''}</h4><p>Because ${esc(a.reason)}.</p>
    <h4>Weighing</h4>${c.options.map((o, i) => `<div class="opt${i === 0 ? ' win' : ''}"><span>${ACT[o.type].tag}</span><span>${o.score.toFixed(2)}</span></div>`).join('')}` : ''}
    <h4>Needs</h4>${bar('Fullness', c.needs.full)}${bar('Hydration', c.needs.hyd)}${bar('Energy', c.needs.energy)}${bar('Social', c.needs.social)}${bar('Health', c.needs.health)}${bar('Morale', c.morale, '#e0b35a')}
    <h4>Personality</h4>${bar('Openness', c.p.o * 10, '#b98ad8')}${bar('Diligence', c.p.c * 10, '#b98ad8')}${bar('Outgoing', c.p.e * 10, '#b98ad8')}${bar('Agreeable', c.p.a * 10, '#b98ad8')}${bar('Anxious', c.p.n * 10, '#b98ad8')}
    <h4>Friends (${c.friends.length})</h4><p>${names(c.friends) || '<span class="muted">none yet</span>'}</p>
    <h4>Rivals (${c.rivals.length})</h4><p>${names(c.rivals) || '<span class="muted">none</span>'}</p>
    <h4>Remembers</h4>${c.memory.map((m) => `<p><span class="muted">Day ${Math.floor(m.t / DAY) + 1}</span> ${esc(m.text)}</p>`).join('') || '<p class="muted">nothing notable yet</p>'}`;
}
$('insp').addEventListener('click', (e) => {
  if (e.target.closest('.close')) { selected = null; selectedRoom = null; inspector(true); return; }
  const l = e.target.closest('a[data-id]');
  if (l) { e.preventDefault(); selected = sim.colonists[Number(l.dataset.id)]; inspector(true); }
});

// ---------- input ----------
function tileAt(e) {
  const r = canvas.getBoundingClientRect();
  return { x: Math.floor((e.clientX - r.left - ox) / ts), y: Math.floor((e.clientY - r.top - oy) / ts), px: e.clientX - r.left, py: e.clientY - r.top };
}
function personAt(t) {
  let best = null, bd = 1.6;
  for (const c of living()) { const d = Math.hypot(c.x - t.x, c.y - t.y); if (d < bd) { bd = d; best = c; } }
  return best;
}
canvas.addEventListener('click', (e) => {
  const t = tileAt(e);
  const p = personAt(t);
  if (p) { selected = p; selectedRoom = null; }
  else { selectedRoom = roomAt(sim.station, t.x, t.y); selected = null; }
  inspector(true);
});
canvas.addEventListener('mousemove', (e) => {
  const t = tileAt(e), tip = $('tip');
  const p = personAt(t), room = roomAt(sim.station, t.x, t.y);
  const text = p ? `${p.name} · ${p.act ? ACT[p.act.type].tag : ''}` : room ? room.name : '';
  if (!text) { tip.style.display = 'none'; return; }
  tip.textContent = text; tip.style.display = 'block';
  tip.style.left = `${t.px + 14}px`; tip.style.top = `${t.py + 10}px`;
});
canvas.addEventListener('mouseleave', () => { $('tip').style.display = 'none'; });

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.code === 'Space') { paused = !paused; e.preventDefault(); }
  else if (['1', '2', '3', '4'].includes(e.key)) speed = Number(e.key);
  else if (e.key === 'e' || e.key === 'E') { $('dash').classList.toggle('hidden'); dashboard(); }
  else if (e.key === 'l' || e.key === 'L') $('legend').classList.toggle('hidden');
  else if (e.key === 'n' || e.key === 'N') {
    seed = 1 + Math.floor(Math.random() * 99999); sim = createSim(seed);
    selected = null; selectedRoom = null; feedLen = -1;
    history.replaceState(null, '', `?seed=${seed}`); resize(); inspector(true);
  } else if (e.key === 'Escape') { selected = null; selectedRoom = null; inspector(true); }
});

// ---------- loop ----------
let lastUi = 0;
function frame(now) {
  if (!paused) for (let i = 0; i < SPEEDS[speed - 1]; i++) step(sim);
  draw(now);
  if (now - lastUi > 250) { lastUi = now; topBar(); feed(); people(); dashboard(); inspector(false); }
  requestAnimationFrame(frame);
}
resize(); legend(); topBar();
requestAnimationFrame(frame);
