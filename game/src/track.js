// Track geometry: a closed Catmull-Rom loop through the control points, sampled into a
// dense centreline with cumulative arc length. Everything else (physics, AI, rendering,
// minimap) works in "distance along the track" plus a lateral offset from the centreline.

const SAMPLES_PER_SEGMENT = 24;

/** Catmull-Rom point on the segment P1->P2, with P0 before and P3 after. */
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export function buildTrack(points, width) {
  const n = points.length;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s += 1) {
      const [x, y] = catmull(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT);
      pts.push({ x, y, dist: 0, angle: 0 });
    }
  }
  // Cumulative arc length, then tangent angle per sample.
  let length = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    a.dist = length;
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    a.angle = Math.atan2(b.y - a.y, b.x - a.x);
  }
  // Bounds, for the minimap and the decorations.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { pts, length, width, halfWidth: width / 2, minX, minY, maxX, maxY };
}

function wrapDist(track, d) {
  let v = d % track.length;
  if (v < 0) v += track.length;
  return v;
}

/** Centreline point + tangent at a distance along the track (wraps around the loop). */
export function pointAt(track, d) {
  const dist = wrapDist(track, d);
  const pts = track.pts;
  // Binary search on the cumulative distances.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].dist <= dist) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo];
  const b = pts[(lo + 1) % pts.length];
  const segLen = (b.dist - a.dist + track.length) % track.length || track.length / pts.length;
  const t = segLen === 0 ? 0 : Math.min(1, Math.max(0, (dist - a.dist) / segLen));
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle,
    dist,
  };
}

/**
 * Nearest centreline sample to (x, y). `hint` is the sample index from last frame: the
 * search walks a window around it, which is both fast and stable (a car never teleports
 * to the other side of the track). Returns index, distance along, lateral offset
 * (positive = left of travel direction) and the sample itself.
 */
export function nearestOnTrack(track, x, y, hint) {
  const pts = track.pts;
  const count = pts.length;
  const WINDOW = 90;
  let best = -1;
  let bestD2 = Infinity;
  const start = hint >= 0 ? hint : 0;
  const span = hint >= 0 ? WINDOW : count;
  for (let k = 0; k < span; k += 1) {
    const i = hint >= 0 ? (start - WINDOW / 2 + k + count * 2) % count : k;
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  // One refinement pass on the neighbours, in case the window edge was the winner.
  for (let k = -2; k <= 2; k += 1) {
    const i = (best + k + count) % count;
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const p = pts[best];
  const nx = -Math.sin(p.angle);
  const ny = Math.cos(p.angle);
  return { index: best, dist: p.dist, lateral: (x - p.x) * nx + (y - p.y) * ny, x: p.x, y: p.y, angle: p.angle };
}

/** How much the track turns between d and d+ahead (radians, absolute): the AI brakes on it. */
export function curvatureAhead(track, d, ahead) {
  const a0 = pointAt(track, d).angle;
  const a1 = pointAt(track, d + ahead).angle;
  let diff = a1 - a0;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff);
}
