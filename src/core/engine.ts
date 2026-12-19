import { clamp } from '../utilities/index.js';
import { LOG_PREFIX } from '../registry/tags.js';

export interface DropletComponent {
  frame(dt: number): boolean;
  // Called instead of frame() when present, for work that wraps every frame
  runFrame?(dt: number): boolean;
  frameDt?: number;
  colorEasing?: boolean;
  lightMoving?: boolean;
  // Caustics alone keep it awake, so a resting body steps once per caustic step instead of every frame
  causticsPlaying?: boolean;
  // ms the last frame() that returned took
  frameCost?: number;
  // s; set only on the tick after a cold wake: the observed frame interval, a floor for that step
  wakeDt?: number;
  // The last frame only moved resting motion, which can wait a frame once the frame budget is spent
  deferrable?: boolean;
}

// Returns true to ask for another frame; dt is the tick's clamped step in s
export type AfterFrameCallback = (dt: number, now: number) => boolean;

export interface AfterFrameHandle {
  // Asks for one more frame, waking the loop if it sleeps
  request(): void;
  remove(): void;
}

interface AfterEntry {
  callback: AfterFrameCallback;
  // Set only when added during the after-phase, so it first runs on the next tick
  since: number;
}

// Share of the frame interval spent before resting motion yields
const BUDGET_SHARE = 0.5;

// Hz; steps count from the tick's rAF time, so a 60 Hz display runs every other tick
const CAUSTIC_HZ = 30;

class DropletEngine {

  private active = new Set<DropletComponent>();
  // A Set revisits an entry deleted and re-added mid-iteration, so a self-waking frame could spin forever
  private visited = new Set<DropletComponent>();
  // Woken by input since the last tick, so they step and paint before anything else
  private urgent = new Set<DropletComponent>();
  // Yielded last tick, so they run this tick whatever the budget
  private deferred = new Map<DropletComponent, number>();
  // Resting and awake only for caustics: parked until the caustic step changes, then due, run within the budget
  private slow = new Set<DropletComponent>();
  private due = new Set<DropletComponent>();
  private lastStep = -1;
  private tickNow: number | null = null;
  // The component in frame(), and whether a drop() inside it outranks the flags it raised
  private current: DropletComponent | null = null;
  private cancelled = false;
  readonly causticHz = CAUSTIC_HZ;
  private running = false;
  private scheduled = false;
  // The last tick ended with no component, so the next wake() is a cold wake even while after-callbacks tick
  private bodiless = true;
  private lastTime = 0;
  // s; the shortest recent frame interval, rising 5% a frame toward slower samples; 240 Hz until one is seen,
  // so a first wake never steps longer than one display frame
  private interval = 1 / 240;
  private fresh = false;
  // Runs after every component each tick; only the asking ones keep the loop awake
  private after = new Set<AfterEntry>();
  private asking = new Set<AfterEntry>();
  private tick = 0;
  private inAfter = false;
  private ticking = false;

  constructor () {
    this.loop    = this.loop.bind(this);
    this.onFrame = this.onFrame.bind(this);
  }

  wake (component: DropletComponent): void {
    if (this.bodiless) {
      this.bodiless = false;
      this.fresh    = true;
      this.lastTime = performance.now();
    }

    if (component === this.current) this.cancelled = false;

    this.slow.delete(component);
    this.due.delete(component);
    this.active.add(component);
    this.start();
  }

  // Inside a tick, from the tick's time, so every control painted in it shows the same step
  causticStep (): number {
    return Math.floor((this.tickNow ?? performance.now()) * CAUSTIC_HZ / 1000);
  }

  // Registering asks for one frame
  afterFrame (callback: AfterFrameCallback): AfterFrameHandle {
    const entry: AfterEntry = { callback, since: this.inAfter ? this.tick : -1 };

    this.after.add(entry);

    const request = (): void => {
      if (!this.after.has(entry)) return;

      this.asking.add(entry);
      this.start();
    };

    request();

    return {
      request,
      remove: () => {
        this.after.delete(entry);
        this.asking.delete(entry);
      },
    };
  }

