import type { Scene, SpriteSheet } from "kontra";
import { Car, type CarInput, type SerializedCar } from "./car";
import {
  createPersonSpriteSheet,
  Person,
  type PersonController,
  type SerializedPerson,
  type VehicleIntent,
} from "./person";
import { recolorImage } from "./pixel";
import { hash2D, Random } from "./random";
import type { Road } from "./road";

const carPalettes: ReadonlyArray<readonly [string, string]> = [
  ["#b7442f", "#862615"], // red
  ["#3b7dd8", "#244e8a"], // blue
  ["#4aa35a", "#2c6b37"], // green
  ["#e0b83a", "#9c7a1a"], // yellow
  ["#cfd4dc", "#8c94a0"], // silver/white
  ["#d97832", "#914817"], // orange
  ["#8a56c2", "#553180"], // purple
];

const lookaheadDist = 140;
const angleDeadzone = Math.PI / 72; // 2.5 deg
const hardStopDist = 82;
const rearClearDist = 90;
const mergeLookahead = 380;
const mergeStopBuffer = 90;
const mergeFrontClearance = 115;
const mergeRearClearance = 90;
const laneOffsetRange = 3;
const reverseSpeed = 75;
const reverseAngleThreshold = 0.18; // ~10 deg
const stuckThreshold = 0.5;
const senseRadiusY = 240;
const bucketSize = 128;
const defaultMaxCars = 45;
const maxTotalWorldCars = 5000;
const activePadX = 500;
const activePadY = 650;
const playerActiveRadius = 700;
const envelopePadX = 900;
const envelopePadY = 1250;
const playerEnvelopeRadius = 900;

interface CameraBounds {
  camX: number;
  camY: number;
  halfW: number;
  halfH: number;
}

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export type NpcState = "driving" | "waiting_merge" | "reversing";

export interface TrafficDirective {
  maxCars: number;
  speedMultiplier: number;
  chaos: number; // 0..1: aggressive lane weaving & tighter spacing
  convergeToCenter: number; // 0..1: slow inward drift toward middle lanes (-1, 0)
  gridlock: boolean; // true: pack tightly & stop traffic
  gridlockLineY: number | null; // cars above this Y stop first to trigger cascading pileup
}

export interface SerializedNpcDriver {
  person: SerializedPerson;
  targetLane: number;
  laneOffsetX: number;
  cruiseSpeed: number;
  followDistance: number;
  reverseDuration: number;
  state: NpcState;
  throttle?: number;
  steer?: number;
}

export interface SerializedNpc {
  car: SerializedCar;
  driver: SerializedNpcDriver | null;
}

export interface SerializedTraffic {
  npcs: SerializedNpc[];
}

export interface NpcOptions {
  targetLane: number;
  laneOffsetX: number;
  cruiseSpeed: number;
  followDistance: number;
  reverseDuration: number;
  laneChangeCooldown: number;
  road: Road;
  traffic: TrafficManager;
}

export class NpcController implements PersonController {
  vehicleIntent: VehicleIntent;
  road: Road;
  traffic: TrafficManager;
  targetLane: number;
  laneOffsetX: number;
  cruiseSpeed: number;
  followDistance: number;
  reverseDuration: number;
  laneChangeCooldown: number;
  throttle: number;
  steer: number;
  state: NpcState;
  stuckTimer: number;
  reverseTimer: number;

  constructor(options: NpcOptions) {
    this.vehicleIntent = "none";
    this.road = options.road;
    this.traffic = options.traffic;
    this.targetLane = options.targetLane;
    this.laneOffsetX = options.laneOffsetX;
    this.cruiseSpeed = options.cruiseSpeed;
    this.followDistance = options.followDistance;
    this.reverseDuration = options.reverseDuration;
    this.laneChangeCooldown = options.laneChangeCooldown;
    this.throttle = 0.5;
    this.steer = 0;
    this.state = "driving";
    this.stuckTimer = 0;
    this.reverseTimer = 0;
  }

  private isLaneClearForMerge(
    lane: number,
    car: Car,
    nearby: Car[],
    frontClearance = mergeFrontClearance,
    rearClearance = mergeRearClearance,
  ): boolean {
    const laneCenterX = this.road.getLaneCenterX(lane);
    const mergeLateralClearance = this.road.laneWidth * 0.68;
    for (const other of nearby) {
      if (
        Math.abs(other.x - laneCenterX) < mergeLateralClearance &&
        other.y >= car.y - frontClearance &&
        other.y <= car.y + rearClearance
      ) {
        return false;
      }
    }
    return true;
  }

