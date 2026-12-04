// Component modules register nothing, so tests import this (warn-and-skip, like the root)
import { setGlassGuard } from '../material/glass/guard.js';
import { defineAll } from '../register.js';

defineAll({ strict: false });
// A slow test machine would step the guard and change what other tests see; the guard's tests turn it on
setGlassGuard(false);
