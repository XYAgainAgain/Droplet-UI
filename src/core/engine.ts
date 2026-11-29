import { clamp } from '../utilities/index.js';
import { LOG_PREFIX } from '../registry/tags.js';

export interface DropletComponent {
  frame(dt: number): boolean;
  // Called instead of frame() when present, for work that wraps every frame
  runFrame?(dt: number): boolean;
  frameDt?: number;
  colorEasing?: boolean;
  lightMoving?: boolean;
  // ms the last frame() that returned took
  frameCost?: number;
  // s; set only on the tick after a cold wake: the observed frame interval, a floor for that step
  wakeDt?: number;
  // The last frame only moved resting motion, which can wait a frame once the frame budget is spent
  deferrable?: boolean;
}

// Share of the frame interval spent before resting motion yields
const BUDGET_SHARE = 0.5;

class DropletEngine {

  private active = new Set<DropletComponent>();
  // A Set revisits an entry deleted and re-added mid-iteration, so a self-waking frame could spin forever
  private visited = new Set<DropletComponent>();
  // Woken by input since the last tick, so they step and paint before anything else
  private urgent = new Set<DropletComponent>();
  // Yielded last tick, so they run this tick whatever the budget
  private deferred = new Map<DropletComponent, number>();
  private running = false;
  private lastTime = 0;
  // s; the shortest recent frame interval, rising 5% a frame toward slower samples; 240 Hz until one is seen,
  // so a first wake never steps longer than one display frame
  private interval = 1 / 240;
  private fresh = false;

  constructor () {
    this.loop = this.loop.bind(this);
  }

  wake (component: DropletComponent): void {
    this.active.add(component);

    if (!this.running) {
      this.running  = true;
      this.fresh    = true;
      this.lastTime = performance.now();
      requestAnimationFrame(this.loop);
    }
  }

  // Moves an awake component to the front of the next tick, for input that must paint first
  prioritize (component: DropletComponent): void {
    if (this.active.has(component)) {
      this.urgent.add(component);
    }
  }

  drop (component: DropletComponent): void {
    this.active.delete(component);
    this.urgent.delete(component);
    this.deferred.delete(component);
  }

  // dt is capped so a background-tab pause never becomes one giant step
  loop (now: number): void {
    const elapsed = (now - this.lastTime) / 1000;
    const dt      = clamp(elapsed, 0, 0.033);
    // A frame stamped at or just after the wake steps about 0 s, which paints nothing a press did
    const wakeDt  = this.fresh ? this.interval : undefined;

    if (!this.fresh && elapsed > 0) {
      this.interval = Math.min(this.interval * 1.05, clamp(elapsed, 0.002, 0.033));
    }

    this.fresh    = false;
    this.lastTime = now;

    const start   = performance.now();
    const budget  = this.interval * 1000 * BUDGET_SHARE;
    const urgent  = this.urgent;

    this.urgent = new Set();

    for (const queue of [urgent, this.active]) {
      for (const component of queue) {
        if (this.visited.has(component) || !this.active.has(component)) continue;

        if (component.deferrable && !component.lightMoving && !urgent.has(component) && !this.deferred.has(component) && performance.now() - start > budget) {
          this.deferred.set(component, dt);
          continue;
        }

        this.visited.add(component);

        const step = Math.min(dt + (this.deferred.get(component) ?? 0), 0.033);
        this.deferred.delete(component);
        let keep = false;

        // paintBody reads frameDt and re-raises colorEasing while a fill crossfades, lightMoving while caustics play
        component.frameDt     = step;
        component.wakeDt      = wakeDt;
        component.colorEasing = false;
        component.lightMoving = false;

        const begin = performance.now();

        try {
          keep = component.runFrame ? component.runFrame(step) : component.frame(step);
          component.frameCost = performance.now() - begin;
        } catch (error) {
          console.error(`${LOG_PREFIX} frame error`, error);
        }

        if (!keep && !component.colorEasing && !component.lightMoving) {
          this.active.delete(component);
        }
      }
    }

    this.visited.clear();

    if (this.active.size > 0) {
      requestAnimationFrame(this.loop);
    } else {
      this.running = false;
    }
  }

}

export const engine = new DropletEngine();