  getDrivingInput(_person: Person, car: Car, dt: number): CarInput {
    const {
      speedMultiplier,
      chaos,
      convergeToCenter,
      gridlock,
      gridlockLineY,
    } = this.traffic.directive;
    const isGridlocked =
      gridlock &&
      (speedMultiplier <= 0.01 ||
        (gridlockLineY !== null && car.y <= gridlockLineY));

    // Fast path for already-stopped gridlocked cars (keeps 1,000+ parked cars free)
    if (
      isGridlocked &&
      !car.isAwake() &&
      Math.abs(this.throttle) < 0.01 &&
      Math.abs(this.steer) < 0.01
    ) {
      return { throttle: 0, steer: 0 };
    }

    // 1. Local basis vectors (car facing upward at rotation = 0)
    const fwdX = Math.sin(car.car_rotation);
    const fwdY = -Math.cos(car.car_rotation);
    const rightX = Math.cos(car.car_rotation);
    const rightY = Math.sin(car.car_rotation);

    // 2. Sense nearby cars in local forward/right frame
    const nearby = this.traffic.getNearbyCars(car, senseRadiusY);
    const lateralBlockThreshold = Math.min(34, this.road.laneWidth * 0.65);
    let minForwardDist = Infinity;
    let blockerVelocity = Infinity;
    let minRearDist = Infinity;

    for (const other of nearby) {
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const forwardDist = dx * fwdX + dy * fwdY;
      const sideDist = dx * rightX + dy * rightY;
      if (Math.abs(sideDist) >= lateralBlockThreshold) {
        continue;
      }
      if (forwardDist > 0 && forwardDist < minForwardDist) {
        minForwardDist = forwardDist;
        blockerVelocity = other.car_velocity;
      } else if (forwardDist < 0 && -forwardDist < minRearDist) {
        minRearDist = -forwardDist;
      }
    }

    // 3. Check upcoming merge for current target lane
    const upcomingMerge = this.road.getUpcomingMergeForLane(
      this.targetLane,
      car.y,
      mergeLookahead,
    );

    if (upcomingMerge && this.state !== "reversing") {
      if (this.isLaneClearForMerge(upcomingMerge.targetLane, car, nearby)) {
        this.targetLane = upcomingMerge.targetLane;
        this.state = "driving";
      } else if (upcomingMerge.distanceToTaper <= mergeStopBuffer) {
        this.state = "waiting_merge";
      }
    } else if (!upcomingMerge && this.state === "waiting_merge") {
      this.state = "driving";
    }

    // Lane changes: slow inward convergence takes priority after Eruption 1
    if (
      !gridlock &&
      !isGridlocked &&
      this.state === "driving" &&
      !upcomingMerge
    ) {
      if (convergeToCenter > 0.3) {
        if (this.targetLane < -1 || this.targetLane > 0) {
          this.laneChangeCooldown -= dt * (0.35 + convergeToCenter * 0.65);
          if (this.laneChangeCooldown <= 0) {
            const hash = Math.abs(Math.sin(car.x * 0.137 + car.y * 0.071));
            this.laneChangeCooldown =
              1.3 + (1 - convergeToCenter) * 1.2 + hash * 0.8;
            const { minLane, maxLane } = this.road.getLaneRangeAtY(car.y - 160);
            const inwardDir = this.targetLane < -1 ? 1 : -1;
            const candidateLane = this.targetLane + inwardDir;
            if (
              candidateLane >= minLane &&
              candidateLane <= maxLane &&
              this.isLaneClearForMerge(candidateLane, car, nearby, 78, 65)
            ) {
              this.targetLane = candidateLane;
            }
          }
        }
      } else if (chaos > 0.1) {
        this.laneChangeCooldown -= dt * (0.8 + chaos * 2.4);
        if (this.laneChangeCooldown <= 0) {
          const hash = Math.abs(Math.sin(car.x * 0.137 + car.y * 0.071));
          this.laneChangeCooldown = 0.25 + (1 - chaos) * 1.1 + hash * 0.4;
          const { minLane, maxLane } = this.road.getLaneRangeAtY(car.y - 160);
          let dir = hash > 0.5 ? 1 : -1;
          if (this.targetLane <= minLane) dir = 1;
          if (this.targetLane >= maxLane) dir = -1;

          const frontClear =
            chaos >= 0.7 ? 62 : mergeFrontClearance * (1 - chaos * 0.35);
          const rearClear =
            chaos >= 0.7 ? 52 : mergeRearClearance * (1 - chaos * 0.35);

          const primary = this.targetLane + dir;
          const fallback = this.targetLane - dir;
          if (
            primary >= minLane &&
            primary <= maxLane &&
            this.isLaneClearForMerge(
              primary,
              car,
              nearby,
              frontClear,
              rearClear,
            )
          ) {
            this.targetLane = primary;
          } else if (
            fallback >= minLane &&
            fallback <= maxLane &&
            this.isLaneClearForMerge(
              fallback,
              car,
              nearby,
              frontClear,
              rearClear,
            )
          ) {
            this.targetLane = fallback;
          }
        }
      }
    }

    // 4. Compute lookahead target angle for lane tracking
    const targetX = this.road.getLaneCenterX(this.targetLane) + this.laneOffsetX;
    const desiredAngle =
      Math.atan2(-lookaheadDist, targetX - car.x) + Math.PI / 2;
    const angleDiff = normalizeAngle(desiredAngle - car.car_rotation);

    // 5. Reverse unstick state transitions and target speed
    if (isGridlocked) {
      if (this.state === "reversing") {
        this.state = "driving";
      }
      this.stuckTimer = 0;
    } else if (this.state === "reversing") {
      this.reverseTimer -= dt;
      if (this.reverseTimer <= 0 || minRearDist < hardStopDist - 10) {
        this.state = "driving";
        this.stuckTimer = 0;
      }
    } else {
      const isBlockedClose = minForwardDist < hardStopDist + 16;
      const isNearlyStopped = Math.abs(car.car_velocity) < 15;
      const isMisaligned = Math.abs(angleDiff) > reverseAngleThreshold;
      const isPastTaper =
        upcomingMerge !== null && upcomingMerge.distanceToTaper <= 0;

      if (isBlockedClose && isNearlyStopped && (isMisaligned || isPastTaper)) {
        this.stuckTimer += dt;
      } else {
        this.stuckTimer = 0;
      }

      if (!gridlock && this.stuckTimer >= stuckThreshold && minRearDist > rearClearDist) {
        this.state = "reversing";
        this.reverseTimer = this.reverseDuration;
        this.stuckTimer = 0;
      }
    }

    const activeHardStop = gridlock ? 78 : hardStopDist;
    const effectiveCruise =
      this.cruiseSpeed *
      speedMultiplier *
      (1 + chaos * 0.25 * this.traffic.beatImpulse);
    const effectiveFollow = gridlock
      ? activeHardStop + 44
      : Math.max(activeHardStop + 24, this.followDistance - chaos * 45);

    let targetSpeed: number;
    if (isGridlocked) {
      targetSpeed = 0;
    } else if (this.state === "reversing") {
      targetSpeed = -reverseSpeed;
    } else if (this.state === "waiting_merge") {
      targetSpeed = 0;
    } else {
      targetSpeed = effectiveCruise;

      if (upcomingMerge && upcomingMerge.distanceToTaper > mergeStopBuffer) {
        const approachRatio = Math.max(
          0,
          (upcomingMerge.distanceToTaper - mergeStopBuffer) /
            (mergeLookahead - mergeStopBuffer),
        );
        targetSpeed = Math.min(targetSpeed, effectiveCruise * approachRatio);
      }

      if (minForwardDist < activeHardStop) {
        targetSpeed = 0;
      } else if (minForwardDist < effectiveFollow) {
        const gapRatio =
          (minForwardDist - activeHardStop) / (effectiveFollow - activeHardStop);
        if (gridlock) {
          targetSpeed = Math.min(
            targetSpeed,
            Math.max(35, gapRatio * effectiveCruise),
          );
        } else {
          const safeSpeed =
            gapRatio *
            Math.min(
              effectiveCruise,
              Math.max(0, blockerVelocity) + gapRatio * effectiveCruise,
            );
          targetSpeed = Math.min(targetSpeed, safeSpeed);
        }
      }
    }

    // 6. 75% / 25% steering smoothing
    let desiredSteer = 0;
    if (angleDiff > angleDeadzone) {
      desiredSteer = 1;
    } else if (angleDiff < -angleDeadzone) {
      desiredSteer = -1;
    }
    if (this.state === "reversing") {
      desiredSteer = car.car_velocity <= 0 ? -desiredSteer : 0;
    }

    if (desiredSteer !== 0) {
      this.steer = 0.75 * this.steer + 0.25 * desiredSteer;
    } else {
      this.steer = 0.75 * this.steer;
    }
    if (Math.abs(this.steer) < 0.01) {
      this.steer = 0;
    }

    // 7. 75% / 25% throttle smoothing
    if (targetSpeed > 0) {
      if (car.car_velocity < targetSpeed) {
        this.throttle = 0.75 * this.throttle + 0.25;
      } else if (car.car_velocity > targetSpeed) {
        this.throttle = 0.75 * this.throttle;
      }
    } else if (targetSpeed === 0) {
      if (car.car_velocity > 15) {
        this.throttle = 0.75 * this.throttle - 0.25;
      } else if (car.car_velocity < -15) {
        this.throttle = 0.75 * this.throttle + 0.25;
      } else {
        this.throttle = 0.75 * this.throttle;
      }
    } else {
      if (car.car_velocity > targetSpeed) {
        this.throttle = 0.75 * this.throttle - 0.25;
      } else {
        this.throttle = 0.75 * this.throttle;
      }
    }
    if (Math.abs(this.throttle) < 0.005) {
      this.throttle = 0;
    }

    return { throttle: this.throttle, steer: this.steer };
  }
}

