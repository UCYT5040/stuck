export interface PlayMusicOptions {
  loop?: boolean;
  offsetSec?: number;
}

export interface PlaySfxOptions {
  volume?: number;
  playbackRate?: number;
}

interface PendingPlay {
  name: string;
  loop: boolean;
  offsetSec: number;
}

interface PendingTransition {
  requestTime: number;
  transitionTime: number;
  nextTrack: string;
  nextSource: AudioBufferSourceNode;
  nextDuration: number;
  nextLoop: boolean;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function stopAndDisconnect(source: AudioBufferSourceNode | null): void {
  if (!source) return;
  try {
    source.stop();
  } catch {
    // Source may have already stopped or not started yet.
  }
  try {
    source.disconnect();
  } catch {
    // Ignore if already disconnected.
  }
}

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private buffers: Map<string, AudioBuffer> = new Map();
  private loading: Map<string, Promise<AudioBuffer>> = new Map();

  private currentTrack: string | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private currentStartTime = 0;
  private currentDuration = 0;
  private currentLoop = false;

  private pendingPlay: PendingPlay | null = null;
  private pendingTransition: PendingTransition | null = null;
  private transitionRequested = false;
  private lastTransitionCompleted = false;
  private unlockBound = false;

  private readonly handleUserGesture = (): void => {
    void this.unlock();
  };

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.masterGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();

      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (!this.unlockBound) {
      this.unlockBound = true;
      window.addEventListener("pointerdown", this.handleUserGesture);
      window.addEventListener("keydown", this.handleUserGesture);
    }

