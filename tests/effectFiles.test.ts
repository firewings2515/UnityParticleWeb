import { expect, test } from 'vitest';
import { loadIgnored, loadProblems, parseEffect } from '../src/core/defaults';
import { PRESETS } from '../src/core/presets';
import { slim } from '../src/core/slim';

test.each(Object.keys(PRESETS))('a slim file is the same effect: %s', name => {
  const whole = PRESETS[name](), text = JSON.stringify(slim(whole));
  expect(text.length).toBeLessThan(JSON.stringify(whole).length / 3);
  expect(parseEffect(text)).toEqual(parseEffect(JSON.stringify(whole)));
  expect([...loadProblems(), ...loadIgnored()]).toEqual([]);
});

test('slips in a file written by hand are told', () => {
  parseEffect(JSON.stringify({ format: 'unity-particle-web', version: 1, name: 'A', systems: [{ name: 'S', main: { startLifetime: 2, startSped: { constantMax: 3 }, loop: 'yes' }, shape: { shapeType: 'Spere' } }] }));
  expect(loadIgnored()).toEqual([
    'S：loop 應該是true／false，不是文字，沒有讀入',
    'S：startLifetime 應該是物件，不是數字，沒有讀入；固定值寫成 { "constantMax": 2 }',
    'S：main.startSped 不是這裡的欄位，沒有讀入']);
  expect(loadProblems().join()).toContain('Spere');
  parseEffect(JSON.stringify(PRESETS['煙霧 Smoke']()));
  expect(loadIgnored()).toEqual([]);
});

const read = (system: object, top: object = {}) => { const e = parseEffect(JSON.stringify({ format: 'unity-particle-web', version: 1, name: 'A', systems: [{ name: 'S', ...system }], ...top })); return { e, said: [...loadProblems(), ...loadIgnored()].join('\n') }; };
test.each<[string, object, string]>([
  ['half a gradient', { main: { startColor: { mode: 'Gradient', gradientMax: { colorKeys: [{ time: 0, r: 1, g: 0, b: 0 }] } } } }, 'alphaKeys'],
  ['a curve without its mode', { main: { startSize: { curveMax: [{ time: 0, value: 1 }] } } }, 'mode'],
  ['a gradient without its mode', { main: { startColor: { gradientMax: { colorKeys: [{ time: 0, r: 1, g: 0, b: 0 }], alphaKeys: [{ time: 0, alpha: 1 }] } } } }, 'mode'],
  ['other names in a key', { main: { startSize: { mode: 'Curve', curveMax: [{ t: 0, v: 1 }] } } }, 'time'],
  ['a number for a list of numbers', { renderer: { material: { properties: [{ name: '_Cutoff', value: 0.5 }] } } }, '_Cutoff'],
  ['one entry for a list', { emission: { bursts: { time: 0 } } }, 'bursts'],
  ['a stream that is not there', { renderer: { vertexStreams: ['Position', 'Colour'] } }, 'Colour'],
])('says what it does not read: %s', (_, system, word) => { expect(read(system).said).toContain(word); });
test('says so of the outermost fields, and not of a state that takes no time', () => {
  expect(read({}, { sytems: [] }).said).toContain('sytems');
  expect(read({ source: { kind: 'SkinnedMeshRenderer', states: [{ name: 'State', duration: 0 }] } }).said).toBe('');
});
test('slim keeps names that are like the default ones', () => {
  const { e } = read({ source: { states: [{ name: 'State' }, { name: 'State 1' }] }, textureSheetAnimation: { sprites: [{ name: 'Sprite 2' }, { name: 'Sprite 1' }] } });
  expect(parseEffect(JSON.stringify(slim(e)))).toEqual(e);
});