export class TrafficManager {
  private scene: Scene;
  private road: Road;
  private player: Car;
  private npcs: Car[];
  private carSprites: HTMLCanvasElement[];
  private personSheet: SpriteSheet;
  private random: Random;
  private buckets: Map<number, Car[]>;
  private bucketPool: Car[][];
  private usedBuckets: Car[][];
  private activeCarsBuffer: Car[];
  private activeNpcCount: number;
  private envelopeNpcCount: number;
  private allCarsBuffer: Car[];
  private maxCars: number;
  private packCooldown: number;
  directive: TrafficDirective;
  beatImpulse: number;

  constructor(
    scene: Scene,
    road: Road,
    player: Car,
    carImage: HTMLImageElement,
    personImage: HTMLImageElement,
    options?: {
      maxCars?: number;
      seed?: number | string;
      initialState?: SerializedTraffic;
    },
  ) {
    this.scene = scene;
    this.road = road;
    this.player = player;
    this.npcs = [];
    this.carSprites = carPalettes.map(([light, dark]) =>
      recolorImage(carImage, [
        ["#b7442f", light],
        ["#862615", dark],
      ]),
    );
    this.personSheet = createPersonSpriteSheet(personImage);
    this.random = new Random(options?.seed ?? "traffic");
    this.buckets = new Map();
    this.bucketPool = [];
    this.usedBuckets = [];
    this.activeCarsBuffer = [];
    this.activeNpcCount = 0;
    this.envelopeNpcCount = 0;
    this.allCarsBuffer = [];
    this.maxCars = options?.maxCars ?? defaultMaxCars;
    this.packCooldown = 0;
    this.directive = {
      maxCars: this.maxCars,
      speedMultiplier: 1,
      chaos: 0,
      convergeToCenter: 0,
      gridlock: false,
      gridlockLineY: null,
    };
    this.beatImpulse = 0;

    if (options?.initialState) {
      this.loadState(options.initialState);
    } else {
      this.spawnInitialTraffic();
    }
  }

