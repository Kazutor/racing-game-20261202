// The screenshot scenes behind ?shot=start|play|action|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by the autopilot, so the
// frame is what a real race looks like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 0;
const PLAY_SECONDS = 34;
const ACTION_SECONDS = 8;
const END_LIMIT_SECONDS = 300;

/**
 * Set `world` to the named scene and return the screen to draw over it, the best time to
 * show, and the camera to use ({mode: 'grid'|'follow', zoom}).
 */
export function stageShot(name, world) {
  const state = world.state;
  if (name !== 'play' && name !== 'action' && name !== 'end') {
    world.reset();
    world.startCountdown();
    // Title: the grid, lights off, camera pulled back over the start straight.
    return { screen: SCREEN_TITLE, best: 0, camera: { mode: 'grid', zoom: 0.62 } };
  }
  world.startCountdown();
  // Run the countdown out, then race with the autopilot driving the player.
  const limit = name === 'end' ? END_LIMIT_SECONDS : name === 'action' ? ACTION_SECONDS : PLAY_SECONDS;
  const totalSteps = Math.floor(limit / STEP) + Math.floor(3.6 / STEP);
  for (let index = 0; index < totalSteps; index += 1) {
    world.tickCountdown(STEP);
    if (state.racing) {
      const events = world.step(STEP, null, true);
      if (name === 'end' && state.over) break;
    }
  }
  if (name === 'action') {
    // Freeze the frame mid-boost: nitro flame lit, drifting through a corner.
    const player = state.cars[0];
    player.nitroTime = 1.2;
    player.drifting = true;
    return { screen: SCREEN_PLAY, best: state.cars[0].bestLap, camera: { mode: 'follow', zoom: 0.72 } };
  }
  if (name === 'end' || state.over) {
    return { screen: SCREEN_OVER, best: state.cars[0].bestLap, camera: { mode: 'follow', zoom: 0.85 } };
  }
  return { screen: SCREEN_PLAY, best: state.cars[0].bestLap, camera: { mode: 'follow', zoom: 0.85 } };
}
