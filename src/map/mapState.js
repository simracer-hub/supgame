// What the player has found: explored districts (fog of war) and lit hero beacons.
// Kept on the device (localStorage) so the map stays revealed between visits;
// stage 16's save system folds this into the full save.
import { BEACONS, DISTRICTS } from '../world/map.js';

const KEY = 'nvp.map';
export const LAND_DISTRICTS = Object.keys(DISTRICTS).filter((d) => d !== 'sea');

class MapState {
  constructor() {
    this.explored = new Set(['docks']);
    this.lit = new Set();
    this.v = 1; // bumps on every change (map pictures redraw when it moves)
    this.load();
  }

  load() {
    try {
      if (new URLSearchParams(location.search).has('freshmap')) return;
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const o = JSON.parse(raw);
      for (const d of o.explored || []) if (DISTRICTS[d]) this.explored.add(d);
      for (const b of o.lit || []) if (BEACONS.some((x) => x.id === b)) this.lit.add(b);
    } catch {
      /* private mode / bad data: start fresh */
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ explored: [...this.explored], lit: [...this.lit] }));
    } catch {
      /* ignore */
    }
  }

  /** Mark a district explored. Returns true if it was new. */
  reveal(d) {
    if (!d || d === 'sea' || this.explored.has(d)) return false;
    this.explored.add(d);
    this.v++;
    this.save();
    return true;
  }

  revealAll() {
    let any = false;
    for (const d of LAND_DISTRICTS) any = this.reveal(d) || any;
    return any;
  }

  /** Light a beacon. Returns true if it was new. */
  light(id) {
    if (this.lit.has(id)) return false;
    this.lit.add(id);
    this.v++;
    this.save();
    return true;
  }

  isLit(id) {
    return this.lit.has(id);
  }

  /** Testing / new game. */
  reset() {
    this.explored = new Set(['docks']);
    this.lit = new Set();
    this.v++;
    this.save();
  }
}

export const mapState = new MapState();
