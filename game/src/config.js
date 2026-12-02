// Neon Night GP — candidate B.
// A technical city circuit at night in the rain: hairpins, a chicane, an S-curve.
// Only two nitro pads — placement beats power here. Neon curbs, lit windows, wet asphalt.
export const GAME = {
  id: 'neon-night',
  name: 'Neon Night GP',
  shortName: 'Neon Night GP',
  tagline: 'Three laps through the neon city. Rain, hairpins, two nitro pads.',
  laps: 3,
  rivals: 5,
  trackWidth: 130,
  // Closed loop of control points (world px, ~3000 x 2000). Catmull-Rom through them.
  trackPoints: [
    [500, 420], [1100, 300], [1800, 330], [2400, 310], [2750, 640],
    [2380, 900], [2720, 1280], [2200, 1480], [1700, 1280], [1520, 1640],
    [900, 1700], [480, 1500], [300, 1100], [430, 720],
  ],
  // Nitro pads: {d: distance along track in px, lat: lateral offset in px}.
  pads: [
    { d: 320, lat: 0 },
    { d: 3800, lat: 0 },
  ],
  palette: {
    ground: '#20242f',
    groundAlt: '#1a1d2a',
    sea: '#1a2b4a',
    seaDeep: '#141f38',
    asphalt: '#262b3a',
    asphaltEdge: '#171a26',
    curbA: '#22d3ee',
    curbB: '#ff2e88',
    line: '#c8d4ff',
    startA: '#14161c',
    startB: '#f2f0e8',
    player: '#22d3ee',
    rivals: ['#ff5a4e', '#ffd23e', '#7ee081', '#b388ff', '#ff9de2'],
    hud: '#eaf2ff',
    hudDim: '#aab8dd',
    panel: 'rgba(12, 14, 26, 0.9)',
    accent: '#ff2e88',
  },
  decor: 'city', // towers with lit windows
  rain: true,
  tuning: {
    accel: 430,
    brake: 700,
    reverseMax: 140,
    topSpeed: 640,
    steerRate: 2.7,
    grip: 6.5,
    driftGrip: 1.6,
    driftSteer: 1.55,
    offTrackFactor: 0.48,
    drag: 0.22,
  },
};

export const FIELD = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const BEST_KEY = `neon-night.best`;
export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