  serialize(): SerializedTraffic {
    const npcs: SerializedNpc[] = [];
    for (const car of this.npcs) {
      if (car.driver && car.driver.controller instanceof NpcController) {
        const ctrl = car.driver.controller;
        npcs.push({
          car: car.serialize(),
          driver: {
            person: car.driver.serialize(),
            targetLane: ctrl.targetLane,
            laneOffsetX: Math.round(ctrl.laneOffsetX * 100) / 100,
            cruiseSpeed: ctrl.cruiseSpeed,
            followDistance: Math.round(ctrl.followDistance * 100) / 100,
            reverseDuration: Math.round(ctrl.reverseDuration * 100) / 100,
            state: ctrl.state,
            throttle: Math.round(ctrl.throttle * 1000) / 1000,
            steer: Math.round(ctrl.steer * 1000) / 1000,
          },
        });
      } else {
        npcs.push({
          car: car.serialize(),
          driver: null,
        });
      }
    }
    return { npcs };
  }

  loadState(data: SerializedTraffic): void {
    for (const existing of this.npcs) {
      this.scene.remove(existing);
    }
    this.npcs.length = 0;

    for (const entry of data.npcs) {
      const paletteIndex =
        ((entry.car.paletteIndex | 0) % this.carSprites.length +
          this.carSprites.length) %
        this.carSprites.length;
      const car = new Car(
        entry.car.x,
        entry.car.y,
        this.carSprites[paletteIndex],
        paletteIndex,
      );
      car.applySerialized({ ...entry.car, paletteIndex });

      if (entry.driver) {
        const controller = new NpcController({
          targetLane: entry.driver.targetLane,
          laneOffsetX: entry.driver.laneOffsetX,
          cruiseSpeed: entry.driver.cruiseSpeed,
          followDistance: entry.driver.followDistance,
          reverseDuration: entry.driver.reverseDuration,
          laneChangeCooldown: this.random.range(0.8, 2.2),
          road: this.road,
          traffic: this,
        });
        controller.state = entry.driver.state;
        controller.throttle =
          typeof entry.driver.throttle === "number"
            ? entry.driver.throttle
            : car.isAwake()
              ? 0.5
              : 0;
        controller.steer =
          typeof entry.driver.steer === "number" ? entry.driver.steer : 0;

        const driver = new Person({
          x: entry.driver.person.x,
          y: entry.driver.person.y,
          controller,
          animations: this.personSheet.animations,
        });
        driver.applySerialized(entry.driver.person);
        driver.enterCar(car);
      }

      this.npcs.push(car);
      this.scene.add(car);
    }

    this.refreshActiveAndBuckets();
  }

