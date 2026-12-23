import { SpriteClass } from "kontra";
import type { Person } from "./person";

export interface CarInput {
  // Both of these are from -1 to 1
  throttle: number;
  steer: number;
}

export interface SerializedCar {
  x: number;
  y: number;
  car_velocity: number;
  car_rotation: number;
  health: number;
  maxHealth: number;
  paletteIndex: number;
}

export const carPalettes: ReadonlyArray<readonly [light: string, dark: string]> =
  [
    ["#b7442f", "#862615"], // red
    ["#3b7dd8", "#244e8a"], // blue
    ["#4aa35a", "#2c6b37"], // green
    ["#e0b83a", "#9c7a1a"], // yellow
    ["#cfd4dc", "#8c94a0"], // silver/white
    ["#d97832", "#914817"], // orange
    ["#8a56c2", "#553180"], // purple
  ];

export function getCarColor(paletteIndex: number): string {
  const len = carPalettes.length;
  const idx = ((Math.trunc(paletteIndex) % len) + len) % len;
  return carPalettes[idx][0];
}

export const carCapsuleRadius = 16;
export const carCapsuleRearFwd = 5;
export const carCapsuleFrontFwd = 30;
export const carCenterForwardOffset = 17.5;
export const carBoundingRadius = 28.5;

const tireHalfTrack = 15;
const frontAxleFwd = 36;
const rearAxleFwd = 4;

const pixelsPerRotation = 128;
const rotationIncrement = Math.PI / 36;
const acceleration = 400;
const maxVelocity = 2000;
const lateralGripScale = 0.45;
const rotationalInertia = 2600;
const maxAngularVelocity = 5;
const damageCooldownSec = 0.15;
const driverExitSideOffset = 28;
const zeroCarInput: CarInput = { throttle: 0, steer: 0 };

let nextCarId = 1;

export class Car extends SpriteClass {
  readonly id: number;
  driver: Person | null;
  car_velocity: number;
  car_rotation: number;
  slideX: number;
  slideY: number;
  angularVelocity: number;
  pivotLocalSide: number;
  pivotLocalFwd: number;
  maxHealth: number;
  health: number;
  paletteIndex: number;
  active: boolean;
  private damageCooldown: number;

  constructor(
    x: number,
    y: number,
    image: HTMLImageElement | HTMLCanvasElement,
    paletteIndex = 0,
  ) {
    super({
      x,
      y,
      image,
      width: 32,
      height: 32,
      scaleX: 2,
      scaleY: 2,
      anchor: { x: 0.5, y: 0.75 },
    });
    this.id = nextCarId++;
    this.driver = null;
    this.car_velocity = 0;
    this.car_rotation = 0;
    this.slideX = 0;
    this.slideY = 0;
    this.angularVelocity = 0;
    this.pivotLocalSide = 0;
    this.pivotLocalFwd = rearAxleFwd;
    this.maxHealth = 100;
    this.health = 100;
    this.paletteIndex = paletteIndex;
    this.active = true;
    this.damageCooldown = 0;
  }

  serialize(): SerializedCar {
    return {
      x: Math.round(this.x * 100) / 100,
      y: Math.round(this.y * 100) / 100,
      car_velocity: Math.round(this.car_velocity * 100) / 100,
      car_rotation: Math.round(this.car_rotation * 10000) / 10000,
      health: Math.round(this.health * 100) / 100,
      maxHealth: this.maxHealth,
      paletteIndex: this.paletteIndex,
    };
  }

  applySerialized(data: SerializedCar): void {
    this.x = data.x;
    this.y = data.y;
    this.car_velocity = data.car_velocity;
    this.car_rotation = data.car_rotation;
    this.rotation =
      Math.round(data.car_rotation / rotationIncrement) * rotationIncrement;
    this.maxHealth = data.maxHealth;
    this.health = data.health;
    this.paletteIndex = data.paletteIndex;
    this.slideX = 0;
    this.slideY = 0;
    this.angularVelocity = 0;
    this.damageCooldown = 0;
    if (this.driver !== null) {
      this.driver.x = this.x;
      this.driver.y = this.y;
    }
  }

  getDriverExitPosition(): { x: number; y: number } {
    const fwdX = Math.sin(this.car_rotation);
    const fwdY = -Math.cos(this.car_rotation);
    const rightX = Math.cos(this.car_rotation);
    const rightY = Math.sin(this.car_rotation);
    return {
      x: this.x + fwdX * carCenterForwardOffset - rightX * driverExitSideOffset,
      y: this.y + fwdY * carCenterForwardOffset - rightY * driverExitSideOffset,
    };
  }

  isAwake(): boolean {
    return (
      Math.abs(this.car_velocity) > 0.5 ||
      Math.abs(this.slideX) > 0.5 ||
      Math.abs(this.slideY) > 0.5 ||
      Math.abs(this.angularVelocity) > 0.01
    );
  }

  getWorldVelocity(): { vx: number; vy: number } {
    const fwdX = Math.sin(this.car_rotation);
    const fwdY = -Math.cos(this.car_rotation);
    return {
      vx: fwdX * this.car_velocity + this.slideX,
      vy: fwdY * this.car_velocity + this.slideY,
    };
  }

  applyDamage(amount: number): void {
    if (amount <= 0 || this.damageCooldown > 0) {
      return;
    }
    this.health = Math.max(0, this.health - amount);
    this.damageCooldown = damageCooldownSec;
  }

