import { decodeEnergyTrack, sampleEnergy as sampleDecodedEnergy } from "./energy.ts";
import type { DecodedEnergyTrack } from "./energy.ts";
import type {
  BarBeatPosition,
  CueEvent,
  CueType,
  EnergyBandFrame,
  MelodyNote,
  MelodyNoteTuple,
  SectionDef,
  SyncHandlers,
  SyncSnapshot,
  TempoSegment,
  TrackSyncData,
} from "./types.ts";

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
] as const;

function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

function tupleToNote(tuple: MelodyNoteTuple): MelodyNote {
  return {
    t: tuple[0],
    midi: tuple[1],
    note: midiToNoteName(tuple[1]),
    dur: tuple[2],
    vel: tuple[3],
  };
}

function lowerBoundTime<T>(
  items: readonly T[],
  target: number,
  getTime: (item: T) => number,
  inclusive: boolean,
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const t = getTime(items[mid]);
    if (inclusive ? t < target : t <= target) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export class MusicSync {
  public readonly track: TrackSyncData;
  private readonly energyDecoded: DecodedEnergyTrack;
  private readonly maxTime: number;

  private lastTime: number | null = null;
  private lastBeat = -1;
  private lastBar = -1;
  private lastSectionId: string | null = null;
  private loopCount = 0;

  constructor(track: TrackSyncData) {
    this.track = track;
    this.energyDecoded = decodeEnergyTrack(track.energy);
    this.maxTime = track.durationSec;
  }

  private normalizeTime(timeSec: number): number {
    if (this.track.loop && this.maxTime > 0) {
      const m = timeSec % this.maxTime;
      return m < 0 ? m + this.maxTime : m;
    }
    return Math.max(0, Math.min(this.maxTime, timeSec));
  }

  private findTempoSegmentByBar(bar: number): TempoSegment {
    const segs = this.track.tempoSegments;
    if (bar <= segs[0].barStart) return segs[0];
    for (let i = 0; i < segs.length; i++) {
      if (bar < segs[i].barEnd) return segs[i];
    }
    return segs[segs.length - 1];
  }

  private findTempoSegmentByTime(t: number): TempoSegment {
    const segs = this.track.tempoSegments;
    if (t <= segs[0].tStart) return segs[0];
    for (let i = 0; i < segs.length; i++) {
      if (t < segs[i].tEnd) return segs[i];
    }
    return segs[segs.length - 1];
  }

  /** Convert musical (bar, beat) to exact audio time in seconds (including offsetSec & ritardando). */
  barBeatToTime(bar: number, beat = 0): number {
    const seg = this.findTempoSegmentByBar(bar);
    const beatSec = 60 / seg.bpm;
    const barsFromSeg = bar - seg.barStart;
    return seg.tStart + (barsFromSeg * this.track.beatsPerBar + beat) * beatSec;
  }

  /** Exact inverse of barBeatToTime: returns bar, beat, beatFraction, totalBeat, and local BPM. */
  timeToBarBeat(timeSec: number): BarBeatPosition {
    const t = this.normalizeTime(timeSec);
    const seg = this.findTempoSegmentByTime(t);
    const beatSec = 60 / seg.bpm;
    const beatsInSeg = Math.max(0, (t - seg.tStart) / beatSec);
    const totalBeat = seg.beatStart + beatsInSeg;
    const bar = Math.floor(totalBeat / this.track.beatsPerBar);
    const beatInBar = totalBeat - bar * this.track.beatsPerBar;
    const beat = Math.floor(beatInBar);
    const beatFraction = beatInBar - beat;
    return {
      bar,
      beat,
      beatFraction,
      totalBeat,
      bpm: seg.bpm,
    };
  }

  getSectionAt(timeSec: number): SectionDef {
    const t = this.normalizeTime(timeSec);
    const secs = this.track.sections;
    if (secs.length === 0) {
      throw new Error(`Track ${this.track.id} has no sections`);
    }
    for (let i = 0; i < secs.length; i++) {
      if (t < secs[i].tEnd) return secs[i];
    }
    return secs[secs.length - 1];
  }

  sampleEnergy(timeSec: number): EnergyBandFrame {
    const t = this.normalizeTime(timeSec);
    return sampleDecodedEnergy(this.energyDecoded, t);
  }

  sample(timeSec: number): SyncSnapshot {
    const t = this.normalizeTime(timeSec);
    const pos = this.timeToBarBeat(t);
    const section = this.getSectionAt(t);
    const secondsPerBeat = 60 / pos.bpm;
    const bpb = this.track.beatsPerBar;
    const barPhase = (pos.beat + pos.beatFraction) / bpb;
    const secDur = Math.max(0.0001, section.tEnd - section.tStart);
    const sectionProgress = Math.max(
      0,
      Math.min(1, (t - section.tStart) / secDur),
    );

    return {
      trackId: this.track.id,
      time: t,
      normalizedTime: this.maxTime > 0 ? t / this.maxTime : 0,
      bar: pos.bar,
      beat: pos.beat,
      beatPhase: pos.beatFraction,
      beatPulse: Math.exp(-4.0 * pos.beatFraction),
      barPhase,
      totalBeat: pos.totalBeat,
      bpm: pos.bpm,
      secondsPerBeat,
      secondsUntilNextBeat: (1 - pos.beatFraction) * secondsPerBeat,
      secondsUntilNextBar: (bpb - (pos.beat + pos.beatFraction)) * secondsPerBeat,
      section,
      sectionProgress,
      energy: sampleDecodedEnergy(this.energyDecoded, t),
    };
  }

  /** Binary-searched cue query for rhythm lookahead spawning: (t0, t1] by default. */
  getCuesInRange(
    t0: number,
    t1: number,
    types?: readonly CueType[],
    inclusiveStart = false,
  ): CueEvent[] {
    if (t1 < t0) return [];
    const cues = this.track.cues;
    const startIdx = lowerBoundTime(cues, t0, (c) => c.t, inclusiveStart);
    const typeSet = types ? new Set<CueType>(types) : null;
    const out: CueEvent[] = [];
    for (let i = startIdx; i < cues.length; i++) {
      const c = cues[i];
      if (c.t > t1) break;
      if (!typeSet || typeSet.has(c.type)) {
        out.push(c);
      }
    }
    return out;
  }

  getNextCue(timeSec: number, types?: readonly CueType[]): CueEvent | null {
    const cues = this.track.cues;
    const startIdx = lowerBoundTime(cues, timeSec, (c) => c.t, false);
    const typeSet = types ? new Set<CueType>(types) : null;
    for (let i = startIdx; i < cues.length; i++) {
      if (!typeSet || typeSet.has(cues[i].type)) return cues[i];
    }
    return null;
  }

  getMelodyNotesInRange(
    t0: number,
    t1: number,
    inclusiveStart = false,
  ): MelodyNote[] {
    if (t1 < t0) return [];
    const mel = this.track.melody;
    const startIdx = lowerBoundTime(mel, t0, (n) => n[0], inclusiveStart);
    const out: MelodyNote[] = [];
    for (let i = startIdx; i < mel.length; i++) {
      const tup = mel[i];
      if (tup[0] > t1) break;
      out.push(tupleToNote(tup));
    }
    return out;
  }

  getLoopCount(): number {
    return this.loopCount;
  }

  reset(startTimeSec?: number): void {
    this.loopCount = 0;
    if (startTimeSec === undefined) {
      this.lastTime = null;
      this.lastBeat = -1;
      this.lastBar = -1;
      this.lastSectionId = null;
      return;
    }
    const t = this.normalizeTime(startTimeSec);
    const snap = this.sample(t);
    this.lastTime = t;
    this.lastBeat = Math.floor(snap.totalBeat);
    this.lastBar = snap.bar;
    this.lastSectionId = snap.section.id;
  }

  private emitWindow(
    t0: number,
    t1: number,
    inclusiveStart: boolean,
    handlers: SyncHandlers,
  ): void {
    if (handlers.onCue) {
      const cues = this.getCuesInRange(t0, t1, handlers.cueTypes, inclusiveStart);
      for (let i = 0; i < cues.length; i++) handlers.onCue(cues[i]);
    }
    if (handlers.onMelodyNote) {
      const notes = this.getMelodyNotesInRange(t0, t1, inclusiveStart);
      for (let i = 0; i < notes.length; i++) handlers.onMelodyNote(notes[i]);
    }
  }

  /**
   * Call once per animation frame with the audio playback time (e.g. AudioContext elapsed time).
   * Handles steady forward playback, seamless loop wraparound, and seeks without duplicate triggers.
   */
  update(timeSec: number, handlers?: SyncHandlers): SyncSnapshot {
    const t = this.normalizeTime(timeSec);
    const snap = this.sample(t);
    const totalBeatInt = Math.floor(snap.totalBeat);

    if (!handlers) {
      this.lastTime = t;
      this.lastBeat = totalBeatInt;
      this.lastBar = snap.bar;
      this.lastSectionId = snap.section.id;
      return snap;
    }

    const prevTime = this.lastTime;
    if (prevTime === null) {
      // First frame: fire initial section, bar, beat, and cues at t=0 (if within start)
      if (handlers.onSectionChange) {
        handlers.onSectionChange(snap.section, null, t);
      }
      if (handlers.onBar) handlers.onBar(snap.bar, t);
      if (handlers.onBeat) handlers.onBeat(snap.beat, snap.bar, totalBeatInt, t);
      this.emitWindow(t, t, true, handlers);
      this.lastTime = t;
      this.lastBeat = totalBeatInt;
      this.lastBar = snap.bar;
      this.lastSectionId = snap.section.id;
      return snap;
    }

    // Detect loop wraparound vs seek jump
    const wrapped =
      this.track.loop &&
      t < prevTime &&
      prevTime > this.maxTime * 0.5 &&
      t < this.maxTime * 0.5;
    const seeked = !wrapped && (t < prevTime || t - prevTime > 1.0);

    if (seeked) {
      const prevSection =
        this.lastSectionId !== null
          ? (this.track.sections.find((s) => s.id === this.lastSectionId) ?? null)
          : null;
      if (handlers.onSectionChange && snap.section.id !== this.lastSectionId) {
        handlers.onSectionChange(snap.section, prevSection, t);
      }
      this.lastTime = t;
      this.lastBeat = totalBeatInt;
      this.lastBar = snap.bar;
      this.lastSectionId = snap.section.id;
      return snap;
    }

    if (wrapped) {
      // Emit tail events up to end of loop, notify loop, then emit head events [0..t]
      this.emitWindow(prevTime, this.maxTime, false, handlers);
      this.loopCount += 1;
      if (handlers.onLoop) handlers.onLoop(this.loopCount);
      if (handlers.onBar) handlers.onBar(snap.bar, t);
      if (handlers.onBeat) handlers.onBeat(snap.beat, snap.bar, totalBeatInt, t);
      this.emitWindow(0, t, true, handlers);
      if (handlers.onSectionChange && snap.section.id !== this.lastSectionId) {
        const prevSection =
          this.lastSectionId !== null
            ? (this.track.sections.find((s) => s.id === this.lastSectionId) ?? null)
            : null;
        handlers.onSectionChange(snap.section, prevSection, t);
      }
      this.lastTime = t;
      this.lastBeat = totalBeatInt;
      this.lastBar = snap.bar;
      this.lastSectionId = snap.section.id;
      return snap;
    }

    // Normal forward progression
    if (handlers.onSectionChange && snap.section.id !== this.lastSectionId) {
      const prevSection =
        this.lastSectionId !== null
          ? (this.track.sections.find((s) => s.id === this.lastSectionId) ?? null)
          : null;
      handlers.onSectionChange(snap.section, prevSection, t);
    }

    if (totalBeatInt > this.lastBeat) {
      const bpb = this.track.beatsPerBar;
      for (let tb = this.lastBeat + 1; tb <= totalBeatInt; tb++) {
        const b = Math.floor(tb / bpb);
        const bt = tb - b * bpb;
        if (bt === 0 && b > this.lastBar && handlers.onBar) {
          handlers.onBar(b, this.barBeatToTime(b, 0));
        }
        if (handlers.onBeat) {
          handlers.onBeat(bt, b, tb, this.barBeatToTime(b, bt));
        }
      }
    }

    this.emitWindow(prevTime, t, false, handlers);

    this.lastTime = t;
    this.lastBeat = totalBeatInt;
    this.lastBar = snap.bar;
    this.lastSectionId = snap.section.id;
    return snap;
  }
}

export function createMusicSync(track: TrackSyncData): MusicSync {
  return new MusicSync(track);
}
