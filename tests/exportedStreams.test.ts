import { expect, it } from 'vitest';
import { defaultSystem, loadProblems, parseEffect } from '../src/core/defaults';

const file = (version: number, unity: boolean, on: boolean) => {
  const s = defaultSystem('A'); Object.assign(s.renderer, { customStreams: on, vertexStreams: ['Position', 'Color', 'UV', 'AnimFrame'] }); s.renderer.material.shader = 'Mine';
  return parseEffect(JSON.stringify({ format: 'unity-particle-web', version, name: 'x', systems: [s], shaders: [{ name: 'Mine', source: 'Shader "Mine" {}' }], ...(unity ? { notes: [] } : {}) })).systems[0].renderer;
};
const told = () => loadProblems().some(p => p.includes('Custom Vertex Streams'));
it('says when an old export cannot tell whether Custom Vertex Streams was on, and leaves it as it is', () => {
  expect(file(9, true, true).customStreams).toBe(true); expect(told()).toBe(true);
  file(9, true, false); expect(told()).toBe(false);
  file(9, false, true); expect(told()).toBe(false);
  expect(file(10, true, true).customStreams).toBe(true); expect(told()).toBe(false);
});
