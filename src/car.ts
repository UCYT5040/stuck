import { keyPressed, SpriteClass } from "kontra";

export interface CarInput {
  // Both of these are from -1 to 1
  throttle: number;
  steer: number;
}

export interface CarController {
  getInput(car: Car, dt: number): CarInput;
}

const pixelsPerRotation = 128;
const rotationIncrement = Math.PI / 36;
const acceleration = 400;
const maxVelocity = 2000;

export class Car extends SpriteClass {
  controller: CarController;
  car_velocity: number;
  car_rotation: number;

  constructor(
    x: number,
    y: number,
    controller: CarController,
    image: HTMLImageElement | HTMLCanvasElement,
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
    this.controller = controller;
    this.car_velocity = 0;
    this.car_rotation = 0;
  }

  private move(input: CarInput, dt: number) {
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

    const nearest5 =
      Math.round(this.car_rotation / rotationIncrement) * rotationIncrement;
    if (Math.abs(input.steer) < 0.01) {
      const rotationDiff = nearest5 - this.car_rotation;
      this.car_rotation += rotationDiff * Math.min(1, dt * 5);
    }
    this.rotation = nearest5;
  }

  update(dt = 1 / 60) {
    const input = this.controller.getInput(this, dt);
    this.move(input, dt);
  }
}

export class PlayerController implements CarController {
  getInput(_car: Car, _dt: number): CarInput {
    const input: CarInput = { throttle: 0, steer: 0 };
    if (keyPressed("arrowright") || keyPressed("d")) input.steer = 1;
    if (keyPressed("arrowleft") || keyPressed("a")) input.steer = -1;
    if (keyPressed("arrowdown") || keyPressed("s")) input.throttle = -1;
    if (keyPressed("arrowup") || keyPressed("w")) input.throttle = 1;
    return input;
  }
}
