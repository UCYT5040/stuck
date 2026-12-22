import { keyPressed, SpriteClass, SpriteSheet } from "kontra";
import type { Animation } from "kontra";
import type { Car, CarInput } from "./car";

export type PersonAnimationName = "idle" | "walking";

export function createPersonSpriteSheet(
  image: HTMLImageElement | HTMLCanvasElement,
) {
  return SpriteSheet({
    image,
    frameWidth: 32,
    frameHeight: 32,
    animations: {
      idle: { frames: 0, frameRate: 1 },
      walking: { frames: [1, 2], frameRate: 7 },
    },
  });
}

export type VehicleIntent = "none" | "enter" | "exit";

export interface WalkInput {
  moveX: number;
  moveY: number;
}

export interface PersonController {
  vehicleIntent: VehicleIntent;
  getDrivingInput(person: Person, car: Car, dt: number): CarInput;
  getWalkingInput?(person: Person, dt: number): WalkInput;
}

export interface SerializedPerson {
  x: number;
  y: number;
  rotation?: number;
  name?: string;
}

export interface PersonOptions {
  x?: number;
  y?: number;
  controller: PersonController;
  image?: HTMLImageElement | HTMLCanvasElement;
  animations?: { [name: string]: Animation };
  name?: string;
}

export const personCollisionRadius = 4.5;
const walkSpeed = 75;
let nextPersonId = 1;

export class Person extends SpriteClass {
  readonly id: number;
  controller: PersonController;
  vehicle: Car | null;
  name?: string;
  active: boolean;

  constructor(options: PersonOptions) {
    super({
      x: options.x ?? 0,
      y: options.y ?? 0,
      width: 32,
      height: 32,
      scaleX: 0.5,
      scaleY: 0.5,
      anchor: { x: 0.5, y: 0.5 },
      ...(options.image ? { image: options.image } : {}),
      ...(options.animations ? { animations: options.animations } : {}),
    });
    this.id = nextPersonId++;
    this.controller = options.controller;
    this.vehicle = null;
    this.name = options.name;
    this.active = true;
  }

  get vehicleIntent(): VehicleIntent {
    return this.controller.vehicleIntent;
  }

  enterCar(car: Car): boolean {
    if (this.vehicle === car || car.driver !== null) {
      return false;
    }
    if (this.vehicle !== null) {
      this.exitCar();
    }
    this.vehicle = car;
    car.driver = this;
    this.x = car.x;
    this.y = car.y;
    this.controller.vehicleIntent = "none";
    return true;
  }

  exitCar(): Car | null {
    const car = this.vehicle;
    if (!car) {
      return null;
    }
    car.driver = null;
    this.vehicle = null;
    const exitPos = car.getDriverExitPosition();
    this.x = exitPos.x;
    this.y = exitPos.y;
    this.rotation = car.car_rotation;
    this.controller.vehicleIntent = "none";
    if (this.animations?.idle && this.currentAnimation !== this.animations.idle) {
      this.playAnimation("idle");
    }
    return car;
  }

  getDrivingInput(car: Car, dt: number): CarInput {
    return this.controller.getDrivingInput(this, car, dt);
  }

  serialize(): SerializedPerson {
    const data: SerializedPerson = {
      x: Math.round(this.x * 100) / 100,
      y: Math.round(this.y * 100) / 100,
      rotation: Math.round(this.rotation * 10000) / 10000,
    };
    if (this.name !== undefined) {
      data.name = this.name;
    }
    return data;
  }

  applySerialized(data: SerializedPerson): void {
    this.x = data.x;
    this.y = data.y;
    this.rotation = typeof data.rotation === "number" ? data.rotation : 0;
    this.name = data.name;
  }

  update(dt = 1 / 60): void {
    if (!this.active || this.vehicle !== null) {
      return;
    }
    if (this.controller.getWalkingInput) {
      const input = this.controller.getWalkingInput(this, dt);
      this.x += input.moveX * walkSpeed * dt;
      this.y += input.moveY * walkSpeed * dt;
      const moving = input.moveX !== 0 || input.moveY !== 0;
      if (moving) {
        this.rotation = Math.atan2(input.moveY, input.moveX) + Math.PI / 2;
      }
      const nextAnim: PersonAnimationName = moving ? "walking" : "idle";
      if (
        this.animations?.[nextAnim] &&
        this.currentAnimation !== this.animations[nextAnim]
      ) {
        this.playAnimation(nextAnim);
      }
    }
    this.advance(dt);
  }

  render(): void {
    if (this.vehicle !== null || (!this.image && !this.currentAnimation)) {
      return;
    }
    super.render();
  }
}

export class PlayerController implements PersonController {
  vehicleIntent: VehicleIntent = "none";

  getDrivingInput(_person: Person, _car: Car, _dt: number): CarInput {
    const input: CarInput = { throttle: 0, steer: 0 };
    if (keyPressed("arrowright") || keyPressed("d")) input.steer = 1;
    if (keyPressed("arrowleft") || keyPressed("a")) input.steer = -1;
    if (keyPressed("arrowdown") || keyPressed("s")) input.throttle = -1;
    if (keyPressed("arrowup") || keyPressed("w")) input.throttle = 1;
    this.vehicleIntent = keyPressed("e") ? "exit" : "none";
    return input;
  }

  getWalkingInput(_person: Person, _dt: number): WalkInput {
    let moveX = 0;
    let moveY = 0;
    if (keyPressed("arrowright") || keyPressed("d")) moveX += 1;
    if (keyPressed("arrowleft") || keyPressed("a")) moveX -= 1;
    if (keyPressed("arrowdown") || keyPressed("s")) moveY += 1;
    if (keyPressed("arrowup") || keyPressed("w")) moveY -= 1;
    if (moveX !== 0 && moveY !== 0) {
      moveX *= Math.SQRT1_2;
      moveY *= Math.SQRT1_2;
    }
    this.vehicleIntent = keyPressed("f") ? "enter" : "none";
    return { moveX, moveY };
  }
}
