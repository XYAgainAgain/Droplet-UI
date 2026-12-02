import { engine } from 'droplet-ui';

/* Calls draw(now) from the engine's after-phase while it returns true or request() asks; returns { request, remove } */
export function engineDriver (draw) {
  return engine.afterFrame((_dt, now) => draw(now));
}
