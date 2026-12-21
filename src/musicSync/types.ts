export type TrackId = "shchedryk";

export type CueType =
  | "section"
  | "impact"
  | "kick"
  | "snare"
  | "riser"
  | "vocal"
  | "fx";

export interface TempoSegment {
  readonly barStart: number;
  readonly barEnd: number;
  readonly tStart: number;
  readonly tEnd: number;
  readonly bpm: number;
  readonly beatStart: number;
}

export interface SectionDef {
  readonly id: string;
  readonly label: string;
  readonly barStart: number;
  readonly barEnd: number;
  readonly tStart: number;
  readonly tEnd: number;
  readonly lufs: number;
  readonly intensity: number;
  readonly key: string;
  readonly tags: readonly string[];
}

export interface CueEvent {
  readonly t: number;
  readonly bar: number;
  readonly beat: number;
  readonly type: CueType;
  readonly intensity: number;
  readonly label?: string;
  readonly dur?: number;
  readonly midi?: number;
}

/** Compact tuple: [timeSec, midiNote, durationSec, velocity0to1] */
export type MelodyNoteTuple = readonly [
  t: number,
  midi: number,
  dur: number,
  vel: number,
];

export interface MelodyNote {
  readonly t: number;
  readonly midi: number;
  readonly note: string;
  readonly dur: number;
  readonly vel: number;
}

export interface EnergyBandFrame {
  readonly overall: number;
  readonly low: number;
  readonly mid: number;
  readonly high: number;
}

export interface EnergyTrackData {
  readonly fps: number;
  readonly frameCount: number;
  readonly bands: readonly ["overall", "low", "mid", "high"];
  readonly encoding: "uint8-interleaved-base64";
  readonly data: string;
}

export interface TrackSyncData {
  readonly id: TrackId;
  readonly title: string;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly exactSamples: number;
  readonly offsetSec: number;
  readonly beatsPerBar: number;
  readonly totalBars: number;
  readonly baseBpm: number;
  readonly key: string;
  readonly loop: boolean;
  readonly tempoSegments: readonly TempoSegment[];
  readonly sections: readonly SectionDef[];
  readonly cues: readonly CueEvent[];
  readonly melody: readonly MelodyNoteTuple[];
  readonly energy: EnergyTrackData;
}

export interface BarBeatPosition {
  readonly bar: number;
  readonly beat: number;
  readonly beatFraction: number;
  readonly totalBeat: number;
  readonly bpm: number;
}

export interface SyncSnapshot {
  readonly trackId: TrackId;
  readonly time: number;
  readonly normalizedTime: number;
  readonly bar: number;
  readonly beat: number;
  readonly beatPhase: number;
  readonly beatPulse: number;
  readonly barPhase: number;
  readonly totalBeat: number;
  readonly bpm: number;
  readonly secondsPerBeat: number;
  readonly secondsUntilNextBeat: number;
  readonly secondsUntilNextBar: number;
  readonly section: SectionDef;
  readonly sectionProgress: number;
  readonly energy: EnergyBandFrame;
}

export interface SyncHandlers {
  readonly onBeat?: (
    beat: number,
    bar: number,
    totalBeat: number,
    time: number,
  ) => void;
  readonly onBar?: (bar: number, time: number) => void;
  readonly onSectionChange?: (
    section: SectionDef,
    prev: SectionDef | null,
    time: number,
  ) => void;
  readonly onCue?: (cue: CueEvent) => void;
  readonly onMelodyNote?: (note: MelodyNote) => void;
  readonly onLoop?: (loopCount: number) => void;
  readonly cueTypes?: readonly CueType[];
}
