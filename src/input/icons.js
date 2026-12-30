// Simple SVG icons for on-screen buttons (24x24 viewBox, drawn in currentColor).
const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const S = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';

export const ICONS = {
  attack: svg(`<path ${S} d="M7 11V7.5a1.5 1.5 0 0 1 3 0V10m0-2.5a1.5 1.5 0 0 1 3 0V10m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-5.6-3.8L4.5 13a1.5 1.5 0 0 1 2.6-1.4L8 13"/>`),
  punch: svg(`<path fill="currentColor" d="M8 3h7a5 5 0 0 1 5 5v2.5a5 5 0 0 1-3 4.6V17H8v-2.2A4 4 0 0 1 5.6 9.3 3.6 3.6 0 0 1 8 3z"/><path fill="currentColor" d="M8 18.5h9V21H8z"/>`),
  jump: svg(`<path ${S} d="M12 20V5M6 11l6-6 6 6"/>`),
  descend: svg(`<path ${S} d="M12 4v15M6 13l6 6 6-6"/>`),
  special: svg(`<path fill="currentColor" d="M13.5 2 5 13.5h6L9.5 22 19 9.5h-6z"/>`),
  ultimate: svg(`<path fill="currentColor" d="m12 2 2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7z"/>`),
  move: svg(`<path ${S} d="M5 6l6 6-6 6M13 6l6 6-6 6"/>`),
  cycle: svg(`<path ${S} d="M20 11a8 8 0 0 0-14-4.5M4 4v3h3M4 13a8 8 0 0 0 14 4.5M20 20v-3h-3"/>`),
  context: svg(`<path ${S} d="M12 3v3M5.6 5.6l2.1 2.1M3 12h3M18.4 5.6l-2.1 2.1M21 12h-3"/><circle cx="12" cy="15" r="4.5" fill="currentColor"/>`),
  team: svg(`<circle cx="8" cy="8" r="3" fill="currentColor"/><circle cx="16" cy="8" r="3" fill="currentColor"/><path ${S} d="M3 20c0-3 2.5-5 5-5s5 2 5 5M11 20c0-3 2.5-5 5-5s5 2 5 5"/>`),
  shield: svg(`<path ${S} d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path ${S} d="M12 8v8M8 12h8"/>`),
  extra: svg(`<path fill="currentColor" d="M12 1.8l2.3 6.3 6.7.3-5.2 4.2 1.8 6.5L12 15.4l-5.6 3.7 1.8-6.5L3 8.4l6.7-.3z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M3 21h3M18 21h3"/>`),
  dodge: svg(`<circle cx="15.5" cy="4.5" r="2.3" fill="currentColor"/><path ${S} d="M14.5 9l-4 3 3 3.5-2 5M10.5 12l-4-1M14.5 9l3.5 3M3 6h5M2 16h5"/>`),
  sprint: svg(`<circle cx="15" cy="4" r="2.3" fill="currentColor"/><path ${S} d="M8.5 8.5l4-1.5 2.5 1.5-2.5 5 3.5 3-1 5M12.5 13.5L10 17l-4.5 1M15 8.5l1.5 3 3.5.5"/>`),
  lock: svg(`<circle ${S} cx="12" cy="12" r="7"/><path ${S} d="M12 2v5M12 17v5M2 12h5M17 12h5"/>`),
  heat: svg(`<path fill="currentColor" d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z"/>`),
  // Eclipse
  fly: svg(`<path fill="currentColor" d="M12 6c-2 3-6 5-10 5 2 2 5 3 8 2-1 2-3 3-5 4 4 0 7-2 7-5 0 3 3 5 7 5-2-1-4-2-5-4 3 1 6 0 8-2-4 0-8-2-10-5z"/>`),
  grip: svg(`<path ${S} d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-7a1.5 1.5 0 0 1 3 0v7m0-5.5a1.5 1.5 0 0 1 3 0V13m0-3a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.4L3.5 14.5a1.5 1.5 0 0 1 2.4-1.8L8 15"/>`),
  rewind: svg(`<path fill="currentColor" d="M12 5v14l-9-7zM21 5v14l-9-7z"/>`),
  fast: svg(`<path fill="currentColor" d="M3 5v14l9-7zM12 5v14l9-7z"/>`),
  slow: svg(`<path ${S} d="M4 5v14M9 5v14"/><path fill="currentColor" d="M13 5v14l8-7z"/>`),
  freeze: svg(`<circle ${S} cx="12" cy="13" r="8"/><path ${S} d="M12 9v4l3 2M9 2h6"/>`),
  warp: svg(`<path ${S} d="M12 12m-1 0a1 1 0 1 0 2 0a3 3 0 1 0-6 0a5 5 0 1 0 10 0a7 7 0 1 0-14 0"/>`),
  blast: svg(`<circle cx="12" cy="12" r="2.5" fill="currentColor"/><circle cx="12" cy="3.5" r="2" fill="currentColor"/><circle cx="19.4" cy="16.2" r="2" fill="currentColor"/><circle cx="4.6" cy="16.2" r="2" fill="currentColor"/><circle ${S} cx="12" cy="12" r="8.5" stroke-dasharray="2 4"/>`),
  slam: svg(`<path fill="currentColor" d="M8 3h7a2 2 0 0 1 2 2v6H6V5a2 2 0 0 1 2-2z"/><path ${S} d="M2 21h20M5 17l-2 2M19 17l2 2M12 15v3"/>`),
  nova: svg(`<path fill="currentColor" d="M12 1l2 7 7-3-4 6 6 1-6 2 4 6-7-3-2 7-2-7-7 3 4-6-6-2 6-1-4-6 7 3z"/>`),
  // Eclipse's shadow page
  umbra: svg(`<path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 3a7 7 0 0 1 6.6 9.3A6 6 0 1 1 9.700 5.400 7 7 0 0 1 12 5z"/>`),
  raise: svg(`<path ${S} d="M12 13V3M8 7l4-4 4 4"/><path fill="currentColor" d="M2 21c1-5 5-7 10-7s9 2 10 7z"/>`),
  army: svg(`<circle cx="12" cy="6" r="3.2" fill="currentColor"/><circle cx="5" cy="9" r="2.300" fill="currentColor"/><circle cx="19" cy="9" r="2.300" fill="currentColor"/><path fill="currentColor" d="M6.500 21c0-6 2-10 5.500-10s5.500 4 5.500 10zM1.500 20c0-4 1-7 3.500-7l1 1-1.500 6zM22.500 20c0-4-1-7-3.500-7l-1 1 1.500 6z"/>`),
  order: svg(`<path ${S} d="M6 22V3"/><path fill="currentColor" d="M7 3h13l-3.500 4.500L20 12H7z"/>`),
  swap: svg(`<path ${S} d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>`),
  spikes: svg(`<path fill="currentColor" d="M1 21L5 9l3 7 4-14 4 14 3-7 4 12z"/>`),
  grasp: svg(`<path ${S} d="M12 22v-6M12 16c-4 0-6-2-7-6L3 5M12 16c4 0 6-2 7-6l2-5M12 16V4M12 15c-2-1-3-4-3.500-9M12 15c2-1 3-4 3.500-9"/>`),
  shade: svg(`<path fill="currentColor" d="M12 2c4 0 6 3 6 7v5c0 2 2 3 4 4-3 1-5 0-6 0-1 3-7 3-8 0-1 0-3 1-6 0 2-1 4-2 4-4V9c0-4 2-7 6-7zM9 8.500a1.300 1.600 0 1 0 0 3.200 1.300 1.600 0 0 0 0-3.200zm6 0a1.300 1.600 0 1 0 0 3.200 1.300 1.600 0 0 0 0-3.200z" fill-rule="evenodd"/>`),
  titan: svg(`<path fill="currentColor" d="M9 1h6v5h5l2 8h-3l-1-4v5l1 8h-5l-2-6-2 6H5l1-8v-5l-1 4H2l2-8h5z"/>`),
  totality: svg(`<circle cx="12" cy="12" r="5.500" fill="currentColor"/><path ${S} d="M12 1v3M12 20v3M1 12h3M20 12h3M4.200 4.200l2.100 2.100M17.700 17.700l2.100 2.100M19.800 4.200l-2.100 2.100M6.300 17.700l-2.100 2.100"/>`),
  // ...and his void page
  well: svg(`<circle ${S} cx="12" cy="12" r="9.500"/><path fill="currentColor" d="M12 5l1.600 5.400L19 12l-5.400 1.600L12 19l-1.600-5.400L5 12l5.400-1.600z"/>`),
  flare: svg(`<circle cx="7" cy="12" r="4" fill="currentColor"/><path ${S} d="M13 12h9M18.500 8.500L22 12l-3.500 3.500M12 6l5-3M12 18l5 3"/>`),
  sink: svg(`<circle cx="12" cy="12" r="3.500" fill="currentColor"/><path ${S} d="M2 12h4M4 10l2 2-2 2M22 12h-4M20 10l-2 2 2 2M12 2v4M10 4l2 2 2-2M12 22v-4M10 20l2-2 2 2"/>`),
  corona: svg(`<circle ${S} cx="12" cy="12" r="6"/><path fill="currentColor" d="M12 6a6 6 0 0 1 0 12z"/><path ${S} d="M12 1v2M12 21v2M1 12h2M21 12h2"/>`),
  far: svg(`<circle cx="12" cy="12" r="2.500" fill="currentColor"/><circle ${S} cx="12" cy="12" r="6" stroke-dasharray="3 2.500"/><circle ${S} cx="12" cy="12" r="10" stroke-dasharray="1.500 4"/>`),
  allsee: svg(`<path ${S} d="M2 13s3.500-6 10-6 10 6 10 6-3.500 6-10 6S2 13 2 13z"/><circle cx="12" cy="13" r="3" fill="currentColor"/><path ${S} d="M12 1v3M5 3l1.500 2.500M19 3l-1.500 2.500"/>`),
  mend: svg(`<path fill="currentColor" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>`),
  crush: svg(`<path fill="currentColor" d="M5 8a2 2 0 0 1 4 0 2 2 0 0 1 4 0 2 2 0 0 1 4 0 2 2 0 0 1 3 1v5c0 4-3 6-7 6h-2c-4 0-6-2-6-6z"/><path ${S} d="M3 4l2 1.500M12 1v2.500M21 4l-2 1.500"/>`),
  // ...and as a titan
  colossus: svg(`<path fill="currentColor" d="M10 1h4v4h5l2 8h-3l-1-3v5l1 8h-5l-1-6-1 6H6l1-8v-5l-1 3H3l2-8h5z"/><path ${S} d="M1.500 9V3M0 4.500L1.500 3 3 4.500M22.500 9V3M21 4.500L22.500 3 24 4.500" stroke-width="1.500"/>`),
  roar: svg(`<path fill="currentColor" d="M2 9l7-5v16l-7-5z"/><path ${S} d="M12 9c1.500 2 1.500 4 0 6M15.500 6.500c3 3.500 3 7.500 0 11M19 4c4.500 5 4.500 11 0 16"/>`),
  eyebeam: svg(`<path ${S} d="M1 7s3-4 7-4 7 4 7 4-3 4-7 4-7-4-7-4z"/><circle cx="8" cy="7" r="2.200" fill="currentColor"/><path fill="currentColor" d="M10 9l12 9-4 4z"/>`),
  stomp: svg(`<path fill="currentColor" d="M8 1h7v10l5 3v4H6V8z"/><path ${S} d="M2 22h20M3 17l-2 2M22 20l1-1"/>`),
  lift: svg(`<path fill="currentColor" d="M6 2h12v10H6zM8 4v2h2V4zM14 4v2h2V4zM8 8v2h2V8zM14 8v2h2V8z" fill-rule="evenodd"/><path ${S} d="M3 11v4l5 3v5M21 11v4l-5 3v5"/>`),
  // ...and RUIN
  slice: svg(`<path fill="currentColor" d="M21 3C15 5 7 10 3 21 9 14 15 9 21 3z"/><path fill="currentColor" d="M22 10c-5 2-9 6-12 12 4-5 8-8 12-12zM13 2C8 4 4 7 2 12c4-4 7-7 11-10z"/>`),
  split: svg(`<path fill="currentColor" d="M22 1L2 23l3-1L23 3z"/><path ${S} d="M4 5h6M14 19h6M4 9h3M17 15h3"/>`),
  carve: svg(`<path fill="currentColor" d="M4 2c4 5 5 12 3 20C4 15 3 8 4 2zM11 2c4 5 5 12 3 20-3-7-4-14-3-20zM18 2c4 5 5 12 3 20-3-7-4-14-3-20z"/>`),
  web: svg(`<path ${S} d="M12 12L4 3M12 12l9-7M12 12l10 5M12 12l-2 10M12 12L2 14M7 7l6-1 4 4 0 5-6 3-4-4z"/>`),
  pyre: svg(`<path fill="currentColor" d="M12 1c1 5 7 7 7 14a7 7 0 0 1-14 0c0-3 1-5 3-7 0 2 1 3 2 3 1-3 0-6 2-10zM12 13c-2 2-3 3-3 5a3 3 0 0 0 6 0c0-2-2-3-3-5z" fill-rule="evenodd"/>`),
  pounce: svg(`<path fill="currentColor" d="M22 12L11 5v4H2l3 3-3 3h9v4z"/>`),
  shrine: svg(`<path fill="currentColor" d="M12 1l9 6 2-1-2 5H3L1 6l2 1zM5 12h2.500v9H5zM16.500 12H19v9h-2.500zM9.500 13h5v8h-5zM2 21.500h20V23H2z"/>`),
  learn: svg(`<circle ${S} cx="12" cy="12" r="9"/><path fill="currentColor" d="M12 1l3 4-3 4-3-4zM23 12l-4 3-4-3 4-3zM12 23l-3-4 3-4 3 4zM1 12l4-3 4 3-4 3z"/>`),
  // top bar
  pause: svg(`<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/>`),
  sliders: svg(`<path ${S} d="M4 6h7M17 6h3M4 12h2M12 12h8M4 18h9M19 18h1"/><circle ${S} cx="14" cy="6" r="2.5"/><circle ${S} cx="9" cy="12" r="2.5"/><circle ${S} cx="16" cy="18" r="2.5"/>`),
  eye: svg(`<path ${S} d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="currentColor"/>`),
};
// (the buttons that switch between Eclipse's power types)
ICONS.first = ICONS.nova;
ICONS.shadow = ICONS.umbra;
ICONS.void = ICONS.well;
ICONS.ruin = ICONS.slice;