  setDirective(partial: Partial<TrafficDirective>): void {
    this.directive = { ...this.directive, ...partial };
    this.maxCars = this.directive.maxCars;
  }

  pulseBeat(amount = 1): void {
    this.beatImpulse = Math.max(this.beatImpulse, amount);
  }

  getActiveCars(): readonly Car[] {
    return this.activeCarsBuffer;
  }

  getAllCars(): readonly Car[] {
    this.allCarsBuffer.length = 0;
    this.allCarsBuffer.push(this.player);
    for (const npc of this.npcs) {
      this.allCarsBuffer.push(npc);
    }
    return this.allCarsBuffer;
  }

  private getCameraBounds(): CameraBounds {
    const scaleX = this.scene.camera.scaleX || 1;
    const scaleY = this.scene.camera.scaleY || 1;
    return {
      camX: this.scene.camera.x,
      camY: this.scene.camera.y,
      halfW: (this.scene.context?.canvas.width ?? 1280) / 2 / scaleX,
      halfH: (this.scene.context?.canvas.height ?? 720) / 2 / scaleY,
    };
  }

  private isInActiveWindow(x: number, y: number, b: CameraBounds): boolean {
    return (
      (Math.abs(x - b.camX) <= b.halfW + activePadX &&
        Math.abs(y - b.camY) <= b.halfH + activePadY) ||
      (Math.abs(x - this.player.x) <= playerActiveRadius &&
        Math.abs(y - this.player.y) <= playerActiveRadius)
    );
  }

  private isInEnvelope(x: number, y: number, b: CameraBounds): boolean {
    return (
      (Math.abs(x - b.camX) <= b.halfW + envelopePadX &&
        Math.abs(y - b.camY) <= b.halfH + envelopePadY) ||
      (Math.abs(x - this.player.x) <= playerEnvelopeRadius &&
        Math.abs(y - this.player.y) <= playerEnvelopeRadius)
    );
  }

  private isOnScreen(x: number, y: number, margin = 90): boolean {
    const b = this.getCameraBounds();
    return (
      Math.abs(x - b.camX) < b.halfW + margin &&
      Math.abs(y - b.camY) < b.halfH + margin
    );
  }

