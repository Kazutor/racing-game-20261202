// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between five screens: title, countdown, play, paused and results.
//
// ?seed=N fixes the race. ?shot=start|play|action|end (with &seed=N) stages that scene
// instead of running the loop, paints it twice and sets window.__shotReady for a screenshot.

import { BEST_KEY, GAME, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_FINISH, EVENT_LAP, EVENT_NITRO, EVENT_PAD, EVENT_SCRAPE } from './world.js';
import { ACTION_CONFIRM, ACTION_NITRO, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_COUNTDOWN, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const random = createRandom(seed);
const world = createWorld(random);
const renderer = createRenderer(canvas, createRandom(seed + 1));
renderer.buildDecor(world);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseFloat(window.localStorage.getItem(BEST_KEY) ?? '0') || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best time then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  const player = world.state.cars[0];
  if (scene.camera.mode === 'grid') {
    const start = world.state.track.pts[0];
    // Frame the grid below the title panel: look from above the start line.
    renderer.setCamera(start.x, start.y - 330, scene.camera.zoom);
  } else {
    const ahead = 90;
    renderer.setCamera(
      player.x + Math.cos(player.angle) * ahead,
      player.y + Math.sin(player.angle) * ahead,
      scene.camera.zoom,
    );
  }
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let lastCount = 4;
  let drive = { throttle: 0, steer: 0, drift: false, nitro: false };

  // Screen readers (and anyone watching the page's text) hear the screen changes and the laps.
  function announce(message) {
    status.textContent = message;
  }

  function startRace() {
    audio.unlock();
    world.startCountdown();
    screen = SCREEN_COUNTDOWN;
    lastCount = 4;
    announce(`${GAME.name}. Lights out in three.`);
  }

  function finishRace() {
    screen = SCREEN_OVER;
    const player = world.state.cars[0];
    if (player.finished && (best === 0 || player.finishTime < best)) {
      best = player.finishTime;
      saveBest(best);
    }
    audio.engineOff();
    audio.fanfare();
    announce(`Race over. You finished P${player.position}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    drive.nitro = Boolean(actions & ACTION_NITRO);
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startRace();
    else if (actions & ACTION_RESTART && (screen === SCREEN_PLAY || screen === SCREEN_PAUSED || screen === SCREEN_OVER || screen === SCREEN_COUNTDOWN)) startRace();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.engineOff();
      announce('Paused.');
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Racing.');
    }
  }

  function step() {
    if (screen === SCREEN_COUNTDOWN) {
      const go = world.tickCountdown(STEP);
      const n = world.countdownNumber();
      if (n !== lastCount) {
        lastCount = n;
        if (n > 0) audio.countBeep(false);
      }
      if (go === 'go') {
        screen = SCREEN_PLAY;
        audio.countBeep(true);
        announce('Go! Race!');
      }
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    drive.throttle = input.throttle();
    drive.steer = input.steer();
    drive.drift = input.drifting();
    const events = world.step(STEP, drive, false);
    const player = world.state.cars[0];
    audio.engine(Math.abs(player.speed) / player.topSpeed, player.drifting, player.offTrack, player.nitroTime > 0);
    if (events & EVENT_LAP) {
      audio.lapChime();
      announce(`Lap ${player.lap + 1} of ${GAME.laps}.`);
    }
    if (events & EVENT_PAD) audio.nitro();
    if (events & EVENT_NITRO) audio.nitro();
    if (events & EVENT_SCRAPE) audio.scrape();
    if (events & EVENT_FINISH) announce('Finished!');
    if (world.state.over) finishRace();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_COUNTDOWN || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_COUNTDOWN || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    // Camera follows the player, looking ahead down the road.
    const player = world.state.cars[0];
    const look = 110 + Math.abs(player.speed) * 0.18;
    renderer.setCamera(
      player.x + Math.cos(player.angle) * look,
      player.y + Math.sin(player.angle) * look,
      0.85,
    );
    renderer.draw(world.state, screen, best);
    window.__raceScreen = screen;
  }

  // Leaving the tab pauses a running race rather than letting rivals drive off unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.engineOff();
      announce('Paused.');
    }
  });

  announce(`${GAME.name}. Press Space or click to race.`);
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();

// A handle the playtest driver reads: the screen and the world state.
window.__race = {
  get screen() {
    return window.__raceScreen || 'title';
  },
  world,
};
