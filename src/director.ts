import type { Scene } from "kontra";
import type { AudioManager } from "./audio";
import type { Person } from "./person";
import { createMusicSync, shchedryk } from "./musicSync";
import type { MusicSync } from "./musicSync";
import { smoothstep } from "./pixel";
import type { MergeCascadeInfo, Road } from "./road";
import type { TrafficManager } from "./traffic";

const stompScales = [0.8, 0.68, 0.58, 0.5, 0.43, 0.37, 0.33, 0.3] as const;
const drivingZoomScale = 1;
const personZoomScale = 2;
const modeZoomSpeed = 6;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

type CameraMode = "follow" | "showcase" | "zoom_in";

export interface SerializedDirector {
  musicTime: number;
  breakdownTriggered: boolean;
  showcaseTriggered: boolean;
  codaTriggered: boolean;
  gridlockLineY: number | null;
  cascade: MergeCascadeInfo | null;
}

export class MusicDirector {
  private readonly scene: Scene;
  private readonly road: Road;
  private readonly player: Person;
  private readonly traffic: TrafficManager;
  private readonly audio: AudioManager;
  private readonly sync: MusicSync;

  private cascade: MergeCascadeInfo | null = null;
  private breakdownTriggered = false;
  private showcaseTriggered = false;
  private codaTriggered = false;
  private gridlockLineY: number | null = null;

  private cameraMode: CameraMode = "follow";
  private camX: number;
  private camY: number;
  private camScale = 1;
  private targetCamX: number;
  private targetCamY: number;
  private targetCamScale = 1;

  private showcaseOriginY = 0;
  private funnelTopY = 0;
  private codaStartX = 0;
  private codaStartY = 0;
  private codaStartScale = 1;

  constructor(
    scene: Scene,
    road: Road,
    player: Person,
    traffic: TrafficManager,
    audio: AudioManager,
  ) {
    this.scene = scene;
    this.road = road;
    this.player = player;
    this.traffic = traffic;
    this.audio = audio;
    this.sync = createMusicSync(shchedryk);

    this.camX = player.x;
    this.camY = player.y;
    this.camScale = this.getFollowZoomScale();
    this.targetCamX = player.x;
    this.targetCamY = player.y;
    this.targetCamScale = this.camScale;
  }

  private getFollowZoomScale(): number {
    return this.player.vehicle === null ? personZoomScale : drivingZoomScale;
  }

  serialize(): SerializedDirector {
    const musicTime =
      this.audio.getCurrentTrack() === "main"
        ? this.audio.getMusicTime()
        : this.lastMusicTime;
    return {
      musicTime: Math.round(musicTime * 1000) / 1000,
      breakdownTriggered: this.breakdownTriggered,
      showcaseTriggered: this.showcaseTriggered,
      codaTriggered: this.codaTriggered,
      gridlockLineY: this.gridlockLineY,
      cascade: this.cascade ? { ...this.cascade } : null,
    };
  }

  loadState(data: SerializedDirector): void {
    this.lastMusicTime = data.musicTime;
    this.breakdownTriggered = data.breakdownTriggered;
    this.showcaseTriggered = data.showcaseTriggered;
    this.codaTriggered = data.codaTriggered;
    this.gridlockLineY = data.gridlockLineY;
    this.cascade = data.cascade ? { ...data.cascade } : null;
    this.sync.reset(data.musicTime);

    this.showcaseOriginY = this.player.y;
    this.funnelTopY = this.cascade
      ? this.cascade.funnelEndY - 300
      : this.player.y - 8200;

    if (data.codaTriggered || data.musicTime >= 135.033) {
      this.cameraMode = "zoom_in";
      this.codaStartX = 0;
      this.codaStartY = this.player.y;
      this.codaStartScale = 0.44;
      if (data.musicTime >= 149.8) {
        this.camScale = this.getFollowZoomScale();
      }
    } else if (data.showcaseTriggered || data.musicTime >= 99.033) {
      this.cameraMode = "showcase";
      this.targetCamX = 0;
      this.targetCamY = this.player.y;
      this.targetCamScale = 0.3;
    } else {
      this.cameraMode = "follow";
      this.camX = this.player.x;
      this.camY = this.player.y;
      this.camScale = this.getFollowZoomScale();
    }

    this.applyDirectiveForTime(data.musicTime);
  }

