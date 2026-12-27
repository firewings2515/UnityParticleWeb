import { between, constant, curve, defaultBurst, defaultSubEmitter, defaultSystem, gradient, key, linearKeys, makeEffect, over, rgba, smoothKeys, solid, growing, spinning } from './defaults';
import type { EffectFile, ParticleSystemConfig } from './types';

function system(name: string, edit: (s: ParticleSystemConfig) => void): ParticleSystemConfig {
  const s = defaultSystem(name);
  edit(s);
  return s;
}

function sheet(s: ParticleSystemConfig) {
  Object.assign(s.textureSheetAnimation, { enabled: true, numTilesX: 4, numTilesY: 4 });
  s.renderer.material.flipbookBlending = true;
}

const burst = (n: number) => ({ ...defaultBurst(), count: constant(n) });

const smokeSystem = (name = 'Smoke') => system(name, (s) => {
  Object.assign(s.main, {
    startLifetime: between(3, 4.5), startSpeed: between(0.8, 1.4), startSize: between(0.9, 1.5),
    startRotation: between(0, 360), startColor: solid(rgba(0.62, 0.62, 0.64, 0.55)), gravityModifier: constant(-0.02),
  });
  s.emission.rateOverTime = constant(14);
  Object.assign(s.shape, { angle: 10, radius: 0.25 });
  s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 0.75, 0.75, 0.75], [1, 1, 1, 1]], [[0, 0], [0.15, 1], [0.5, 0.6], [1, 0]])) };
  s.sizeOverLifetime = growing(curve(smoothKeys([[0, 0.3], [0.4, 0.7], [1, 1]]), 2));
  s.rotationOverLifetime = spinning(between(-25, 25));
  sheet(s);
  s.renderer.material.baseMap = 'builtin:Smoke 4x4';
  s.renderer.sortMode = 'OldestInFront';
});

const fire = () => makeEffect('Fire', [
  system('Flames', (s) => {
    Object.assign(s.main, {
      startLifetime: between(0.7, 1.3), startSpeed: between(1.8, 3), startSize: between(0.8, 1.3), startRotation: between(-25, 25),
    });
    s.emission.rateOverTime = constant(38);
    Object.assign(s.shape, { angle: 6, radius: 0.28 });
    s.colorOverLifetime = { enabled: true, color: over(gradient(
      [[0, 1, 0.78, 0.36], [0.35, 1, 0.45, 0.1], [0.75, 0.75, 0.14, 0.03], [1, 0.25, 0.03, 0.01]], [[0, 0], [0.12, 0.8], [0.6, 0.55], [1, 0]])) };
    s.sizeOverLifetime = growing(curve(smoothKeys([[0, 0.55], [0.25, 1], [1, 0.25]])));
    s.rotationOverLifetime = spinning(between(-40, 40));
    sheet(s);
    Object.assign(s.renderer.material, { baseMap: 'builtin:Flame 4x4', blendingMode: 'Additive' });
  }),
  system('Embers', (s) => {
    Object.assign(s.main, {
      startLifetime: between(1, 2.2), startSpeed: between(1.5, 3.5), startSize: between(0.02, 0.05),
      startColor: solid(rgba(1, 0.6, 0.2)), gravityModifier: constant(-0.05),
    });
    s.emission.rateOverTime = constant(14);
    Object.assign(s.shape, { angle: 18, radius: 0.3 });
    s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1], [1, 1, 0.3, 0.1]], [[0, 1], [0.7, 1], [1, 0]])) };
    Object.assign(s.renderer, { renderMode: 'Stretch', velocityScale: 0.03, lengthScale: 1, sortingOrder: 1 });
    Object.assign(s.renderer.material, { blendingMode: 'Additive', emission: true, emissionMap: 'builtin:Default-Particle', emissionColor: rgba(1, 0.45, 0.1), emissionIntensity: 1 });
  }),
]);

