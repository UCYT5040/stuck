import type { Scene } from "kontra";
import { Car, type CarController, type CarInput } from "./car";
import { recolorImage } from "./pixel";
import { Random } from "./random";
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
const lateralBlockThreshold = 40;
const hardStopDist = 82;
const rearClearDist = 90;
const mergeLookahead = 380;
const mergeStopBuffer = 90;
const mergeFrontClearance = 115;
const mergeRearClearance = 90;
const mergeLateralClearance = 42;
const reverseSpeed = 75;
const reverseAngleThreshold = 0.18; // ~10 deg
const stuckThreshold = 0.5;
const senseRadiusY = 240;
const bucketSize = 128;
const defaultMaxCars = 45;
const despawnAhead = 1400;
const despawnBehind = 1000;

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export type NpcState = "driving" | "waiting_merge" | "reversing";

export interface NpcOptions {
  targetLane: number;
  cruiseSpeed: number;
  followDistance: number;
  reverseDuration: number;
  road: Road;
  traffic: TrafficManager;
}

export class NpcController implements CarController {
  road: Road;
  traffic: TrafficManager;
  targetLane: number;
  cruiseSpeed: number;
  followDistance: number;
  reverseDuration: number;
  throttle: number;
  steer: number;
  state: NpcState;
  stuckTimer: number;
  reverseTimer: number;

  constructor(options: NpcOptions) {
    this.road = options.road;
    this.traffic = options.traffic;
    this.targetLane = options.targetLane;
    this.cruiseSpeed = options.cruiseSpeed;
    this.followDistance = options.followDistance;
    this.reverseDuration = options.reverseDuration;
    this.throttle = 0.5;
    this.steer = 0;
    this.state = "driving";
    this.stuckTimer = 0;
    this.reverseTimer = 0;
  }

  private isLaneClearForMerge(lane: number, car: Car, nearby: Car[]): boolean {
    const laneCenterX = this.road.getLaneCenterX(lane);
    for (const other of nearby) {
      if (
        Math.abs(other.x - laneCenterX) < mergeLateralClearance &&
        other.y >= car.y - mergeFrontClearance &&
        other.y <= car.y + mergeRearClearance
      ) {
        return false;
      }
    }
    return true;
  }