  private lanePhaseOffset(lane: number): number {
    return Math.floor(hash2D(1337, lane, 0) * 86);
  }

  packGridlockRegion(
    yTop: number,
    yBottom: number,
    xMin: number,
    xMax: number,
    maxToSpawn: number,
  ): number {
    const bounds = this.getCameraBounds();
    const stepY = 86;
    const laneMin = this.road.getLaneAtX(xMin);
    const laneMax = this.road.getLaneAtX(xMax);
    let spawned = 0;

    // Snap rows to a fixed global world-Y grid so repeated ticks never misalign
    const startBaseY = Math.ceil(yBottom / stepY) * stepY + stepY;
    for (let baseY = startBaseY; baseY >= yTop; baseY -= stepY) {
      if (
        spawned >= maxToSpawn ||
        this.envelopeNpcCount >= this.maxCars ||
        this.npcs.length >= maxTotalWorldCars
      ) {
        break;
      }
      for (let lane = laneMin; lane <= laneMax; lane++) {
        if (
          spawned >= maxToSpawn ||
          this.envelopeNpcCount >= this.maxCars ||
          this.npcs.length >= maxTotalWorldCars
        ) {
          break;
        }
        const laneOffsetX = this.random.range(
          -laneOffsetRange,
          laneOffsetRange,
        );
        const laneX = this.road.getLaneCenterX(lane) + laneOffsetX;
        const spawnMinDistX = this.road.laneWidth * 0.72;
        const phase = this.lanePhaseOffset(lane);
        const jitter =
          Math.sin(lane * 12.9898 + baseY * 0.0173) * 3;
        const slotY = baseY - phase + jitter;
        if (slotY < yTop || slotY > yBottom) {
          continue;
        }
        if (this.isOnScreen(laneX, slotY, 90)) {
          continue;
        }
        const { minLane, maxLane } = this.road.getLaneRangeAtY(slotY);
        if (lane < minLane || lane > maxLane) {
          continue;
        }
        if (
          Math.abs(laneX - this.player.x) < spawnMinDistX &&
          Math.abs(slotY - this.player.y) < 85
        ) {
          continue;
        }
        if (!this.isSpawnClear(laneX, slotY, 74, spawnMinDistX)) {
          continue;
        }

        const cruiseSpeed = this.random.int(110, 190);
        const controller = new NpcController({
          targetLane: lane,
          laneOffsetX,
          cruiseSpeed,
          followDistance: this.random.range(120, 155),
          reverseDuration: this.random.range(0.6, 0.85),
          laneChangeCooldown: this.random.range(0.8, 2.2),
          road: this.road,
          traffic: this,
        });

        const paletteIndex = this.random.int(0, this.carSprites.length - 1);
        const car = new Car(
          laneX,
          slotY,
          this.carSprites[paletteIndex],
          paletteIndex,
        );
        car.car_velocity = 0;
        controller.throttle = 0;
        const headingJitter = (this.random.next() * 2 - 1) * 0.035;
        car.car_rotation = headingJitter;
        car.rotation = headingJitter;

        const driver = new Person({
          x: laneX,
          y: slotY,
          controller,
          animations: this.personSheet.animations,
        });
        driver.enterCar(car);

        this.registerSpawnedCar(car, bounds);
        spawned++;
      }
    }

    return spawned;
  }

  seedPileupAhead(startY: number, endY: number, count: number): void {
    const bounds = this.getCameraBounds();
    const offscreenTop = bounds.camY - bounds.halfH - 100;
    const yTop = Math.min(startY, endY);
    const yBottom = Math.min(Math.max(startY, endY), offscreenTop);
    if (yBottom < yTop) return;

    this.clearBuckets();
    this.addToBucket(this.player);
    for (const npc of this.npcs) {
      this.addToBucket(npc);
    }

    this.packGridlockRegion(
      yTop,
      yBottom,
      -this.road.leftLanes * this.road.laneWidth,
      this.road.rightLanes * this.road.laneWidth,
      count,
    );

    this.refreshActiveAndBuckets(bounds);
  }

  private clearBuckets(): void {
    this.buckets.clear();
    while (this.usedBuckets.length > 0) {
      const arr = this.usedBuckets.pop()!;
      arr.length = 0;
      this.bucketPool.push(arr);
    }
  }

