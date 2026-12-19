import type { Scene } from "kontra";
import { Car, type CarController, type CarInput } from "./car";
import { recolorImage } from "./pixel";
import { Random } from "./random";

const carPalettes: ReadonlyArray<readonly [string, string]> = [
  ["#b7442f", "#862615"], // red
  ["#3b7dd8", "#244e8a"], // blue
  ["#4aa35a", "#2c6b37"], // green
  ["#e0b83a", "#9c7a1a"], // yellow
  ["#cfd4dc", "#8c94a0"], // silver/white
  ["#d97832", "#914817"], // orange
  ["#8a56c2", "#553180"], // purple
];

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
  const carSprites = carPalettes.map(([light, dark]) =>
    recolorImage(carImage, [
      ["#b7442f", light],
      ["#862615", dark],
    ]),
  );

  for (let i = 0; i < 10; i++) {
    const car = new Car(
      Math.random() * 1000 - 500,
      Math.random() * 1000 - 500,
      new NpcController(random.int(50, 200)),
      random.pick(carSprites),
    );
    scene.add(car);
  }
}
