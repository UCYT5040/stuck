import { GameObjectClass } from "kontra";
import type { GameObject } from "kontra";
import { PixelSurface, parseColor, smoothstep } from "./pixel";
import type { RGBA } from "./pixel";
import { hash2D, hashSeed } from "./random";

const pixelSize = 2;
const laneWidth = 48;
const chunkSize = 512;
const laneArtWidth = laneWidth / pixelSize;
const chunkArtHeight = chunkSize / pixelSize;
const cachePaddingChunks = 4;
const dashArtLength = 4;
const gapArtLength = 4;

const asphaltPalette: readonly RGBA[] = [
  parseColor("#3b3b3b"),
  parseColor("#404040"),
  parseColor("#444444"),
  parseColor("#444444"),
  parseColor("#484848"),
  parseColor("#4d4d4d"),
];
const lineColor: RGBA = parseColor("#ffffff");

export interface ChunkLayout {
  leftLanes: number;
  rightLanes: number;
  mergeLeft: boolean;
  mergeRight: boolean;
}

export interface UpcomingMerge {
  chunk: number;
  targetLane: number;
  mergeStartY: number;
  mergeEndY: number;
  distanceToTaper: number;
}

export interface MergeCascadeInfo {
  startChunk: number;
  endChunk: number;
  funnelStartY: number;
  funnelEndY: number;
}

export interface SerializedRoad {
  leftLanes: number;
  rightLanes: number;
  seed: number;
  merges: { chunk: number; fromLeft: boolean }[];
}

interface CachedChunk {
  surface: PixelSurface;
  worldX: number;
}

export class Road extends GameObjectClass {
  readonly laneWidth = laneWidth;
  readonly chunkSize = chunkSize;
  leftLanes: number;
  rightLanes: number;
  merges: {
    chunk: number;
    fromLeft: boolean;
  }[];
  camera?: GameObject;
  private seed: number;
  private chunkCache: Map<number, CachedChunk>;

  constructor(
    leftLanes: number,
    rightLanes: number,
    camera?: GameObject,
    seed: number | string = "road",
  ) {
    super({ x: 0, y: 0 });
    this.leftLanes = leftLanes;
    this.rightLanes = rightLanes;
    this.merges = [
      { chunk: 8, fromLeft: true },
      { chunk: 4, fromLeft: false },
    ];
    this.camera = camera;
    this.seed = hashSeed(seed);
    this.chunkCache = new Map();
  }

  clearCache(): void {
    this.chunkCache.clear();
  }

  serialize(): SerializedRoad {
    return {
      leftLanes: this.leftLanes,
      rightLanes: this.rightLanes,
      seed: this.seed,
      merges: this.merges.map((m) => ({
        chunk: m.chunk,
        fromLeft: m.fromLeft,
      })),
    };
  }

  loadState(data: SerializedRoad): void {
    this.leftLanes = data.leftLanes;
    this.rightLanes = data.rightLanes;
    this.seed = data.seed;
    this.merges = data.merges.map((m) => ({
      chunk: m.chunk,
      fromLeft: m.fromLeft,
    }));
    this.clearCache();
  }

  getLaneCenterX(lane: number): number {
    return (lane + 0.5) * laneWidth;
  }

  getLaneAtX(x: number): number {
    return Math.floor(x / laneWidth);
  }

  getChunkAtY(y: number): number {
    return Math.floor(-y / chunkSize);
  }

  getChunkLayout(chunk: number): ChunkLayout {
    let leftLanes = this.leftLanes;
    let rightLanes = this.rightLanes;
    let mergeLeft = false;
    let mergeRight = false;
    for (const merge of this.merges) {
      if (merge.chunk === chunk) {
        if (merge.fromLeft) {
          mergeLeft = true;
        } else {
          mergeRight = true;
        }
      }
      if (merge.chunk <= chunk) {
        if (merge.fromLeft) {
          leftLanes--;
        } else {
          rightLanes--;
        }
      }
    }
    return {
      leftLanes: Math.max(1, leftLanes),
      rightLanes: Math.max(1, rightLanes),
      mergeLeft,
      mergeRight,
    };
  }

  scheduleMergeCascade(
    startChunk: number,
    targetLeftLanes = 1,
    targetRightLanes = 1,
  ): MergeCascadeInfo {
    const prev = this.getChunkLayout(startChunk - 1);
    this.merges = this.merges.filter((m) => m.chunk < startChunk);

    let left = prev.leftLanes;
    let right = prev.rightLanes;
    let c = startChunk;

    while (left > targetLeftLanes || right > targetRightLanes) {
      if (left > targetLeftLanes) {
        this.merges.push({ chunk: c, fromLeft: true });
        left--;
      }
      if (right > targetRightLanes) {
        this.merges.push({ chunk: c, fromLeft: false });
        right--;
      }
      c++;
    }

    for (const key of this.chunkCache.keys()) {
      if (key >= startChunk) {
        this.chunkCache.delete(key);
      }
    }

    return {
      startChunk,
      endChunk: Math.max(startChunk, c - 1),
      funnelStartY: -(startChunk + 0.5) * chunkSize,
      funnelEndY: -c * chunkSize,
    };
  }

