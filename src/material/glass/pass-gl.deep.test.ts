import { describe, expect, test } from 'vitest';

import { LENS_FIXTURES, W, H, glContext, glRender, glRenderer } from '../../testing/glass-lens.js';
import type { Lens, RGB } from '../../testing/glass-lens.js';
import { TEXT_HELP } from './shader/glsl.js';

function withGl (run: (gl: WebGL2RenderingContext) => Promise<void> | void): (ctx: { skip: () => void }) => Promise<void> {
  return async (ctx) => {
    const gl = glContext();

    if (!gl) {
      console.warn('skipped: this headless engine gives no WebGL2 context');
      ctx.skip();
      return;
    }

    await run(gl);
  };
}

describe('the WebGL2 lens', () => {
  for (const fixture of LENS_FIXTURES) test.skipIf(!!fixture.help && !TEXT_HELP)(fixture.name, withGl((gl) => fixture.run(glRenderer(gl))));

  test('reads a scene uploaded top row first', withGl((gl) => {
    const lens: Lens = { cx: 120, cy: 80, halfW: 80, halfH: 50, radius: 16, glass: { strength: 80, bezel: 24 } };
    const scene = (x: number, y: number): RGB => [Math.round((x / W) * 255), Math.round((y / H) * 255), 40];

    expect(glRender(gl, scene, [lens], null, { flip: true })).toEqual(glRender(gl, scene, [lens]));
  }));
});