const explosion = () => {
  const once = (s: ParticleSystemConfig) => { s.main.duration = 3.5; s.transform.position.y = 1.4; };
  return makeEffect('Explosion', [
    system('Flash', (s) => {
      once(s);
      Object.assign(s.main, { startLifetime: constant(0.18), startSpeed: constant(0), startSize: constant(6), startColor: solid(rgba(1, 0.85, 0.6)) });
      s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [burst(1)] };
      s.shape.enabled = false;
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1], [1, 1, 0.5, 0.2]], [[0, 1], [1, 0]])) };
      Object.assign(s.renderer, { sortingOrder: 3, maxParticleSize: 2 });
      s.renderer.material.blendingMode = 'Additive';
    }),
    system('Fireball', (s) => {
      once(s);
      Object.assign(s.main, { startLifetime: between(0.5, 0.95), startSpeed: between(1.5, 5), startSize: between(1.2, 2.2), startRotation: between(0, 360) });
      s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [burst(28)] };
      Object.assign(s.shape, { shapeType: 'Sphere', radius: 0.35 });
      s.colorOverLifetime = { enabled: true, color: over(gradient(
        [[0, 1, 0.85, 0.5], [0.3, 1, 0.5, 0.14], [0.7, 0.6, 0.12, 0.03], [1, 0.15, 0.03, 0.02]], [[0, 0.9], [0.5, 0.7], [1, 0]])) };
      s.sizeOverLifetime = growing(curve([key(0, 0.35, 4), key(1, 1, 0)]));
      s.rotationOverLifetime = spinning(between(-60, 60));
      sheet(s);
      Object.assign(s.renderer.material, { baseMap: 'builtin:Smoke 4x4', blendingMode: 'Additive' });
      s.renderer.sortingOrder = 1;
    }),
    system('Sparks', (s) => {
      once(s);
      Object.assign(s.main, { startLifetime: between(0.5, 1.3), startSpeed: between(5, 13), startSize: between(0.03, 0.08), startColor: solid(rgba(1, 0.75, 0.35)), gravityModifier: constant(1) });
      s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [burst(70)] };
      Object.assign(s.shape, { shapeType: 'Sphere', radius: 0.2 });
      s.sizeOverLifetime = growing(curve(linearKeys(1, 0)));
      Object.assign(s.renderer, { renderMode: 'Stretch', velocityScale: 0.06, lengthScale: 1, sortingOrder: 2 });
      Object.assign(s.renderer.material, { blendingMode: 'Additive', emission: true, emissionMap: 'builtin:Default-Particle', emissionColor: rgba(1, 0.5, 0.15), emissionIntensity: 1.5 });
    }),
    (() => {
      const s = smokeSystem('Smoke');
      once(s);
      Object.assign(s.main, { startDelay: constant(0.08), startLifetime: between(1.8, 3), startSpeed: between(0.6, 1.8), startSize: between(1.2, 1.9), startColor: solid(rgba(0.45, 0.43, 0.42, 0.9)) });
      s.emission = { enabled: true, rateOverTime: constant(0), rateOverDistance: constant(0), bursts: [burst(20)] };
      Object.assign(s.shape, { shapeType: 'Sphere', radius: 0.5 });
      return s;
    })(),
  ]);
};

/** Rockets that trail sparks and burst into stars with trails, by way of sub-emitters. */
const fireworks = () => {
  const add = (s: ParticleSystemConfig) => { Object.assign(s.renderer.material, { baseMap: 'builtin:Default-Particle', blendingMode: 'Additive' }); };
  return makeEffect('Fireworks', [
    system('Rocket', (s) => {
      Object.assign(s.main, { startLifetime: between(1.1, 1.4), startSpeed: between(5.5, 6.5), startSize: constant(0.14), startColor: solid(rgba(1, 0.85, 0.55, 1)), gravityModifier: constant(0.5), simulationSpace: 'World' });
      s.emission.rateOverTime = constant(1.2);
      Object.assign(s.shape, { angle: 9, radius: 0.4 });
      s.subEmitters = { enabled: true, items: [defaultSubEmitter('Sparks'), { ...defaultSubEmitter('Stars'), type: 'Death' }] };
      add(s);
    }),
    system('Sparks', (s) => {
      s.depth = 1;
      Object.assign(s.main, { startLifetime: between(0.25, 0.6), startSpeed: between(0.1, 0.5), startSize: between(0.05, 0.1), startColor: solid(rgba(1, 0.6, 0.25, 1)), gravityModifier: constant(0.3), simulationSpace: 'World' });
      s.emission.rateOverTime = constant(70);
      Object.assign(s.shape, { shapeType: 'Sphere', radius: 0.02 });
      s.sizeOverLifetime = growing(curve(linearKeys(1, 0)));
      add(s);
    }),
    system('Stars', (s) => {
      s.depth = 1;
      Object.assign(s.main, { startLifetime: between(1, 1.6), startSpeed: between(2.6, 3.6), startSize: constant(0.1), startColor: { ...solid(rgba(1, 1, 1, 1)), mode: 'TwoColors', colorMin: rgba(1, 0.35, 0.25, 1), colorMax: rgba(0.45, 0.6, 1, 1) }, gravityModifier: constant(0.25), simulationSpace: 'World' });
      s.emission.rateOverTime = constant(0);
      s.emission.bursts = [burst(70)];
      Object.assign(s.shape, { shapeType: 'Sphere', radius: 0.05, radiusThickness: 0 });
      Object.assign(s.limitVelocityOverLifetime, { enabled: true, limit: constant(0.6), dampen: 0.06 });
      s.colorOverLifetime = { enabled: true, color: over(gradient([[0, 1, 1, 1]], [[0, 1], [0.6, 1], [1, 0]])) };
      Object.assign(s.trails, { enabled: true, lifetime: constant(0.25), minVertexDistance: 0.08, widthOverTrail: curve(linearKeys(1, 0)) });
      add(s); Object.assign(s.renderer.trailMaterial, { baseMap: '', blendingMode: 'Additive' });
    }),
  ]);
};

export const PRESETS: Record<string, () => EffectFile> = {
  'Particle System（預設）': () => makeEffect('New Effect', [defaultSystem()]),
  '火焰 Fire': fire,
  '煙霧 Smoke': () => makeEffect('Smoke', [smokeSystem()]),
  '爆炸 Explosion': explosion,
  '煙火 Fireworks（Sub Emitters）': fireworks,
};