  // Moves an awake component to the front of the next tick, for input that must paint first
  prioritize (component: DropletComponent): void {
    if (this.slow.delete(component) || this.due.delete(component)) {
      this.active.add(component);
    }

    if (this.active.has(component)) {
      this.urgent.add(component);
    }
  }

  drop (component: DropletComponent): void {
    if (component === this.current) this.cancelled = true;

    this.active.delete(component);
    this.urgent.delete(component);
    this.deferred.delete(component);
    this.slow.delete(component);
    this.due.delete(component);
  }

  // Ignored inside a tick, which shares current, cancelled, and visited with it
  loop (now: number): void {
    if (this.ticking) return;

    this.ticking = true;

    try {
      this.runTick(now);
    } finally {
      this.ticking = false;
    }
  }

  // dt is capped so a background-tab pause never becomes one giant step; mirrors isFrame() in material/glass/guard.ts
  private runTick (now: number): void {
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
    const step    = Math.floor(now * CAUSTIC_HZ / 1000);

    this.urgent  = new Set();
    this.tickNow = now;

    if (step !== this.lastStep) {
      for (const component of this.slow) this.due.add(component);

      this.slow.clear();
      this.lastStep = step;
    }

    let ranDue = false;

    for (const queue of [urgent, this.active, this.due]) {
      for (const component of queue) {
        const late = queue === this.due;

        if (this.visited.has(component) || (!late && !this.active.has(component))) continue;

        // At least one due control runs a tick, so a slow page still advances
        if (late) {
          if (ranDue && performance.now() - start > budget) break;

          ranDue = true;
          this.due.delete(component);
        } else if (component.deferrable && !component.lightMoving && !urgent.has(component) && !this.deferred.has(component) && performance.now() - start > budget) {
          this.deferred.set(component, dt);
          continue;
        }

        this.visited.add(component);

        const stepDt = Math.min(dt + (this.deferred.get(component) ?? 0), 0.033);
        this.deferred.delete(component);
        let keep = false;

        // paintBody reads frameDt and re-raises the flags that still hold
        component.frameDt         = stepDt;
        component.wakeDt          = wakeDt;
        component.colorEasing     = false;
        component.lightMoving     = false;
        component.causticsPlaying = false;

        const begin = performance.now();
        let failed  = false;

        this.current   = component;
        this.cancelled = false;

        try {
          keep = component.runFrame ? component.runFrame(stepDt) : component.frame(stepDt);
          component.frameCost = performance.now() - begin;
        } catch (error) {
          failed = true;
          console.error(`${LOG_PREFIX} frame error`, error);
        }

        this.current = null;

        // A failed frame's flags would retry it every tick; a wake() after it recovers it
        if (failed || this.cancelled) {
          this.drop(component);
        } else if (keep || component.colorEasing || component.lightMoving) {
          this.active.add(component);
        } else {
          this.active.delete(component);

          if (component.causticsPlaying) this.slow.add(component);
        }
      }
    }

    this.visited.clear();
    this.runAfter(dt, now);
    this.tick++;
    this.tickNow  = null;
    this.bodiless = this.active.size + this.slow.size + this.due.size === 0;

    if (!this.bodiless || this.asking.size > 0) {
      this.schedule();
    } else {
      this.running = false;
    }
  }

  private start (): void {
    if (this.running) return;

    this.running  = true;
    this.fresh    = true;
    this.lastTime = performance.now();
    this.schedule();
  }

  // One pending frame at most, even when loop() is called from outside
  private schedule (): void {
    if (this.scheduled) return;

    this.scheduled = true;
    requestAnimationFrame(this.onFrame);
  }

  private onFrame (now: number): void {
    this.scheduled = false;
    this.loop(now);
  }

  private runAfter (dt: number, now: number): void {
    this.inAfter = true;

    for (const entry of this.after) {
      if (entry.since === this.tick) continue;

      // A request() made inside the callback survives a false return
      this.asking.delete(entry);

      try {
        if (entry.callback(dt, now) && this.after.has(entry)) this.asking.add(entry);
      } catch (error) {
        this.asking.delete(entry);
        console.error(`${LOG_PREFIX} after-frame error`, error);
      }
    }

    this.inAfter = false;
  }

}

export const engine = new DropletEngine();
