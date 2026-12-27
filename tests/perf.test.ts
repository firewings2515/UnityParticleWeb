import { expect, it } from 'vitest';
import { constant } from '../src/core/defaults';
import { PRESETS } from '../src/core/presets';
import { makeBuffers, ParticleSim } from '../src/core/simulation';

it('steps and writes 10k sorted, fully animated particles within a 60 Hz frame', () => {
  const s = PRESETS['煙霧 Smoke']().systems[0];
  s.main.maxParticles = 10000; s.main.startLifetime = constant(5); s.emission.rateOverTime = constant(3000);
  s.renderer.sortMode = 'Distance';
  const sim = new ParticleSim(s, 1), n = 10000;
  sim.seek(4);
  const out = makeBuffers(n);
  const times: number[] = [];
  for (let i = 0; i < 60; i++) { const t = performance.now(); sim.step(); sim.write(out, { x: 0, y: 2, z: -6 }); times.push(performance.now() - t); }
  const median = times.sort((a, b) => a - b)[30];
  console.log(`10k particles: ${median.toFixed(2)} ms/frame`);
  expect(sim.count).toBe(n);
  expect(median).toBeLessThan(16);
});