  private applyDirectiveForTime(t: number): void {
    // Update traffic directives for the current song phase
    if (t < 9.033) {
      // 1_Intro (bars 0-8): regular flowing traffic
      this.traffic.setDirective({
        maxCars: 45,
        speedMultiplier: 1.0,
        chaos: 0,
        convergeToCenter: 0,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 18.033) {
      // 2_LoneBells (bars 8-16): traffic density ramps up a lot
      const p = clamp01((t - 9.033) / 9.0);
      this.traffic.setDirective({
        maxCars: Math.round(45 + p * 125),
        speedMultiplier: 1.0 + p * 0.4,
        chaos: p * 0.3,
        convergeToCenter: 0,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 36.033) {
      // 3_WaltzPulse (bars 16-32): high density + wild lane changing
      const p = clamp01((t - 18.033) / 18.0);
      this.traffic.setDirective({
        maxCars: Math.round(170 + p * 30),
        speedMultiplier: 1.5 + p * 0.25,
        chaos: 0.85 + p * 0.15,
        convergeToCenter: 0,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 54.033) {
      // 4_Build (bars 32-48): peak wild chaos building into Eruption 1
      this.traffic.setDirective({
        maxCars: 210,
        speedMultiplier: 1.85,
        chaos: 1.0,
        convergeToCenter: 0,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 72.033) {
      // 5_Eruption1 (bars 48-64): cars slowly change toward the middle lane
      const p = clamp01((t - 54.033) / 18.0);
      this.traffic.setDirective({
        maxCars: 220,
        speedMultiplier: 1.45 - p * 0.35,
        chaos: 0.15,
        convergeToCenter: 0.35 + p * 0.3,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 81.033) {
      // 6_ScaleFury1 (bars 64-72): stronger inward drift, slowing toward breakdown
      const p = clamp01((t - 72.033) / 9.0);
      this.traffic.setDirective({
        maxCars: 240,
        speedMultiplier: 1.05 - p * 0.45,
        chaos: 0.05,
        convergeToCenter: 0.75,
        gridlock: false,
        gridlockLineY: null,
      });
    } else if (t < 99.033) {
      // 7_Breakdown (bars 72-88): off-screen bottleneck stops traffic; on-screen cars pack themselves
      this.enterBreakdown();
      this.traffic.setDirective({
        maxCars: 1800,
        speedMultiplier: 0.9,
        chaos: 0,
        convergeToCenter: 0.25,
        gridlock: true,
        gridlockLineY: this.gridlockLineY,
      });
    } else {
      // 8a_Stomp .. 9_Coda: jam stays stopped while trailing cars pull up bumper-to-bumper
      this.traffic.setDirective({
        maxCars: 1800,
        speedMultiplier: 0.75,
        chaos: 0,
        convergeToCenter: 0,
        gridlock: true,
        gridlockLineY: this.gridlockLineY,
      });
    }
  }

  private lastMusicTime = 0;

  private enterBreakdown(): void {
    if (this.breakdownTriggered) return;
    this.breakdownTriggered = true;

    const startChunk = this.road.getChunkAtY(this.player.y) + 2;
    this.cascade = this.road.scheduleMergeCascade(startChunk, 1, 1);
    const scaleY = this.scene.camera.scaleY || 1;
    const halfH = (this.scene.context?.canvas.height ?? 720) / 2 / scaleY;
    this.gridlockLineY = this.scene.camera.y - halfH - 120;
    this.traffic.setDirective({
      maxCars: 1800,
      gridlock: true,
      gridlockLineY: this.gridlockLineY,
    });
    this.traffic.seedPileupAhead(
      this.gridlockLineY,
      this.cascade.funnelEndY - 400,
      1200,
    );
  }

  private enterShowcase(): void {
    if (this.showcaseTriggered) return;
    this.showcaseTriggered = true;

    this.cameraMode = "showcase";
    this.showcaseOriginY = this.player.y;
    this.funnelTopY = this.cascade
      ? this.cascade.funnelEndY - 300
      : this.player.y - 8200;

    this.targetCamX = 0;
    this.targetCamY = this.showcaseOriginY;
    this.targetCamScale = stompScales[0];
  }

  private enterCoda(): void {
    if (this.codaTriggered) return;
    this.codaTriggered = true;

    this.cameraMode = "zoom_in";
    this.codaStartX = this.camX;
    this.codaStartY = this.camY;
    this.codaStartScale = this.camScale;
  }

  update(dt: number): void {
    const t =
      this.audio.getCurrentTrack() === "main"
        ? this.audio.getMusicTime()
        : this.lastMusicTime;
    this.lastMusicTime = t;

    this.sync.update(t, {
      onSectionChange: (section) => {
        if (section.id === "7_Breakdown") {
          this.enterBreakdown();
        } else if (section.id === "8a_Stomp") {
          this.enterShowcase();
        } else if (section.id === "9_Coda") {
          this.enterCoda();
        }
      },
      onBar: (bar) => {
        if (this.cameraMode !== "showcase") return;

        const stompEndY =
          this.showcaseOriginY + (this.funnelTopY - this.showcaseOriginY) * 0.28;

        if (bar >= 88 && bar < 96) {
          // 8a_Stomp: zoom progressively out and start pivoting forward up the jam
          const barIndex = bar - 88;
          const p = barIndex / 7;
          this.targetCamScale =
            stompScales[Math.min(stompScales.length - 1, barIndex)];
          this.targetCamX = this.player.x * (1 - p);
          this.targetCamY =
            this.showcaseOriginY + (stompEndY - this.showcaseOriginY) * p;
        } else if (bar >= 96 && bar < 112) {
          // 8b_Climax: pivot all the way to the very top of the merge funnel
          const barIndex = bar - 96;
          const p = barIndex / 15;
          this.targetCamY = stompEndY + (this.funnelTopY - stompEndY) * p;
          this.targetCamX = 0;
          this.targetCamScale = 0.28 + p * 0.08;
        } else if (bar >= 112 && bar < 120) {
          // 8c_ScaleFury2: sweep back down toward the player car
          const barIndex = bar - 112;
          const p = barIndex / 7;
          this.targetCamY =
            this.funnelTopY + (this.player.y - this.funnelTopY) * p;
          this.targetCamX = this.player.x * p;
          this.targetCamScale = 0.36 + (0.44 - 0.36) * p;
        }
      },
      onCue: (cue) => {
        if (cue.type === "impact") {
          if (cue.label === "Eruption 1 Impact") {
            this.traffic.pulseBeat(1);
          } else if (cue.label === "Final Gm Chord") {
            // TODO: display "Stuck" title here
          }
        } else if (cue.type === "kick" && snapSectionIsCrazy(t)) {
          this.traffic.pulseBeat(cue.intensity);
        }
      },
      cueTypes: ["impact", "kick"],
    });

    this.applyDirectiveForTime(t);

    // Update camera state
    const desiredFollowScale = this.getFollowZoomScale();
    if (this.cameraMode === "follow") {
      this.camX = this.player.x;
      this.camY = this.player.y;
      const zoomRate = 1 - Math.exp(-modeZoomSpeed * dt);
      this.camScale += (desiredFollowScale - this.camScale) * zoomRate;
      if (Math.abs(desiredFollowScale - this.camScale) < 0.002) {
        this.camScale = desiredFollowScale;
      }
    } else if (this.cameraMode === "showcase") {
      const followRate = 1 - Math.exp(-8 * dt);
      this.camX += (this.targetCamX - this.camX) * followRate;
      this.camY += (this.targetCamY - this.camY) * followRate;
      this.camScale += (this.targetCamScale - this.camScale) * followRate;
    } else {
      // zoom_in (9_Coda)
      if (t >= 149.8) {
        this.camX = this.player.x;
        this.camY = this.player.y;
        const zoomRate = 1 - Math.exp(-modeZoomSpeed * dt);
        this.camScale += (desiredFollowScale - this.camScale) * zoomRate;
        if (Math.abs(desiredFollowScale - this.camScale) < 0.002) {
          this.camScale = desiredFollowScale;
        }
      } else {
        const p = smoothstep(clamp01((t - 135.033) / 14.5));
        this.camX = this.codaStartX + (this.player.x - this.codaStartX) * p;
        this.camY = this.codaStartY + (this.player.y - this.codaStartY) * p;
        this.camScale =
          this.codaStartScale + (desiredFollowScale - this.codaStartScale) * p;
      }
    }

    const effectiveScale = Math.max(0.1, this.camScale);

    this.scene.camera.x = this.camX;
    this.scene.camera.y = this.camY;
    this.scene.camera.scaleX = effectiveScale;
    this.scene.camera.scaleY = effectiveScale;
  }
}

function snapSectionIsCrazy(t: number): boolean {
  return t >= 18.033 && t < 54.033;
}