  applyLinearImpulse(impulseX: number, impulseY: number): void {
    const fwdX = Math.sin(this.car_rotation);
    const fwdY = -Math.cos(this.car_rotation);
    const rightX = Math.cos(this.car_rotation);
    const rightY = Math.sin(this.car_rotation);

    const longImpulse = impulseX * fwdX + impulseY * fwdY;
    const latImpulse = impulseX * rightX + impulseY * rightY;

    this.car_velocity = Math.max(
      -maxVelocity,
      Math.min(maxVelocity, this.car_velocity + longImpulse),
    );
    this.slideX += rightX * latImpulse * lateralGripScale;
    this.slideY += rightY * latImpulse * lateralGripScale;
  }

  applyImpact(
    impulseX: number,
    impulseY: number,
    contactWorldX: number,
    contactWorldY: number,
  ): void {
    const fwdX = Math.sin(this.car_rotation);
    const fwdY = -Math.cos(this.car_rotation);
    const rightX = Math.cos(this.car_rotation);
    const rightY = Math.sin(this.car_rotation);

    // Wheels roll freely forward/backward, but resist sideways motion
    const longImpulse = impulseX * fwdX + impulseY * fwdY;
    const latImpulse = impulseX * rightX + impulseY * rightY;

    this.car_velocity = Math.max(
      -maxVelocity,
      Math.min(maxVelocity, this.car_velocity + longImpulse),
    );
    this.slideX += rightX * latImpulse * lateralGripScale;
    this.slideY += rightY * latImpulse * lateralGripScale;

    // Select planted opposite-end tire pivot from contact point
    const dx = contactWorldX - this.x;
    const dy = contactWorldY - this.y;
    const localSide = dx * rightX + dy * rightY;
    const localFwd = dx * fwdX + dy * fwdY;

    const pivotFwd =
      localFwd >= carCenterForwardOffset ? rearAxleFwd : frontAxleFwd;
    const sideBias = Math.max(-1, Math.min(1, -localSide / carCapsuleRadius));
    const pivotSide = sideBias * tireHalfTrack;

    this.pivotLocalSide = pivotSide;
    this.pivotLocalFwd = pivotFwd;

    const qx = this.x + rightX * pivotSide + fwdX * pivotFwd;
    const qy = this.y + rightY * pivotSide + fwdY * pivotFwd;
    const rx = contactWorldX - qx;
    const ry = contactWorldY - qy;
    const torque = rx * impulseY - ry * impulseX;

    this.angularVelocity = Math.max(
      -maxAngularVelocity,
      Math.min(
        maxAngularVelocity,
        this.angularVelocity + torque / rotationalInertia,
      ),
    );
  }

  private move(input: CarInput, dt: number) {
    if (this.damageCooldown > 0) {
      this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    }
    if (
      !this.isAwake() &&
      Math.abs(input.throttle) < 0.005 &&
      Math.abs(input.steer) < 0.005
    ) {
      return;
    }

    this.car_rotation +=
      input.steer * ((this.car_velocity * dt) / pixelsPerRotation);
    this.car_velocity += acceleration * input.throttle * dt;
    this.car_velocity *= Math.pow(0.25, dt); // friction
    this.car_velocity = Math.max(
      -maxVelocity,
      Math.min(maxVelocity, this.car_velocity),
    );

    const angle = this.car_rotation - Math.PI / 2;
    this.x += Math.cos(angle) * this.car_velocity * dt;
    this.y += Math.sin(angle) * this.car_velocity * dt;

    // Apply tire-gripped lateral skid
    if (Math.abs(this.slideX) > 0.01 || Math.abs(this.slideY) > 0.01) {
      this.x += this.slideX * dt;
      this.y += this.slideY * dt;
      const slideDamp = Math.pow(0.02, dt);
      this.slideX *= slideDamp;
      this.slideY *= slideDamp;
      if (Math.abs(this.slideX) < 0.25) this.slideX = 0;
      if (Math.abs(this.slideY) < 0.25) this.slideY = 0;
    }

    // Rotate around the planted opposite-end tire pivot when spinning from a collision
    if (Math.abs(this.angularVelocity) > 0.005) {
      const fwdX1 = Math.sin(this.car_rotation);
      const fwdY1 = -Math.cos(this.car_rotation);
      const rightX1 = Math.cos(this.car_rotation);
      const rightY1 = Math.sin(this.car_rotation);
      const qx =
        this.x + rightX1 * this.pivotLocalSide + fwdX1 * this.pivotLocalFwd;
      const qy =
        this.y + rightY1 * this.pivotLocalSide + fwdY1 * this.pivotLocalFwd;

      this.car_rotation += this.angularVelocity * dt;

      const fwdX2 = Math.sin(this.car_rotation);
      const fwdY2 = -Math.cos(this.car_rotation);
      const rightX2 = Math.cos(this.car_rotation);
      const rightY2 = Math.sin(this.car_rotation);
      this.x = qx - rightX2 * this.pivotLocalSide - fwdX2 * this.pivotLocalFwd;
      this.y = qy - rightY2 * this.pivotLocalSide - fwdY2 * this.pivotLocalFwd;

      this.angularVelocity *= Math.pow(0.008, dt);
      if (Math.abs(this.angularVelocity) < 0.01) {
        this.angularVelocity = 0;
      }
    }

    const nearest5 =
      Math.round(this.car_rotation / rotationIncrement) * rotationIncrement;
    if (Math.abs(input.steer) < 0.01 && Math.abs(this.angularVelocity) < 0.05) {
      const rotationDiff = nearest5 - this.car_rotation;
      this.car_rotation += rotationDiff * Math.min(1, dt * 5);
    }
    this.rotation = nearest5;
  }

  update(dt = 1 / 60) {
    if (!this.active) return;
    const input = this.driver
      ? this.driver.getDrivingInput(this, dt)
      : zeroCarInput;
    this.move(input, dt);
    if (this.driver) {
      this.driver.x = this.x;
      this.driver.y = this.y;
    }
  }
}
