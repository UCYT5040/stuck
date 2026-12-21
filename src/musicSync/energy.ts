import type { EnergyBandFrame, EnergyTrackData } from "./types.ts";

export interface DecodedEnergyTrack {
  readonly fps: number;
  readonly frameCount: number;
  readonly bytes: Uint8Array;
}

const BASE64_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

/** Universal base64 decoder (works in browsers, workers, and Node without node:buffer). */
export function decodeBase64ToBytes(b64: string): Uint8Array {
  let cleanLen = b64.length;
  while (cleanLen > 0) {
    const ch = b64.charCodeAt(cleanLen - 1);
    if (ch === 10 || ch === 13 || ch === 32 || ch === 9) {
      cleanLen--;
    } else {
      break;
    }
  }

  // Strip whitespace only if present
  let src = b64;
  if (cleanLen !== b64.length || /[\s]/.test(b64)) {
    src = b64.replace(/\s+/g, "");
  }

  const len = src.length;
  if (len === 0) return new Uint8Array(0);

  let pad = 0;
  if (src.charCodeAt(len - 1) === 61) pad++;
  if (len > 1 && src.charCodeAt(len - 2) === 61) pad++;

  const outLen = Math.floor((len * 3) / 4) - pad;
  const out = new Uint8Array(outLen);

  let outPos = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = src.charCodeAt(i);
    const c1 = src.charCodeAt(i + 1);
    const c2 = src.charCodeAt(i + 2);
    const c3 = src.charCodeAt(i + 3);

    const v0 = c0 < 128 ? LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? LOOKUP[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? LOOKUP[c3] : -1;

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outPos < outLen) out[outPos++] = (triple >> 16) & 0xff;
    if (outPos < outLen) out[outPos++] = (triple >> 8) & 0xff;
    if (outPos < outLen) out[outPos++] = triple & 0xff;
  }
  return out;
}

export function decodeEnergyTrack(energy: EnergyTrackData): DecodedEnergyTrack {
  const bytes = decodeBase64ToBytes(energy.data);
  const expected = energy.frameCount * 4;
  if (bytes.length !== expected) {
    throw new Error(
      `Energy data length mismatch: got ${bytes.length} bytes, expected ${expected}`,
    );
  }
  return {
    fps: energy.fps,
    frameCount: energy.frameCount,
    bytes,
  };
}

export function sampleEnergy(
  decoded: DecodedEnergyTrack,
  timeSec: number,
): EnergyBandFrame {
  if (decoded.frameCount === 0) {
    return { overall: 0, low: 0, mid: 0, high: 0 };
  }
  const maxIdx = decoded.frameCount - 1;
  const fIdx = Math.max(0, Math.min(maxIdx, timeSec * decoded.fps));
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(maxIdx, i0 + 1);
  const frac = fIdx - i0;
  const b = decoded.bytes;
  const o0 = i0 * 4;
  const o1 = i1 * 4;
  const inv = 1 / 255;

  return {
    overall: (b[o0] + (b[o1] - b[o0]) * frac) * inv,
    low: (b[o0 + 1] + (b[o1 + 1] - b[o0 + 1]) * frac) * inv,
    mid: (b[o0 + 2] + (b[o1 + 2] - b[o0 + 2]) * frac) * inv,
    high: (b[o0 + 3] + (b[o1 + 3] - b[o0 + 3]) * frac) * inv,
  };
}
