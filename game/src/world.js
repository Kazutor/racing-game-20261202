// The race itself, with no drawing and no browser in it: the cars, the arcade physics,
// lap and position tracking, the AI rivals, nitro pads, drifting, collisions, skid marks
// and particles. step() advances one fixed step and returns what happened as bit flags,
// so the caller can react (sounds, announcements) without the world knowing about screens.

import { GAME } from './config.js';
import { buildTrack, curvatureAhead, nearestOnTrack, pointAt } from './track.js';

export const EVENT_LAP = 1;
export const EVENT_FINISH = 2;
export const EVENT_PAD = 4;
export const EVENT_SCRAPE = 8;
export const EVENT_NITRO = 16;

const CAR_LENGTH = 46;
const CAR_WIDTH = 24;
const CAR_HALF = 22;
const CHECKPOINTS = [0.25, 0.5, 0.75];

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function createWorld(random) {
  const track = buildTrack(GAME.trackPoints, GAME.trackWidth);
  const tuning = GAME.tuning;
  const totalCars = GAME.rivals + 1;

  const cars = [];
  for (let i = 0; i < totalCars; i += 1) {
    cars.push({
      index: i,
      isPlayer: i === 0,
      color: i === 0 ? GAME.palette.player : GAME.palette.rivals[(i - 1) % GAME.palette.rivals.length],
      x: 0, y: 0, angle: 0,
      speed: 0, slide: 0,
      raceDist: 0, lap: 0, lapStart: 0, bestLap: 0, lastLap: 0,
      checkpoints: 0, finished: false, finishTime: 0,
      hint: 0, dist: 0, lateral: 0,
      topSpeed: tuning.topSpeed * (i === 0 ? 1 : 0.97 + random() * 0.06),
      lateralOffset: i === 0 ? 0 : (random() * 2 - 1) * (track.halfWidth - 46),
      nitro: i === 0 ? 0.5 : 0,
      nitroTime: 0,
      padReady: 0,
      drifting: false,
      offTrack: false,
      scrape: 0,
      aiTarget: 0,
    });
  }

  const pads = GAME.pads.map((p) => ({ d: p.d, lat: p.lat, flash: 0 }));
  const skids = [];
  const particles = [];
  const state = {
    cars, track, pads, skids, particles,
    time: 0, countdown: 0, racing: false, over: false, overTimer: 0,
    results: null, leaderLap: 0,
  };

  function placeOnGrid() {
    // Two columns behind the start line, player at the back of the front row (P3) so the
    // pack is ahead of the camera at the green light — a race to win, not a parade.
    const order = [2, 0, 4, 1, 5, 3];
    for (let slot = 0; slot < totalCars; slot += 1) {
      const car = cars[order[slot]];
      const row = Math.floor(slot / 2);
      const col = slot % 2;
      const d = track.length - 70 - row * 62;
      const lat = col === 0 ? -34 : 34;
      const p = pointAt(track, d);
      const nx = -Math.sin(p.angle);
      const ny = Math.cos(p.angle);
      car.x = p.x + nx * lat;
      car.y = p.y + ny * lat;
      car.angle = p.angle;
      car.speed = 0;
      car.slide = 0;
      car.raceDist = d - track.length;
      car.lap = 0;
      car.lapStart = 0;
      car.bestLap = 0;
      car.lastLap = 0;
      car.checkpoints = 0;
      car.finished = false;
      car.finishTime = 0;
      car.nitro = car.isPlayer ? 0.5 : 0;
      car.nitroTime = 0;
      car.padReady = 0;
      car.hint = 0;
      const near = nearestOnTrack(track, car.x, car.y, -1);
      car.hint = near.index;
      car.dist = near.dist;
      car.lateral = near.lateral;
      car.prevDist = near.dist;
    }
    skids.length = 0;
    particles.length = 0;
    state.time = 0;
    state.racing = false;
    state.over = false;
    state.overTimer = 0;
    state.results = null;
    state.leaderLap = 0;
  }

  function reset() {
    placeOnGrid();
  }

  function addSkid(car) {
    if (skids.length > 320) skids.shift();
    const bx = car.x - Math.cos(car.angle) * 16;
    const by = car.y - Math.sin(car.angle) * 16;
    const nx = -Math.sin(car.angle);
    const ny = Math.cos(car.angle);
    skids.push({ x: bx + nx * 9, y: by + ny * 9, angle: car.angle, life: 1 });
    skids.push({ x: bx - nx * 9, y: by - ny * 9, angle: car.angle, life: 1 });
  }

  function addParticle(x, y, vx, vy, life, color, size) {
    if (particles.length > 220) particles.shift();
    particles.push({ x, y, vx, vy, life, maxLife: life, color, size });
  }

  function burstDust(car) {
    addParticle(car.x, car.y, (random() - 0.5) * 60, (random() - 0.5) * 60, 0.5, '#c9a06a', 5 + random() * 5);
  }

  function burstSparks(car) {
    for (let i = 0; i < 4; i += 1) {
      addParticle(car.x, car.y, (random() - 0.5) * 260, (random() - 0.5) * 260, 0.3, '#ffd76a', 2 + random() * 2);
    }
  }

  function burstFlame(car) {
    const bx = car.x - Math.cos(car.angle) * 26;
    const by = car.y - Math.sin(car.angle) * 26;
    addParticle(bx, by, -Math.cos(car.angle) * 120 + (random() - 0.5) * 40, -Math.sin(car.angle) * 120 + (random() - 0.5) * 40, 0.25, Math.random() < 0.5 ? '#ff9d2e' : '#37c8ff', 4 + random() * 4);
  }

  /** Steer + throttle for an AI car: chase a point ahead on the racing line, brake for corners. */
  function aiDrive(car, dt) {
    const ahead = 150 + Math.abs(car.speed) * 0.35;
    // Near a wall, give up the racing line and aim back at the middle of the road.
    const latTarget = Math.abs(car.lateral) > track.halfWidth - 40
      ? -Math.sign(car.lateral) * 20
      : car.lateralOffset;
    const target = pointAt(track, car.dist + ahead);
    const nx = -Math.sin(target.angle);
    const ny = Math.cos(target.angle);
    const tx = target.x + nx * latTarget;
    const ty = target.y + ny * latTarget;
    const want = Math.atan2(ty - car.y, tx - car.x);
    const steer = Math.max(-1, Math.min(1, angleDiff(want, car.angle) * 2.6));
    const curve = curvatureAhead(track, car.dist, 260);
    let targetSpeed = car.topSpeed * (1 - Math.min(0.55, curve * 0.75));
    // Rubber band: a rival far behind the player hurries, one far ahead eases off.
    const player = cars[0];
    targetSpeed *= 1 + Math.max(-0.1, Math.min(0.1, (player.raceDist - car.raceDist) / 4000));
    const throttle = car.speed < targetSpeed ? 1 : 0;
    return { throttle, steer, drift: false };
  }

  /** Autopilot for the player car (screenshot scenes + attract mode): the AI, but sharper. */
  function autopilot(car, dt) {
    const ahead = 170 + Math.abs(car.speed) * 0.4;
    const target = pointAt(track, car.dist + ahead);
    const want = Math.atan2(target.y - car.y, target.x - car.x);
    const steer = Math.max(-1, Math.min(1, angleDiff(want, car.angle) * 2.6));
    const curve = curvatureAhead(track, car.dist, 240);
    const targetSpeed = car.topSpeed * (1 - Math.min(0.55, curve * 0.8));
    const throttle = car.speed < targetSpeed ? 1 : 0;
    const drift = curve > 0.55 && Math.abs(car.speed) > 320;
    return { throttle, steer, drift };
  }

  function stepCar(car, drive, dt) {
    const boosting = car.nitroTime > 0;
    if (car.nitroTime > 0) car.nitroTime -= dt;
    if (car.padReady > 0) car.padReady -= dt;

    const maxSpeed = car.topSpeed * (boosting ? 1.38 : 1) * (car.offTrack ? tuning.offTrackFactor : 1);
    if (drive.throttle > 0) car.speed += tuning.accel * (boosting ? 1.5 : 1) * dt;
    else if (drive.throttle < 0) car.speed -= tuning.brake * dt;
    else car.speed -= car.speed * tuning.drag * dt;
    if (car.speed > maxSpeed) car.speed = Math.max(maxSpeed, car.speed - tuning.brake * 1.6 * dt);
    if (car.speed < -tuning.reverseMax) car.speed = -tuning.reverseMax;
    if (Math.abs(car.speed) < 4 && drive.throttle === 0) car.speed = 0;

    const drifting = drive.drift && Math.abs(car.speed) > 240;
    car.drifting = drifting;
    const steerRate = tuning.steerRate * (drifting ? tuning.driftSteer : 1);
    // Steering authority stays usable at low speed (so a car can turn away from a wall),
    // and a stopped car does not rotate in place.
    const speedFactor = Math.abs(car.speed) < 8 ? 0 : Math.max(0.5, Math.min(1, Math.abs(car.speed) / 140)) * Math.sign(car.speed);
    car.angle += drive.steer * steerRate * speedFactor * dt;
    // Drift slides the tail out and charges the nitro meter.
    const targetSlide = drifting ? -drive.steer * Math.abs(car.speed) * 0.42 : 0;
    const grip = drifting ? tuning.driftGrip : tuning.grip;
    car.slide += (targetSlide - car.slide) * Math.min(1, grip * dt);
    if (drifting && car.isPlayer && car.nitro < 1) car.nitro = Math.min(1, car.nitro + dt * 0.22);

    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const nx = -fy;
    const ny = fx;
    car.x += (fx * car.speed + nx * car.slide) * dt;
    car.y += (fy * car.speed + ny * car.slide) * dt;

    // Where am I on the track now?
    const near = nearestOnTrack(track, car.x, car.y, car.hint);
    car.hint = near.index;
    car.dist = near.dist;
    car.lateral = near.lateral;
    car.offTrack = Math.abs(near.lateral) > track.halfWidth - 6;

    // The wall: clamp to the edge and slide along it — the car turns to follow the wall
    // instead of grinding into it, so a brush costs speed once, not the whole race.
    const edge = track.halfWidth - CAR_HALF;
    if (Math.abs(near.lateral) > edge) {
      const push = Math.abs(near.lateral) - edge;
      const sign = near.lateral > 0 ? 1 : -1;
      car.x -= nx * sign * push;
      car.y -= ny * sign * push;
      const diff = angleDiff(near.angle, car.angle);
      car.angle += diff * 0.14;
      if (Math.abs(car.speed) > 120 && car.scrape <= 0) {
        car.speed *= 0.88;
        burstSparks(car);
        if (car.isPlayer) state.scrapeEvent = true;
      }
      car.scrape = 0.25;
      car.speed *= 0.995;
      car.lateral = edge * sign;
    }
    if (car.scrape > 0) car.scrape -= dt;

    // Nitro pads: drive over one and the boost fires.
    for (const pad of pads) {
      let dd = car.dist - pad.d;
      if (dd > track.length / 2) dd -= track.length;
      if (dd < -track.length / 2) dd += track.length;
      if (Math.abs(dd) < 34 && Math.abs(car.lateral - pad.lat) < 46 && car.padReady <= 0) {
        car.nitroTime = 1.7;
        car.padReady = 3;
        pad.flash = 0.6;
        if (car.isPlayer) state.padEvent = true;
      }
    }
    if (car.drifting && Math.abs(car.speed) > 280) addSkid(car);
    if (car.offTrack && Math.abs(car.speed) > 120 && Math.random() < 0.5) burstDust(car);
    if (boosting) burstFlame(car);
  }

  function collideCars() {
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        const a = cars[i];
        const b = cars[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        const min = 44;
        if (d2 < min * min && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const push = (min - d) / 2;
          const ux = dx / d;
          const uy = dy / d;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
          // A bump costs a little speed, but never averages the two cars down to a crawl.
          a.speed *= 0.97;
          b.speed *= 0.97;
        }
      }
    }
  }

  /** Advance one fixed step. `drive` is the player's input ({throttle, steer, drift, nitro}). */
  function step(dt, drive, autoPlayer) {
    let events = 0;
    state.scrapeEvent = false;
    state.padEvent = false;
    if (!state.racing) return events;
    state.time += dt;

    const player = cars[0];
    const playerDrive = autoPlayer ? autopilot(player, dt) : drive;
    if (drive && drive.nitro && player.nitro >= 0.25 && player.nitroTime <= 0) {
      player.nitroTime = 1.2;
      player.nitro = Math.max(0, player.nitro - 0.25);
      events |= EVENT_NITRO;
    }
    stepCar(player, playerDrive, dt);
    for (let i = 1; i < cars.length; i += 1) stepCar(cars[i], aiDrive(cars[i], dt), dt);
    collideCars();

    // Lap bookkeeping, per car, on unwrapped race distance.
    for (const car of cars) {
      let delta = car.dist - (car.prevDist ?? car.dist);
      if (delta < -track.length / 2) delta += track.length;
      if (delta > track.length / 2) delta -= track.length;
      car.prevDist = car.dist;
      car.raceDist += delta;
      const lapFloat = car.raceDist / track.length;
      const lap = Math.floor(lapFloat);
      if (lap > car.lap) {
        const inLap = lapFloat - car.lap;
        const lapTime = state.time - car.lapStart;
        const crossedAll = CHECKPOINTS.every((c, k) => (car.checkpoints >> k) & 1);
        if (crossedAll && car.lap >= 0 && lapTime > 5) {
          car.lastLap = lapTime;
          if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
          car.lap = lap;
          car.lapStart = state.time;
          car.checkpoints = 0;
          if (car.isPlayer) events |= EVENT_LAP;
          if (car.lap >= GAME.laps && !car.finished) {
            car.finished = true;
            car.finishTime = state.time;
            if (car.isPlayer) events |= EVENT_FINISH;
          }
        } else {
          // Crossed the line without the checkpoints (cut the track or reversed over
          // it): ignore the lap, keep the checkpoints, stay on the old lap.
          car.raceDist = car.lap * track.length + car.dist;
        }
      } else {
        const inLap = lapFloat - car.lap;
        CHECKPOINTS.forEach((c, k) => {
          if (inLap > c) car.checkpoints |= 1 << k;
        });
      }
    }

    // Positions: finished cars first (by finish time), then by race distance.
    const ranked = [...cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.raceDist - a.raceDist;
    });
    ranked.forEach((car, i) => { car.position = i + 1; });
    state.leaderLap = Math.max(...cars.map((c) => c.lap));

    // Particles and skid marks fade.
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
    for (let i = skids.length - 1; i >= 0; i -= 1) {
      skids[i].life -= dt * 0.08;
      if (skids[i].life <= 0) skids.splice(i, 1);
    }
    for (const pad of pads) if (pad.flash > 0) pad.flash -= dt;

    if (state.padEvent) events |= EVENT_PAD;
    if (state.scrapeEvent) events |= EVENT_SCRAPE;

    // The race ends when the player finishes and the field settles (or 12 s later).
    if (player.finished) {
      state.overTimer += dt;
      const allDone = cars.every((c) => c.finished);
      if (allDone || state.overTimer > 12) {
        if (!state.over) {
          state.over = true;
          state.results = ranked.map((car) => ({
            name: car.isPlayer ? 'YOU' : `RIVAL ${car.index}`,
            color: car.color,
            time: car.finished ? car.finishTime : 0,
            bestLap: car.bestLap,
            finished: car.finished,
            isPlayer: car.isPlayer,
          }));
        }
      }
    }
    return events;
  }

  /** Start the countdown; the race itself begins when the lights go green. */
  function startCountdown() {
    placeOnGrid();
    state.countdown = 3.6;
    state.racing = false;
    state.time = 0;
  }

  /** Tick the countdown. Returns 'go' on the frame the lights turn green. */
  function tickCountdown(dt) {
    if (state.countdown <= 0) return null;
    const before = state.countdown;
    state.countdown -= dt;
    if (before > 0.6 && state.countdown <= 0.6) {
      state.racing = true;
      for (const car of cars) car.lapStart = 0;
      return 'go';
    }
    return null;
  }

  function countdownNumber() {
    if (state.countdown <= 0) return 0;
    if (state.countdown > 2.6) return 3;
    if (state.countdown > 1.6) return 2;
    if (state.countdown > 0.6) return 1;
    return 0; // GO
  }

  reset();
  return { state, reset, step, startCountdown, tickCountdown, countdownNumber, autopilot, track };
}
