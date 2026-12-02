// Drawing only: the world's state and the current screen in, pixels out. The 1280x720
// playfield is the camera's view into the world; the camera follows the player car with a
// look-ahead in its direction of travel. Flat vector art, canvas text for the HUD and the
// panels. Nothing here allocates per frame except the minimap path (rebuilt when asked).

import { FIELD, FONT, GAME } from './config.js';
import { pointAt } from './track.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const CAR_LENGTH = 46;
const CAR_WIDTH = 24;

function formatTime(t) {
  if (!t || !Number.isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t - Math.floor(t)) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function createRenderer(canvas, random) {
  const ctx = canvas.getContext('2d');
  const P = GAME.palette;
  const view = { scale: 1, x: 0, y: 0, zoom: 0.85, cx: 0, cy: 0 };
  let track = null;
  let decor = [];
  let minimapPath = null;

  const fonts = new Map();
  function text(value, x, y, size, color, align, weight) {
    const key = `${weight || 400}-${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight || 400} ${size}px ${FONT}`);
    ctx.font = fonts.get(key);
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height) * view.zoom;
  }

  /** Build the scenery once: trees / buildings / rocks placed off the track, seeded. */
  function buildDecor(world) {
    track = world.state.track;
    decor = [];
    const kind = GAME.decor;
    for (let i = 0; i < 260; i += 1) {
      const x = track.minX - 160 + random() * (track.maxX - track.minX + 320);
      const y = track.minY - 160 + random() * (track.maxY - track.minY + 320);
      // Keep it off the road: at least halfWidth + 60 from the centreline.
      let dx = x;
      let dy = y;
      let ok = true;
      // Cheap check: sample the centreline every 8th point.
      for (let s = 0; s < track.pts.length; s += 8) {
        const p = track.pts[s];
        const ddx = p.x - x;
        const ddy = p.y - y;
        if (ddx * ddx + ddy * ddy < (track.halfWidth + 55) * (track.halfWidth + 55)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (kind === 'coast') {
        decor.push({ kind: random() < 0.75 ? 'palm' : 'rock', x, y, r: 10 + random() * 16, rot: random() * Math.PI * 2 });
      } else if (kind === 'city') {
        decor.push({ kind: 'building', x, y, w: 40 + random() * 70, h: 30 + random() * 60, rot: 0, lit: random() });
      } else {
        decor.push({ kind: random() < 0.6 ? 'rock' : 'ember', x, y, r: 8 + random() * 18, rot: random() * Math.PI * 2 });
      }
    }
    // Minimap path, in track coordinates.
    minimapPath = track.pts.map((p) => [p.x, p.y]);
  }

  function worldToScreen(x, y) {
    return [(x - view.cx) * view.scale + canvas.width / 2, (y - view.cy) * view.scale + canvas.height / 2];
  }

  function setCamera(cx, cy, zoom) {
    view.cx = cx;
    view.cy = cy;
    if (zoom) view.zoom = zoom;
    resize();
  }

  function drawGround() {
    ctx.fillStyle = P.ground;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Sea (coast) or city glow wash, drawn in world space as a big soft shape.
    if (GAME.decor === 'coast') {
      ctx.fillStyle = P.sea;
      ctx.beginPath();
      ctx.ellipse(...worldToScreen(track.minX - 260, track.maxY + 120), 700 * view.scale, 420 * view.scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = P.seaDeep;
      ctx.beginPath();
      ctx.ellipse(...worldToScreen(track.minX - 260, track.maxY + 120), 560 * view.scale, 320 * view.scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Decorations.
    for (const d of decor) {
      const [sx, sy] = worldToScreen(d.x, d.y);
      if (sx < -80 || sy < -80 || sx > canvas.width + 80 || sy > canvas.height + 80) continue;
      if (d.kind === 'palm') {
        ctx.fillStyle = '#3f7a3a';
        ctx.beginPath();
        ctx.arc(sx, sy, d.r * view.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#57a047';
        ctx.beginPath();
        ctx.arc(sx - d.r * 0.25 * view.scale, sy - d.r * 0.25 * view.scale, d.r * 0.6 * view.scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'rock') {
        ctx.fillStyle = '#8a6a4a';
        ctx.beginPath();
        ctx.arc(sx, sy, d.r * view.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#a5855f';
        ctx.beginPath();
        ctx.arc(sx - d.r * 0.3 * view.scale, sy - d.r * 0.3 * view.scale, d.r * 0.55 * view.scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'building') {
        ctx.fillStyle = '#1b2030';
        ctx.fillRect(sx - (d.w / 2) * view.scale, sy - (d.h / 2) * view.scale, d.w * view.scale, d.h * view.scale);
        ctx.fillStyle = d.lit > 0.5 ? '#ffd76a' : '#2c3550';
        ctx.fillRect(sx - (d.w / 2) * view.scale + 6, sy - (d.h / 2) * view.scale + 6, Math.max(2, d.w * view.scale - 12), 4);
        ctx.fillRect(sx - (d.w / 2) * view.scale + 6, sy + (d.h / 2) * view.scale - 10, Math.max(2, d.w * view.scale - 12), 4);
      } else if (d.kind === 'ember') {
        ctx.fillStyle = '#ff7a2e';
        ctx.beginPath();
        ctx.arc(sx, sy, d.r * 0.45 * view.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3a2c26';
        ctx.beginPath();
        ctx.arc(sx, sy, d.r * view.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff7a2e';
        ctx.beginPath();
        ctx.arc(sx - d.r * 0.2 * view.scale, sy - d.r * 0.2 * view.scale, d.r * 0.3 * view.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function tracePath(scale) {
    ctx.beginPath();
    for (let i = 0; i < track.pts.length; i += 1) {
      const p = track.pts[i];
      const [sx, sy] = worldToScreen(p.x, p.y);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
  }

  function drawTrack(state) {
    const w = track.width * view.scale;
    // Curb border, then asphalt.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = GAME.decor === 'city' ? '#3a2c4a' : P.asphaltEdge;
    ctx.lineWidth = w + 14;
    tracePath();
    ctx.stroke();
    ctx.strokeStyle = P.asphalt;
    ctx.lineWidth = w;
    tracePath();
    ctx.stroke();
    // Red/white curbs on the edge: short dashes along both edges.
    const step = 46;
    for (let d = 0; d < track.length; d += step) {
      const p = pointAt(track, d);
      const nx = -Math.sin(p.angle);
      const ny = Math.cos(p.angle);
      const red = Math.floor(d / step) % 2 === 0;
      ctx.fillStyle = red ? P.curbB : P.curbA;
      for (const side of [-1, 1]) {
        const cx = p.x + nx * track.halfWidth * side;
        const cy = p.y + ny * track.halfWidth * side;
        const [sx, sy] = worldToScreen(cx, cy);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p.angle);
        ctx.fillRect(-14 * view.scale, -5 * view.scale, 28 * view.scale, 10 * view.scale);
        ctx.restore();
      }
    }
    // Centre dashed line.
    ctx.strokeStyle = P.line;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(2, 4 * view.scale);
    ctx.setLineDash([26 * view.scale, 30 * view.scale]);
    tracePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // Start / finish: checkered band across the track at distance 0.
    const p0 = pointAt(track, 0);
    const nx = -Math.sin(p0.angle);
    const ny = Math.cos(p0.angle);
    const sq = 12;
    for (let row = -1; row <= 1; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        const lat = -track.halfWidth + col * (track.width / 12) + track.width / 24;
        const along = row * sq;
        const cx = p0.x + Math.cos(p0.angle) * along + nx * lat;
        const cy = p0.y + Math.sin(p0.angle) * along + ny * lat;
        const [sx, sy] = worldToScreen(cx, cy);
        ctx.fillStyle = (row + col) % 2 === 0 ? P.startA : P.startB;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(p0.angle);
        ctx.fillRect(-sq * view.scale / 2, -sq * view.scale / 2, sq * view.scale, sq * view.scale);
        ctx.restore();
      }
    }
    // Nitro pads: pulsing cyan chevrons.
    for (const pad of state.pads) {
      const p = pointAt(track, pad.d);
      const px = p.x + -Math.sin(p.angle) * pad.lat;
      const py = p.y + Math.cos(p.angle) * pad.lat;
      const [sx, sy] = worldToScreen(px, py);
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 6 + pad.d);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(p.angle);
      ctx.globalAlpha = pad.flash > 0 ? 1 : pulse;
      ctx.fillStyle = '#37e0ff';
      const s = 26 * view.scale;
      ctx.beginPath();
      ctx.moveTo(-s * 0.7, -s * 0.55);
      ctx.lineTo(0, 0);
      ctx.lineTo(-s * 0.7, s * 0.55);
      ctx.lineTo(-s * 0.25, 0);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.55);
      ctx.lineTo(s * 0.6, 0);
      ctx.lineTo(-s * 0.1, s * 0.55);
      ctx.lineTo(s * 0.35, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  function drawSkids(state) {
    ctx.fillStyle = '#14161c';
    for (const s of state.skids) {
      const [sx, sy] = worldToScreen(s.x, s.y);
      ctx.globalAlpha = s.life * 0.5;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(s.angle);
      ctx.fillRect(-16 * view.scale, -2.5 * view.scale, 32 * view.scale, 5 * view.scale);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(state) {
    for (const p of state.particles) {
      const [sx, sy] = worldToScreen(p.x, p.y);
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(sx, sy, p.size * view.scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawCar(car, isPlayer) {
    const [sx, sy] = worldToScreen(car.x, car.y);
    if (sx < -90 || sy < -90 || sx > canvas.width + 90 || sy > canvas.height + 90) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(car.angle);
    const L = CAR_LENGTH * view.scale;
    const W = CAR_WIDTH * view.scale;
    // Nitro flame behind.
    if (car.nitroTime > 0) {
      ctx.fillStyle = '#ff9d2e';
      ctx.beginPath();
      ctx.moveTo(-L / 2, -W * 0.28);
      ctx.lineTo(-L / 2 - 22 * view.scale, 0);
      ctx.lineTo(-L / 2, W * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#37c8ff';
      ctx.beginPath();
      ctx.moveTo(-L / 2, -W * 0.16);
      ctx.lineTo(-L / 2 - 13 * view.scale, 0);
      ctx.lineTo(-L / 2, W * 0.16);
      ctx.closePath();
      ctx.fill();
    }
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.roundRect(-L / 2 + 2, -W / 2 + 3, L, W, 6 * view.scale);
    ctx.fill();
    // Body.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-L / 2, -W / 2, L, W, 7 * view.scale);
    ctx.fill();
    // Nose + rear wing.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(L / 2 - 8 * view.scale, -W / 2, 8 * view.scale, W);
    ctx.fillStyle = '#14161c';
    ctx.fillRect(-L / 2 - 2 * view.scale, -W / 2 - 2 * view.scale, 5 * view.scale, W + 4 * view.scale);
    // Cabin + windshield.
    ctx.fillStyle = 'rgba(20,22,28,0.85)';
    ctx.beginPath();
    ctx.roundRect(-L * 0.08, -W * 0.32, L * 0.3, W * 0.64, 4 * view.scale);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,0.75)';
    ctx.fillRect(L * 0.14, -W * 0.28, 3 * view.scale, W * 0.56);
    // Racing stripe.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(-L * 0.32, -2 * view.scale, L * 0.22, 4 * view.scale);
    // Number.
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${Math.max(9, 13 * view.scale)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.index + 1), -L * 0.2, 0);
    ctx.restore();
    // Player marker.
    if (isPlayer) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(sx, sy - (CAR_WIDTH / 2 + 16) * view.scale);
      ctx.lineTo(sx - 7 * view.scale, sy - (CAR_WIDTH / 2 + 26) * view.scale);
      ctx.lineTo(sx + 7 * view.scale, sy - (CAR_WIDTH / 2 + 26) * view.scale);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawMinimap(state) {
    const w = 208;
    const h = 132;
    const x0 = FIELD.width - w - 18;
    const y0 = FIELD.height - h - 18;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const ratio = window.devicePixelRatio || 1;
    const sx = (v) => v * (canvas.width / FIELD.width);
    const sy = (v) => v * (canvas.height / FIELD.height);
    ctx.fillStyle = 'rgba(10, 12, 18, 0.72)';
    ctx.beginPath();
    ctx.roundRect(sx(x0) - 8, sy(y0) - 8, sx(w) + 16, sy(h) + 16, 10);
    ctx.fill();
    const spanX = track.maxX - track.minX || 1;
    const spanY = track.maxY - track.minY || 1;
    const scale = Math.min(sx(w) / spanX, sy(h) / spanY) * 0.92;
    const ox = sx(x0) + (sx(w) - spanX * scale) / 2 - track.minX * scale;
    const oy = sy(y0) + (sy(h) - spanY * scale) / 2 - track.minY * scale;
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = Math.max(2, 5 * ratio * 0.5);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < minimapPath.length; i += 1) {
      const [px, py] = minimapPath[i];
      if (i === 0) ctx.moveTo(ox + px * scale, oy + py * scale);
      else ctx.lineTo(ox + px * scale, oy + py * scale);
    }
    ctx.closePath();
    ctx.stroke();
    // Start line tick.
    const p0 = pointAt(track, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(ox + p0.x * scale - 3, oy + p0.y * scale - 3, 6, 6);
    for (const car of state.cars) {
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
      ctx.beginPath();
      ctx.arc(ox + car.x * scale, oy + car.y * scale, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ff5a4e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ox + car.x * scale, oy + car.y * scale, 7.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawHud(state) {
    const player = state.cars[0];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const ratio = window.devicePixelRatio || 1;
    const sx = (v) => v * (canvas.width / FIELD.width);
    const sy = (v) => v * (canvas.height / FIELD.height);
    // Translucent backings so the HUD reads over any ground.
    ctx.fillStyle = 'rgba(10,12,18,0.55)';
    ctx.beginPath();
    ctx.roundRect(sx(14), sy(12), sx(190), sy(96), 10);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(sx(FIELD.width - 214), sy(12), sx(200), sy(132), 10);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(sx(FIELD.width / 2 - 130), sy(12), sx(260), sy(72), 10);
    ctx.fill();
    const lapText = player.finished ? `FINISHED` : `LAP ${Math.min(player.lap + 1, GAME.laps)}/${GAME.laps}`;
    text(lapText, sx(24), sy(52), 34, P.hud, 'left', 800);
    text(`POS ${player.position || 1}/6`, sx(24), sy(92), 26, P.accent, 'left', 800);
    const kmh = Math.round(Math.abs(player.speed) * 0.36);
    text(`${kmh}`, sx(FIELD.width - 24), sy(58), 44, P.hud, 'right', 800);
    text('km/h', sx(FIELD.width - 24), sy(88), 18, P.hudDim, 'right', 600);
    // Nitro bar under the speed.
    const bw = 150;
    const bx = FIELD.width - 24 - bw;
    const by = 104;
    ctx.fillStyle = 'rgba(10,12,18,0.6)';
    ctx.beginPath();
    ctx.roundRect(sx(bx), sy(by), sx(bw), sy(12), 6);
    ctx.fill();
    ctx.fillStyle = player.nitroTime > 0 ? '#37e0ff' : '#ff9d2e';
    const fill = player.nitroTime > 0 ? 1 : player.nitro;
    ctx.beginPath();
    ctx.roundRect(sx(bx), sy(by), sx(bw) * fill, sy(12), 6);
    ctx.fill();
    text('NITRO — SHIFT', sx(FIELD.width - 24), sy(136), 13, P.hudDim, 'right', 600);
    // Race time, top centre.
    text(formatTime(state.time), sx(FIELD.width / 2), sy(46), 26, P.hud, 'center', 700);
    if (player.bestLap > 0) text(`BEST ${formatTime(player.bestLap)}`, sx(FIELD.width / 2), sy(76), 16, P.hudDim, 'center', 600);
    // Position tower, right edge.
    const ranked = [...state.cars].sort((a, b) => (a.position || 9) - (b.position || 9));
    let ty = 170;
    for (const car of ranked) {
      const label = car.isPlayer ? `P${car.position}  YOU` : `P${car.position}  RIVAL ${car.index}`;
      ctx.fillStyle = car.isPlayer ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.55)';
      ctx.font = `700 ${Math.round(15 * (canvas.width / FIELD.width))}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, sx(FIELD.width - 24), sy(ty));
      ty += 24;
    }
    ctx.restore();
  }

  function drawPanel(title, lines, prompt, accent, width) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sx = (v) => v * (canvas.width / FIELD.width);
    const sy = (v) => v * (canvas.height / FIELD.height);
    const panelWidth = width || 640;
    const widthPx = panelWidth;
    const height = 150 + lines.length * 34 + 66;
    const x = (FIELD.width - widthPx) / 2;
    const y = (FIELD.height - height) / 2;
    ctx.fillStyle = P.panel;
    ctx.beginPath();
    ctx.roundRect(sx(x), sy(y), sx(widthPx), sy(height), 16);
    ctx.fill();
    ctx.strokeStyle = accent || P.accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    text(title, sx(FIELD.width / 2), sy(y + 74), 46, P.hud, 'center', 800);
    lines.forEach((line, i) => {
      text(line.text, sx(FIELD.width / 2), sy(y + 128 + i * 34), line.size || 21, line.color || P.hudDim, 'center', line.weight || 600);
    });
    text(prompt, sx(FIELD.width / 2), sy(y + height - 30), 22, P.accent, 'center', 700);
    ctx.restore();
  }

  function drawCountdownLights(countdown) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sx = (v) => v * (canvas.width / FIELD.width);
    const sy = (v) => v * (canvas.height / FIELD.height);
    const cx = FIELD.width / 2;
    const cy = 150;
    const n = countdown > 2.6 ? 3 : countdown > 1.6 ? 2 : countdown > 0.6 ? 1 : 0;
    for (let i = 0; i < 3; i += 1) {
      const lit = n === 0 ? true : i >= n;
      ctx.fillStyle = 'rgba(10,12,18,0.75)';
      ctx.beginPath();
      ctx.arc(sx(cx + (i - 1) * 64), sy(cy), sx(22), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit ? '#ff3b30' : '#5a2020';
      if (n === 0) ctx.fillStyle = '#37e05a';
      ctx.beginPath();
      ctx.arc(sx(cx + (i - 1) * 64), sy(cy), sx(16), 0, Math.PI * 2);
      ctx.fill();
    }
    const label = n === 0 ? 'GO!' : String(n);
    text(label, sx(cx), sy(cy + 110), n === 0 ? 84 : 72, n === 0 ? '#37e05a' : P.hud, 'center', 800);
    ctx.restore();
  }

  /** Paint one frame: the world through the camera, then the HUD or a panel for the screen. */
  function draw(state, screen, best) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0e0f14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!track) return;
    drawGround();
    drawTrack(state);
    drawSkids(state);
    // Cars, furthest first so the player draws on top.
    const ordered = [...state.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const car of ordered) drawCar(car, car.isPlayer);
    drawParticles(state);
    if (GAME.rain) {
      ctx.strokeStyle = 'rgba(180,200,255,0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const t = state.time * 900;
      for (let i = 0; i < 90; i += 1) {
        const rx = ((i * 137 + t) % (canvas.width + 40)) - 20;
        const ry = (i * 211 + t * 1.4) % (canvas.height + 40) - 20;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 6, ry + 16);
      }
      ctx.stroke();
    }
    if (screen === SCREEN_TITLE) {
      const lines = [
        { text: GAME.tagline, size: 20 },
        { text: `${GAME.laps} laps · 6 cars · nitro pads · drift to charge boost`, size: 20 },
        { text: '↑ accelerate · ↓ brake · ← → steer · SPACE drift', size: 19 },
        { text: 'SHIFT nitro · P pause · R restart', size: 19 },
        { text: best > 0 ? `Best race: ${formatTime(best)}` : 'No best time yet — set one.', size: 18, color: P.accent },
      ];
      drawPanel(GAME.name, lines, 'Press SPACE or click to race', undefined, 860);
      return;
    }
    drawHud(state);
    drawMinimap(state);
    if (screen === SCREEN_COUNTDOWN) drawCountdownLights(state.countdown);
    else if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', [{ text: 'The pack is waiting for you.', size: 20 }], 'Press P to resume');
    } else if (screen === SCREEN_OVER && state.results) {
      const player = state.cars[0];
      const lines = state.results.map((r) => ({
        text: `${r.finished ? formatTime(r.time) : 'DNF'}   ${r.name}${r.bestLap > 0 ? `   best lap ${formatTime(r.bestLap)}` : ''}`,
        size: 19,
        color: r.isPlayer ? P.accent : P.hudDim,
        weight: r.isPlayer ? 800 : 600,
      }));
      const title = player.position === 1 ? 'YOU WIN!' : `P${player.position} — Race over`;
      drawPanel(title, lines, 'Press R or SPACE to race again');
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, buildDecor, setCamera, formatTime };
}