  private addToBucket(car: Car): void {
    const key = Math.floor(car.y / bucketSize);
    let list = this.buckets.get(key);
    if (!list) {
      list = this.bucketPool.pop() ?? [];
      this.buckets.set(key, list);
      this.usedBuckets.push(list);
    }
    list.push(car);
  }

  private refreshActiveAndBuckets(bounds = this.getCameraBounds()): void {
    this.clearBuckets();
    this.activeCarsBuffer.length = 0;
    this.player.active = true;
    this.activeCarsBuffer.push(this.player);
    this.addToBucket(this.player);
    this.activeNpcCount = 0;
    this.envelopeNpcCount = 0;

    for (const npc of this.npcs) {
      const active = this.isInActiveWindow(npc.x, npc.y, bounds);
      npc.active = active;
      if (active) {
        this.activeCarsBuffer.push(npc);
        this.activeNpcCount++;
      }
      if (active || this.isInEnvelope(npc.x, npc.y, bounds)) {
        this.addToBucket(npc);
        this.envelopeNpcCount++;
      }
    }
  }

  private registerSpawnedCar(car: Car, bounds: CameraBounds): void {
    this.npcs.push(car);
    this.scene.add(car);
    this.addToBucket(car);
    const active = this.isInActiveWindow(car.x, car.y, bounds);
    car.active = active;
    if (active) {
      this.activeCarsBuffer.push(car);
      this.activeNpcCount++;
    }
    if (active || this.isInEnvelope(car.x, car.y, bounds)) {
      this.envelopeNpcCount++;
    }
  }

  getNearbyCars(car: Car, radiusY: number): Car[] {
    const minBucket = Math.floor((car.y - radiusY) / bucketSize);
    const maxBucket = Math.floor((car.y + radiusY) / bucketSize);
    const result: Car[] = [];

    for (let key = minBucket; key <= maxBucket; key++) {
      const list = this.buckets.get(key);
      if (!list) continue;
      for (const other of list) {
        if (other !== car) {
          result.push(other);
        }
      }
    }

    return result;
  }

  private isSpawnClear(
    x: number,
    y: number,
    minDistY = 150,
    minDistX = 52,
  ): boolean {
    if (
      Math.abs(this.player.x - x) < minDistX &&
      Math.abs(this.player.y - y) < minDistY
    ) {
      return false;
    }

    const minBucket = Math.floor((y - minDistY) / bucketSize);
    const maxBucket = Math.floor((y + minDistY) / bucketSize);
    for (let key = minBucket; key <= maxBucket; key++) {
      const list = this.buckets.get(key);
      if (!list) continue;
      for (const npc of list) {
        if (npc === this.player) continue;
        if (
          Math.abs(npc.x - x) < minDistX &&
          Math.abs(npc.y - y) < minDistY
        ) {
          return false;
        }
      }
    }

    return true;
  }

