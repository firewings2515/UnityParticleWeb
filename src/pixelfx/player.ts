// Port of PixelFxPlayer.cs from BaronCyrus/PixelEffects (MIT, Copyright (c) 2026 BaronCyrus): the playback logic only.
import type { FxAsset, Hit, PlayerSettings } from './unityAsset';

type Clip = Pick<FxAsset, 'frameRate' | 'loop' | 'hits'> & { frames: { length: number } };

export class PixelFxPlayer {
  time = 0;
  /** The frame on show, or -1 for none. */
  frame = -1;
  playing = false;
  paused = false;
  /** False once whenFinished has hidden, deactivated or destroyed the object. */
  visible = true;
  private freezeLeft = 0;
  private waitLeft = 0;
  private nextHit = 0;

  constructor(readonly fx: Clip, public settings: PlayerSettings, private onHit?: (h: Hit) => void) {}

  get duration() { return this.fx.frames.length / this.fx.frameRate; }
  get frozen() { return this.freezeLeft > 0; }
  get looping() { const m = this.settings.loopMode; return m === 'Loop' || (m === 'Auto' && this.fx.loop); }

  frameAt(time: number) {
    return Math.max(0, Math.min(this.fx.frames.length - 1, Math.floor(time * this.fx.frameRate + 1e-4)));
  }

  play() {
    this.time = this.freezeLeft = this.waitLeft = this.nextHit = 0;
    this.paused = false;
    this.playing = this.visible = true;
    this.frame = 0;
  }

  seek(seconds: number) {
    const d = this.duration;
    this.time = this.looping ? ((seconds % d) + d) % d : Math.max(0, Math.min(d, seconds));
    this.freezeLeft = this.waitLeft = this.nextHit = 0;
    const { hits } = this.fx;
    while (this.nextHit < hits.length && hits[this.nextHit].time < this.time) this.nextHit++;
    this.frame = this.frameAt(this.time);
  }

  /** Update(): real time in, scaled by speed. */
  update(dt: number) { if (this.playing && !this.paused) this.tick(dt * this.settings.speed); }

  tick(dt: number) {
    if (!this.playing || dt <= 0) return;
    if (this.freezeLeft > 0) {
      this.freezeLeft -= dt;
      if (this.freezeLeft > 0) return;
      dt = -this.freezeLeft;
      this.freezeLeft = 0;
    }
    if (this.waitLeft > 0) {
      this.waitLeft -= dt;
      if (this.waitLeft > 0) return;
      dt = -this.waitLeft;
      this.waitLeft = this.time = this.nextHit = 0;
    }
    const length = this.duration;
    this.time += dt;
    this.raiseHits();
    if (this.freezeLeft <= 0 && this.time >= length) {
      if (!this.looping) {
        this.frame = this.fx.frames.length - 1;
        this.playing = false;
        this.visible = this.settings.whenFinished === 'None';
        return;
      }
      if (!this.fx.loop && this.settings.repeatDelay > 0) {
        this.waitLeft = this.settings.repeatDelay;
        this.frame = -1;
        return;
      }
      this.time %= length;
      this.nextHit = 0;
      this.raiseHits();
    }
    this.frame = this.frameAt(this.time);
  }

  private raiseHits() {
    const { hits } = this.fx;
    while (this.nextHit < hits.length && hits[this.nextHit].time <= this.time) {
      const hit = hits[this.nextHit++];
      this.onHit?.(hit);
      if (this.settings.hitStop && hit.freeze > 0) {
        this.time = hit.time;
        this.freezeLeft = hit.freeze;
        break;
      }
    }
  }
}