  getLaneRangeAtY(y: number): { minLane: number; maxLane: number } {
    const chunk = this.getChunkAtY(y);
    const layout = this.getChunkLayout(chunk);
    const mergeStartY = -(chunk + 0.5) * chunkSize;

    let minLane: number;
    let maxLane: number;
    if (y > mergeStartY) {
      minLane = -(layout.leftLanes + (layout.mergeLeft ? 1 : 0));
      maxLane = layout.rightLanes + (layout.mergeRight ? 1 : 0) - 1;
    } else {
      minLane = -layout.leftLanes;
      maxLane = layout.rightLanes - 1;
    }

    return { minLane, maxLane: Math.max(minLane, maxLane) };
  }

  getUpcomingMergeForLane(
    lane: number,
    y: number,
    lookaheadDist: number,
  ): UpcomingMerge | null {
    const startChunk = this.getChunkAtY(y);
    const endChunk = this.getChunkAtY(y - lookaheadDist);
    for (let c = startChunk; c <= endChunk; c++) {
      const layout = this.getChunkLayout(c);
      const mergeStartY = -(c + 0.5) * chunkSize;
      const mergeEndY = -(c + 1) * chunkSize;
      if (lane < -layout.leftLanes) {
        return {
          chunk: c,
          targetLane: -layout.leftLanes,
          mergeStartY,
          mergeEndY,
          distanceToTaper: y - mergeStartY,
        };
      }
      if (lane >= layout.rightLanes) {
        return {
          chunk: c,
          targetLane: layout.rightLanes - 1,
          mergeStartY,
          mergeEndY,
          distanceToTaper: y - mergeStartY,
        };
      }
    }
    return null;
  }

  private getAsphaltColor(worldArtX: number, worldArtY: number): RGBA {
    const idx = Math.floor(
      hash2D(this.seed, worldArtX, worldArtY) * asphaltPalette.length,
    );
    return asphaltPalette[idx];
  }

  private buildChunk(
    chunk: number,
    leftLanes: number,
    rightLanes: number,
    mergeLeft: boolean,
    mergeRight: boolean,
  ): CachedChunk {
    const totalLeftLanes = leftLanes + (mergeLeft ? 1 : 0);
    const totalRightLanes = rightLanes + (mergeRight ? 1 : 0);
    const surfaceWidth = (totalLeftLanes + totalRightLanes) * laneArtWidth;
    const surfaceHeight = chunkArtHeight + 1;
    const originArtX = -totalLeftLanes * laneArtWidth;
    const originArtY = -(chunk + 1) * chunkArtHeight;
    const mergeEndY = Math.round(chunkArtHeight * 0.5);

    const surface = new PixelSurface(surfaceWidth, surfaceHeight);

    for (let localY = 0; localY < surfaceHeight; localY++) {
      let leftEdge = 0;
      let rightEdge = surfaceWidth - 1;

      if (localY < mergeEndY) {
        const t = 1 - localY / mergeEndY;
        const inset = Math.round(smoothstep(t) * laneArtWidth);
        if (mergeLeft) {
          leftEdge += inset;
        }
        if (mergeRight) {
          rightEdge -= inset;
        }
      }

      surface.fillSpan(localY, leftEdge, rightEdge, (lx, ly) =>
        this.getAsphaltColor(originArtX + lx, originArtY + ly),
      );
    }

    const mainLeftOffset = mergeLeft ? 1 : 0;
    for (let i = 1; i < leftLanes + rightLanes; i++) {
      const laneX = (mainLeftOffset + i) * laneArtWidth;
      surface.drawDashedLine(
        laneX,
        0,
        laneX,
        surfaceHeight - 1,
        lineColor,
        dashArtLength,
        gapArtLength,
        0,
      );
    }

    if (mergeLeft) {
      surface.drawDashedLine(
        laneArtWidth,
        mergeEndY,
        laneArtWidth,
        surfaceHeight - 1,
        lineColor,
        dashArtLength,
        gapArtLength,
        mergeEndY,
      );
    }

    if (mergeRight) {
      const mergeLineX = (totalLeftLanes + rightLanes) * laneArtWidth;
      surface.drawDashedLine(
        mergeLineX,
        mergeEndY,
        mergeLineX,
        surfaceHeight - 1,
        lineColor,
        dashArtLength,
        gapArtLength,
        mergeEndY,
      );
    }

    surface.commit();

    return {
      surface,
      worldX: originArtX * pixelSize,
    };
  }

  draw() {
    const ctx = this.context!;
    const cameraY = this.camera?.y ?? 0;
    const halfHeight = ctx.canvas.height / 2 / (this.camera?.scaleY ?? 1);

    const firstChunk = Math.floor(-(cameraY + halfHeight) / chunkSize);
    const lastChunk = Math.ceil(-(cameraY - halfHeight) / chunkSize);

    for (let i = firstChunk; i < lastChunk; i++) {
      let cached = this.chunkCache.get(i);
      if (!cached) {
        const { leftLanes, rightLanes, mergeLeft, mergeRight } =
          this.getChunkLayout(i);
        cached = this.buildChunk(
          i,
          leftLanes,
          rightLanes,
          mergeLeft,
          mergeRight,
        );
        this.chunkCache.set(i, cached);
      }

      cached.surface.blit(ctx, cached.worldX, -(i + 1) * chunkSize, pixelSize);
    }

    const minKeep = firstChunk - cachePaddingChunks;
    const maxKeep = lastChunk + cachePaddingChunks;
    for (const key of this.chunkCache.keys()) {
      if (key < minKeep || key >= maxKeep) {
        this.chunkCache.delete(key);
      }
    }
  }
}