    return this.ctx;
  }

  private removeUnlockListeners(): void {
    if (!this.unlockBound) return;
    this.unlockBound = false;
    window.removeEventListener("pointerdown", this.handleUserGesture);
    window.removeEventListener("keydown", this.handleUserGesture);
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        // Ignore resume errors (e.g. if called outside a user gesture).
      }
    }

    if (ctx.state === "running") {
      this.removeUnlockListeners();
      if (this.pendingPlay && !this.transitionRequested) {
        const { name, loop, offsetSec } = this.pendingPlay;
        if (this.buffers.has(name)) {
          this.pendingPlay = null;
          this.startMusicNow(name, loop, undefined, offsetSec);
        }
      }
    }
  }

  loadTrack(name: string, url: string): Promise<AudioBuffer> {
    const cached = this.buffers.get(name);
    if (cached) {
      return Promise.resolve(cached);
    }

    const inFlight = this.loading.get(name);
    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      const ctx = this.ensureContext();
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(
          `Failed to load audio track "${name}" from ${url} (${response.status})`,
        );
      }
      const arrayBuffer = await response.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arrayBuffer);
      this.buffers.set(name, buffer);
      this.loading.delete(name);

      if (
        this.pendingPlay?.name === name &&
        ctx.state === "running" &&
        !this.transitionRequested
      ) {
        const { loop, offsetSec } = this.pendingPlay;
        this.pendingPlay = null;
        this.startMusicNow(name, loop, undefined, offsetSec);
      }

      return buffer;
    })();

    this.loading.set(name, promise);
    promise.catch(() => {
      this.loading.delete(name);
    });
    return promise;
  }

  setMasterVolume(volume: number): void {
    const ctx = this.ensureContext();
    this.masterGain!.gain.setValueAtTime(clamp01(volume), ctx.currentTime);
  }

  setMusicVolume(volume: number): void {
    const ctx = this.ensureContext();
    this.musicGain!.gain.setValueAtTime(clamp01(volume), ctx.currentTime);
  }

  setSfxVolume(volume: number): void {
    const ctx = this.ensureContext();
    this.sfxGain!.gain.setValueAtTime(clamp01(volume), ctx.currentTime);
  }

  playSfx(name: string, options?: PlaySfxOptions): void {
    const buffer = this.buffers.get(name);
    if (!buffer || !this.ctx || !this.sfxGain || this.ctx.state !== "running") {
      return;
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    if (options?.playbackRate !== undefined) {
      source.playbackRate.value = options.playbackRate;
    }

    if (options?.volume !== undefined) {
      const gain = this.ctx.createGain();
      gain.gain.value = clamp01(options.volume);
      source.connect(gain);
      gain.connect(this.sfxGain);
    } else {
      source.connect(this.sfxGain);
    }

    source.start(this.ctx.currentTime);
  }

  private syncTransition(): void {
    if (
      this.pendingTransition &&
      this.ctx &&
      this.ctx.currentTime >= this.pendingTransition.transitionTime
    ) {
      const t = this.pendingTransition;
      try {
        this.currentSource?.disconnect();
      } catch {
        // Ignore if already disconnected.
      }
      this.currentTrack = t.nextTrack;
      this.currentSource = t.nextSource;
      this.currentStartTime = t.transitionTime;
      this.currentDuration = t.nextDuration;
      this.currentLoop = t.nextLoop;
      this.pendingTransition = null;
      this.transitionRequested = false;
      this.lastTransitionCompleted = true;
    }
  }

  private startMusicNow(
    name: string,
    loop: boolean,
    startTime?: number,
    offsetSec = 0,
  ): AudioBufferSourceNode | null {
    const buffer = this.buffers.get(name);
    if (!buffer) {
      return null;
    }

    const ctx = this.ensureContext();
    stopAndDisconnect(this.currentSource);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(this.musicGain!);

    const offset =
      loop && buffer.duration > 0
        ? ((offsetSec % buffer.duration) + buffer.duration) % buffer.duration
        : Math.max(0, Math.min(buffer.duration, offsetSec));

    const when = startTime ?? ctx.currentTime;
    source.start(when, offset);

    this.currentTrack = name;
    this.currentSource = source;
    this.currentStartTime = when - offset;
    this.currentDuration = buffer.duration;
    this.currentLoop = loop;
    return source;
  }

  isPlaying(name?: string): boolean {
    this.syncTransition();
    if (name !== undefined) {
      return (
        (this.currentTrack === name && this.currentSource !== null) ||
        this.pendingTransition?.nextTrack === name
      );
    }
    return this.currentSource !== null;
  }

  getCurrentTrack(): string | null {
    this.syncTransition();
    return this.currentTrack;
  }

  getMusicTime(): number {
    this.syncTransition();
    if (!this.currentSource || !this.ctx) {
      return this.pendingPlay?.offsetSec ?? 0;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.currentStartTime);
    if (this.currentLoop && this.currentDuration > 0) {
      return elapsed % this.currentDuration;
    }
    return Math.min(this.currentDuration, elapsed);
  }

  playMusic(name: string, options?: PlayMusicOptions): void {
    const loop = options?.loop ?? true;
    const offsetSec = options?.offsetSec ?? 0;

    if (this.pendingTransition) {
      stopAndDisconnect(this.pendingTransition.nextSource);
      this.pendingTransition = null;
    }
    this.transitionRequested = false;
    this.lastTransitionCompleted = false;

    if (this.currentTrack !== name) {
      stopAndDisconnect(this.currentSource);
      this.currentSource = null;
      this.currentTrack = null;
      this.currentDuration = 0;
      this.currentLoop = false;
    }

    const ctx = this.ensureContext();
    if (this.buffers.has(name) && ctx.state === "running") {
      this.pendingPlay = null;
      this.startMusicNow(name, loop, undefined, offsetSec);
    } else {
      this.pendingPlay = { name, loop, offsetSec };
    }
  }

  async transitionOnLoopEnd(
    nextTrack: string,
    options?: PlayMusicOptions,
  ): Promise<void> {
    if (this.transitionRequested || this.pendingTransition) {
      return;
    }

    this.transitionRequested = true;
    this.lastTransitionCompleted = false;
    this.pendingPlay = null;

    await this.unlock();
    if (!this.transitionRequested) {
      return;
    }

    let nextBuffer = this.buffers.get(nextTrack);
    if (!nextBuffer) {
      const loadingPromise = this.loading.get(nextTrack);
      if (!loadingPromise) {
        this.transitionRequested = false;
        throw new Error(`Audio track "${nextTrack}" has not been loaded`);
      }
      nextBuffer = await loadingPromise;
      if (!this.transitionRequested) {
        return;
      }
    }

    const ctx = this.ensureContext();
    const nextLoop = options?.loop ?? true;

    if (
      this.currentSource &&
      this.currentLoop &&
      this.currentDuration > 0 &&
      ctx.state === "running"
    ) {
      const now = ctx.currentTime;
      const elapsed = Math.max(0, now - this.currentStartTime);
      const posInLoop = elapsed % this.currentDuration;
      let remaining = this.currentDuration - posInLoop;
      // Leave headroom for the audio render quantum so start/stop stay exact.
      if (remaining < 0.025) {
        remaining += this.currentDuration;
      }
      const transitionTime = now + remaining;

      this.currentSource.stop(transitionTime);

      const nextSource = ctx.createBufferSource();
      nextSource.buffer = nextBuffer;
      nextSource.loop = nextLoop;
      nextSource.connect(this.musicGain!);
      nextSource.start(transitionTime);

      this.pendingTransition = {
        requestTime: now,
        transitionTime,
        nextTrack,
        nextSource,
        nextDuration: nextBuffer.duration,
        nextLoop,
      };
    } else {
      this.startMusicNow(nextTrack, nextLoop);
      this.transitionRequested = false;
      this.lastTransitionCompleted = true;
    }
  }

  getTransitionProgress(): number {
    this.syncTransition();
    if (this.lastTransitionCompleted) {
      return 1;
    }
    if (!this.pendingTransition || !this.ctx) {
      return 0;
    }
    const total =
      this.pendingTransition.transitionTime -
      this.pendingTransition.requestTime;
    if (total <= 0) {
      return 1;
    }
    return clamp01(
      (this.ctx.currentTime - this.pendingTransition.requestTime) / total,
    );
  }

  isTransitionComplete(): boolean {
    this.syncTransition();
    return this.lastTransitionCompleted;
  }
}

export const audio = new AudioManager();
