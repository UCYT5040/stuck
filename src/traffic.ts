import type { Scene } from "kontra";
import { Car, type CarController, type CarInput } from "./car";
import { Random } from "./random";

export class NpcController implements CarController {
  cruiseSpeed: number; // Right now this actually represents throttle
  throttle: number;

  constructor(cruiseSpeed: number = 100) {
    this.cruiseSpeed = cruiseSpeed;
    this.throttle = 0.5;
  }

  getInput(car: Car, dt: number): CarInput {
    if (car.car_velocity < this.cruiseSpeed) {
      this.throttle = 0.75 * this.throttle + 0.25;
    } else if (car.car_velocity > this.cruiseSpeed) {
      this.throttle = 0.75 * this.throttle;
    }
    const input: CarInput = { throttle: this.throttle, steer: 0 };
    return input;
  }
}

export function setupTraffic(scene: Scene, carImage: HTMLImageElement) {
  const random = new Random("traffic");

  for (let i = 0; i < 10; i++) {
    const car = new Car(
      Math.random() * 1000 - 500,
      Math.random() * 1000 - 500,
      new NpcController(random.int(50, 200)),
      carImage,
    );
    scene.add(car);
  }
}
