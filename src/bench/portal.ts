// An experiment: a portal of sparks, made round by round from what the pictures showed (docs/history/TUNE-SPEED.md).
import { between, constant, curve, defaultSystem, gradient, growing, key, linearKeys, over, rgba, solid } from '../core/defaults';
import type { ParticleSystemConfig, Vec3 } from '../core/types';
import type { BenchCase } from './cases';

type Edit = (systems: ParticleSystemConfig[]) => void;
const xyz = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const add = (name: string, edit: (s: ParticleSystemConfig) => void): Edit => systems => {
  const s = defaultSystem(name);
  s.transform.position = xyz(0, 1.5, 0); s.transform.rotation = xyz(0, 0, 0);
  s.main.useAutoRandomSeed = false; s.main.randomSeed = 12345;
  s.renderer.material.blendingMode = 'Additive';
  edit(s);
  systems.push(s);
};
const on = (name: string, edit: (s: ParticleSystemConfig) => void): Edit => systems => edit(systems.find(s => s.name === name)!);

/** What each round changed, and why. Every round builds on those before it. */
export const ROUNDS: { why: string; edits: Edit[] }[] = [
  { why: '起點：一圈往外飛的橘色火花，加上繞行', edits: [
    add('Sparks', s => {
      Object.assign(s.main, { startLifetime: between(0.4, 0.9), startSpeed: between(0.5, 2), startSize: between(0.03, 0.07), startColor: solid(rgba(1, 0.55, 0.15)), maxParticles: 3000 });
      s.emission.rateOverTime = constant(700);
      Object.assign(s.shape, { shapeType: 'Circle', radius: 1.5, radiusThickness: 0 });
      Object.assign(s.velocityOverLifetime, { enabled: true, orbitalZ: constant(-2.5) });
      Object.assign(s.renderer, { renderMode: 'Stretch', velocityScale: 0.06, lengthScale: 1 });
      s.sizeOverLifetime = growing(curve(linearKeys(1, 0)));
    }),
  ] },
  { why: '火花太短太稀，沒有白熱的核心：加核心環，火花加長、加密', edits: [
    on('Sparks', s => {
      s.emission.rateOverTime = constant(1500); s.renderer.velocityScale = 0.14;
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 0.95, 0.7], [0.25, 1, 0.6, 0.2], [1, 0.8, 0.15, 0.03]], [[0, 1], [0.6, 0.8], [1, 0]])) };
      s.main.startColor = solid(rgba(1, 0.85, 0.7));
    }),
    add('Core', s => {
      Object.assign(s.main, { startLifetime: between(0.15, 0.35), startSpeed: constant(0), startSize: between(0.12, 0.28), startColor: solid(rgba(1, 0.55, 0.2)), maxParticles: 2000 });
      s.emission.rateOverTime = constant(900);
      Object.assign(s.shape, { shapeType: 'Circle', radius: 1.5, radiusThickness: 0.03 });
      Object.assign(s.velocityOverLifetime, { enabled: true, orbitalZ: constant(-2.5) });
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1], [1, 1, 0.4, 0.1]], [[0, 0], [0.2, 1], [1, 0]])) };
    }),
  ] },
  { why: '太整齊，像光碟：加被甩出去、會掉落的火花，與柔和的光暈；外圍火花變少', edits: [
    on('Sparks', s => { s.emission.rateOverTime = constant(1000); s.main.startLifetime = between(0.25, 0.7); s.main.startSpeed = between(0.2, 1.6); }),
    add('Flung', s => {
      Object.assign(s.main, { startLifetime: between(0.5, 1.3), startSpeed: between(1.5, 4), startSize: between(0.025, 0.06), startColor: solid(rgba(1, 0.7, 0.35)), gravityModifier: constant(0.6), simulationSpace: 'World', maxParticles: 1000 });
      s.emission.rateOverTime = constant(170);
      Object.assign(s.shape, { shapeType: 'Circle', radius: 1.5, radiusThickness: 0, randomDirectionAmount: 0.15 });
      Object.assign(s.velocityOverLifetime, { enabled: true, orbitalZ: curve([key(0, -2.5, 0), key(0.35, 0, 0), key(1, 0, 0)]) });
      Object.assign(s.renderer, { renderMode: 'Stretch', velocityScale: 0.07, lengthScale: 1 });
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 0.95, 0.75], [0.4, 1, 0.55, 0.15], [1, 0.7, 0.1, 0.02]], [[0, 1], [0.7, 0.9], [1, 0]])) };
      s.sizeOverLifetime = growing(curve(linearKeys(1, 0.3)));
    }),
    add('Glow', s => {
      Object.assign(s.main, { startLifetime: between(0.4, 0.8), startSpeed: constant(0), startSize: between(0.7, 1.3), startColor: solid(rgba(1, 0.35, 0.08, 0.09)) });
      s.emission.rateOverTime = constant(90);
      Object.assign(s.shape, { shapeType: 'Circle', radius: 1.5, radiusThickness: 0 });
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1]], [[0, 0], [0.4, 1], [1, 0]])) };
      s.renderer.sortingOrder = -1;
    }),
  ] },
  { why: '核心像珠子、甩出的火花太少太短：核心改成拉長的細線，火花加倍並拉長', edits: [
    on('Core', s => {
      Object.assign(s.main, { startSize: between(0.05, 0.12), startLifetime: between(0.2, 0.45) });
      s.emission.rateOverTime = constant(1100);
      s.shape.radiusThickness = 0.05;
      Object.assign(s.renderer, { renderMode: 'Stretch', velocityScale: 0.12, lengthScale: 1 });
    }),
    on('Flung', s => {
      s.emission.rateOverTime = constant(420);
      Object.assign(s.main, { startSpeed: between(1.2, 5), startLifetime: between(0.4, 1.4) });
      s.renderer.velocityScale = 0.11;
      s.velocityOverLifetime.orbitalZ = curve([key(0, -3.5, 0), key(0.5, 0, 0), key(1, 0, 0)]);
    }),
    on('Glow', s => { s.main.startColor = solid(rgba(1, 0.35, 0.08, 0.07)); s.emission.rateOverTime = constant(160); }),
  ] },
];

const systems = (round: number) => { const all: ParticleSystemConfig[] = []; for (const r of ROUNDS.slice(0, round)) for (const e of r.edits) e(all); return all; };
export const portalCase = (round: number): BenchCase => ({
  id: `portal-${String(round).padStart(2, '0')}`, group: '火花傳送門', title: ROUNDS[round - 1].why, systems: systems(round), steps: [10, 30, 60, 90, 120, 180],
  camera: { position: xyz(0, 1.5, -6), target: xyz(0, 1.5, 0) }, background: '#0b0d14', random: true, play: false, prefab: '', move: { velocity: xyz(0, 0, 0), acceleration: xyz(0, 0, 0) },
});