  getInput(car: Car, dt: number): CarInput {
    // 1. Local basis vectors (car facing upward at rotation = 0)
    const fwdX = Math.sin(car.car_rotation);
    const fwdY = -Math.cos(car.car_rotation);
    const rightX = Math.cos(car.car_rotation);
    const rightY = Math.sin(car.car_rotation);

    // 2. Sense nearby cars in local forward/right frame
    const nearby = this.traffic.getNearbyCars(car, senseRadiusY);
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

    // 4. Compute lookahead target angle for lane tracking
    const targetX = this.road.getLaneCenterX(this.targetLane);
    const desiredAngle =
      Math.atan2(-lookaheadDist, targetX - car.x) + Math.PI / 2;
    const angleDiff = normalizeAngle(desiredAngle - car.car_rotation);

    // 5. Reverse unstick state transitions and target speed
    if (this.state === "reversing") {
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

      if (this.stuckTimer >= stuckThreshold && minRearDist > rearClearDist) {
        this.state = "reversing";
        this.reverseTimer = this.reverseDuration;
        this.stuckTimer = 0;
      }
    }

    let targetSpeed: number;
    if (this.state === "reversing") {
      targetSpeed = -reverseSpeed;
    } else if (this.state === "waiting_merge") {
      targetSpeed = 0;
    } else {
      targetSpeed = this.cruiseSpeed;

      if (upcomingMerge && upcomingMerge.distanceToTaper > mergeStopBuffer) {
        const approachRatio = Math.max(
          0,
          (upcomingMerge.distanceToTaper - mergeStopBuffer) /
            (mergeLookahead - mergeStopBuffer),
        );
        targetSpeed = Math.min(targetSpeed, this.cruiseSpeed * approachRatio);
      }

      if (minForwardDist < hardStopDist) {
        targetSpeed = 0;
      } else if (minForwardDist < this.followDistance) {
        const gapRatio =
          (minForwardDist - hardStopDist) /
          (this.followDistance - hardStopDist);
        const safeSpeed =
          gapRatio *
          Math.min(
            this.cruiseSpeed,
            Math.max(0, blockerVelocity) + gapRatio * this.cruiseSpeed,
          );
        targetSpeed = Math.min(targetSpeed, safeSpeed);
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
  private random: Random;
  private buckets: Map<number, Car[]>;
  private maxCars: number;

  constructor(
    scene: Scene,
    road: Road,
    player: Car,
    carImage: HTMLImageElement,
    options?: { maxCars?: number; seed?: number | string },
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
    this.random = new Random(options?.seed ?? "traffic");
    this.buckets = new Map();
    this.maxCars = options?.maxCars ?? defaultMaxCars;

    this.spawnInitialTraffic();
  }

  private rebuildBuckets(): void {
    this.buckets.clear();
    const addToBucket = (car: Car) => {
      const key = Math.floor(car.y / bucketSize);
      let list = this.buckets.get(key);
      if (!list) {
        list = [];
        this.buckets.set(key, list);
      }
      list.push(car);
    };

    addToBucket(this.player);
    for (const npc of this.npcs) {
      addToBucket(npc);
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

    for (const npc of this.npcs) {
      if (
        Math.abs(npc.x - x) < minDistX &&
        Math.abs(npc.y - y) < minDistY
      ) {
        return false;
      }
    }

    return true;
  }

  private trySpawnCar(
    yMin: number,
    yMax: number,
    avoidPlayerRadius = 0,
  ): boolean {
    const spawnY = this.random.range(yMin, yMax);
    const { minLane, maxLane } = this.road.getLaneRangeAtY(spawnY);

    const halfWidth = (this.scene.context?.canvas.width ?? 1280) / 2;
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
    const spawnX = this.road.getLaneCenterX(lane);

    if (
      avoidPlayerRadius > 0 &&
      Math.hypot(spawnX - this.player.x, spawnY - this.player.y) <
        avoidPlayerRadius
    ) {
      return false;
    }

    if (!this.isSpawnClear(spawnX, spawnY)) {
      return false;
    }

    const cruiseSpeed = this.random.int(110, 190);
    const controller = new NpcController({
      targetLane: lane,
      cruiseSpeed,
      followDistance: this.random.range(145, 185),
      reverseDuration: this.random.range(0.6, 0.85),
      road: this.road,
      traffic: this,
    });

    const car = new Car(
      spawnX,
      spawnY,
      controller,
      this.random.pick(this.carSprites),
    );
    car.car_velocity = cruiseSpeed * 0.8;

    this.npcs.push(car);
    this.scene.add(car);
    return true;
  }

  private spawnInitialTraffic(): void {
    const maxAttempts = this.maxCars * 4;
    let attempts = 0;
    while (this.npcs.length < this.maxCars && attempts < maxAttempts) {
      this.trySpawnCar(this.player.y - 1100, this.player.y + 700, 180);
      attempts++;
    }
    this.rebuildBuckets();
  }

  update(_dt: number): void {
    const camX = this.scene.camera.x;
    const camY = this.scene.camera.y;
    const halfW = (this.scene.context?.canvas.width ?? 1280) / 2;
    const halfH = (this.scene.context?.canvas.height ?? 720) / 2;
    const maxHorizDist = Math.max(1200, halfW + 500);

    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const npc = this.npcs[i];
      if (
        npc.y < camY - despawnAhead ||
        npc.y > camY + despawnBehind ||
        Math.abs(npc.x - camX) > maxHorizDist
      ) {
        this.scene.remove(npc);
        this.npcs.splice(i, 1);
      }
    }

    if (this.npcs.length < this.maxCars) {
      for (let attempt = 0; attempt < 6; attempt++) {
        if (this.npcs.length >= this.maxCars) {
          break;
        }
        const spawnAhead = this.random.chance(0.8);
        if (spawnAhead) {
          this.trySpawnCar(camY - halfH - 500, camY - halfH - 120);
        } else {
          this.trySpawnCar(camY + halfH + 120, camY + halfH + 420);
        }
      }
    }

    this.rebuildBuckets();
  }
}