  private trySpawnCar(
    yMin: number,
    yMax: number,
    avoidPlayerRadius = 0,
    allowOnScreen = false,
  ): boolean {
    if (this.npcs.length >= maxTotalWorldCars) {
      return false;
    }
    const spawnY = this.random.range(yMin, yMax);
    const { minLane, maxLane } = this.road.getLaneRangeAtY(spawnY);

    const scaleX = this.scene.camera.scaleX || 1;
    const halfWidth = (this.scene.context?.canvas.width ?? 1280) / 2 / scaleX;
    const corridorMinLane = this.road.getLaneAtX(
      this.scene.camera.x - halfWidth - 256,
    );
    const corridorMaxLane = this.road.getLaneAtX(
      this.scene.camera.x + halfWidth + 256,
    );
    const overlapMin = Math.max(minLane, corridorMinLane);
    const overlapMax = Math.min(maxLane, corridorMaxLane);
    const spawnMinLane = overlapMin <= overlapMax ? overlapMin : minLane;
    const spawnMaxLane = overlapMin <= overlapMax ? overlapMax : maxLane;

    const lane = this.random.int(spawnMinLane, spawnMaxLane);
    const laneOffsetX = this.random.range(-laneOffsetRange, laneOffsetRange);
    const spawnX = this.road.getLaneCenterX(lane) + laneOffsetX;

    if (!allowOnScreen && this.isOnScreen(spawnX, spawnY, 90)) {
      return false;
    }

    if (
      avoidPlayerRadius > 0 &&
      Math.hypot(spawnX - this.player.x, spawnY - this.player.y) <
        avoidPlayerRadius
    ) {
      return false;
    }

    const minDistY = this.directive.gridlock
      ? 74
      : this.maxCars >= 120
        ? 105
        : 150;
    const spawnMinDistX = this.road.laneWidth * 0.72;
    if (!this.isSpawnClear(spawnX, spawnY, minDistY, spawnMinDistX)) {
      return false;
    }

    const cruiseSpeed = this.random.int(110, 190);
    const controller = new NpcController({
      targetLane: lane,
      laneOffsetX,
      cruiseSpeed,
      followDistance: this.random.range(145, 185),
      reverseDuration: this.random.range(0.6, 0.85),
      laneChangeCooldown: this.random.range(0.8, 2.2),
      road: this.road,
      traffic: this,
    });

    const paletteIndex = this.random.int(0, this.carSprites.length - 1);
    const car = new Car(
      spawnX,
      spawnY,
      this.carSprites[paletteIndex],
      paletteIndex,
    );
    const startStopped =
      this.directive.gridlock &&
      (this.directive.speedMultiplier < 0.05 ||
        (this.directive.gridlockLineY !== null &&
          spawnY <= this.directive.gridlockLineY));
    car.car_velocity = startStopped
      ? 0
      : cruiseSpeed * this.directive.speedMultiplier * 0.8;
    if (startStopped) {
      controller.throttle = 0;
    }

    const driver = new Person({
      x: spawnX,
      y: spawnY,
      controller,
      animations: this.personSheet.animations,
    });
    driver.enterCar(car);

    this.registerSpawnedCar(car, this.getCameraBounds());
    return true;
  }

  private spawnInitialTraffic(): void {
    this.refreshActiveAndBuckets();
    const maxAttempts = this.maxCars * 4;
    let attempts = 0;
    while (
      this.npcs.length < this.maxCars &&
      this.npcs.length < maxTotalWorldCars &&
      attempts < maxAttempts
    ) {
      this.trySpawnCar(this.player.y - 1100, this.player.y + 700, 180, true);
      attempts++;
    }
  }

  update(dt: number): void {
    this.beatImpulse = Math.max(0, this.beatImpulse - dt * 4);

    const bounds = this.getCameraBounds();
    this.refreshActiveAndBuckets(bounds);

    if (this.packCooldown > 0) {
      this.packCooldown -= dt;
    }

    if (this.npcs.length < maxTotalWorldCars) {
      if (this.directive.gridlock) {
        if (this.envelopeNpcCount < this.maxCars) {
          // Stream moving cars in from off-screen behind so they physically pack into the queue
          for (let attempt = 0; attempt < 12; attempt++) {
            if (
              this.envelopeNpcCount >= this.maxCars ||
              this.npcs.length >= maxTotalWorldCars
            ) {
              break;
            }
            this.trySpawnCar(
              bounds.camY + bounds.halfH + 100,
              bounds.camY + bounds.halfH + 480,
            );
          }
          // Throttle off-screen perimeter packing (~12 Hz) instead of rescanning full slots at 60 Hz
          if (this.packCooldown <= 0) {
            this.packCooldown = 0.08;
            this.packGridlockRegion(
              bounds.camY - bounds.halfH - 1200,
              bounds.camY + bounds.halfH + 600,
              bounds.camX - bounds.halfW - 850,
              bounds.camX + bounds.halfW + 850,
              320,
            );
          }
        }
      } else if (this.activeNpcCount < this.maxCars) {
        const maxAttempts = this.maxCars >= 120 ? 24 : 10;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (
            this.activeNpcCount >= this.maxCars ||
            this.npcs.length >= maxTotalWorldCars
          ) {
            break;
          }
          const spawnAhead = this.random.chance(0.8);
          if (spawnAhead) {
            this.trySpawnCar(
              bounds.camY - bounds.halfH - 500,
              bounds.camY - bounds.halfH - 120,
            );
          } else {
            this.trySpawnCar(
              bounds.camY + bounds.halfH + 120,
              bounds.camY + bounds.halfH + 420,
            );
          }
        }
      }
    }
  }
}
