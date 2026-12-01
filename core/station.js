// The station's deck plan: a grid of modules separated by corridors, generated from the seed.

import { ROOMS, WEARS as W } from './rules.js';

export const TYPES = {
  hab:     { label: 'Hab berths',   color: '#a3795c' },
  hydro:   { label: 'Hydroponics',  color: '#3f7a46' },
  ice:     { label: 'Ice plant',    color: '#7fa6bf' },
  life:    { label: 'Life support', color: '#3d8c8a' },
  galley:  { label: 'Galley',       color: '#c9a23f' },
  commons: { label: 'Commons',      color: '#8a5fa8' },
  med:     { label: 'Med bay',      color: '#d6d0c2' },
  dock:    { label: 'Docks',        color: '#4a5a7a' },
  mine:    { label: 'Mine head',    color: '#b5835a' },
  refinery:{ label: 'Refinery',     color: '#d9734e' },
  workshop:{ label: 'Workshops',    color: '#5f8fa8' },
  lab:     { label: 'Pharmacy lab', color: '#b3a1e6' },
  eng:     { label: 'Engineering',  color: '#767b86' },
  store:   { label: 'Stores',       color: '#7a6648' },
  admin:   { label: 'Admin',        color: '#4f6fb8' },
  sealed:  { label: 'Sealed',       color: '#2a2d34' },
};

export const WEARS = W;

export const LAYOUT = { cols: 8, rows: 6, bw: 7, bh: 5 };

export function generateStation(rng, roomCounts = ROOMS) {
  const COUNTS = Object.entries(roomCounts).filter(([t]) => t !== 'dock');
  const { cols, rows, bw, bh } = LAYOUT;
  const W = cols * (bw + 1) + 1;
  const H = rows * (bh + 1) + 1;

  const slots = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) slots.push({ c, r });
  const isDock = (s) => s.c === 0 && (s.r === 2 || s.r === 3);
  const rest = rng.shuffle(slots.filter((s) => !isDock(s)));

  const rooms = [];
  const make = (type, s) => {
    const x0 = 1 + s.c * (bw + 1), y0 = 1 + s.r * (bh + 1);
    const room = {
      id: rooms.length, type, c: s.c, r: s.r, x0, y0, w: bw, h: bh,
      name: `${TYPES[type].label} ${'ABCDEF'[s.r]}${s.c + 1}`,
      condition: 1000, decor: rng.u32(), bunks: [],
    };
    if (type === 'hab') {
      for (let k = 0; k < 4; k++) {
        room.bunks.push({ x: x0 + 1 + k * 2 - (k > 2 ? 1 : 0), y: y0 + 1 });
        room.bunks.push({ x: x0 + 1 + k * 2 - (k > 2 ? 1 : 0), y: y0 + 3 });
      }
    }
    rooms.push(room);
  };

  slots.filter(isDock).forEach((s) => make('dock', s));
  let i = 0;
  for (const [type, n] of COUNTS) for (let k = 0; k < n; k++) make(type, rest[i++]);
  while (i < rest.length) make('sealed', rest[i++]);

  const byType = {};
  for (const t of Object.keys(TYPES)) byType[t] = [];
  for (const room of rooms) byType[room.type].push(room);

  // Tile -> room lookup (-1 = corridor).
  const grid = new Int16Array(W * H).fill(-1);
  for (const room of rooms) {
    for (let y = room.y0; y < room.y0 + room.h; y++)
      for (let x = room.x0; x < room.x0 + room.w; x++) grid[y * W + x] = room.id;
  }

  return { W, H, rooms, byType, grid, name: "Brennan's Belt" };
}

export function roomAt(station, x, y) {
  if (x < 0 || y < 0 || x >= station.W || y >= station.H) return null;
  const id = station.grid[y * station.W + x];
  return id < 0 ? null : station.rooms[id];
}
