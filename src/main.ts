import {
  init,
  load,
  Sprite,
  GameLoop,
  initKeys,
  keyPressed,
  Scene,
} from "kontra";
import carImageURL from "./assets/car.png";
import { Road } from "./road";

const { canvas } = init("game");
initKeys();

const scene = Scene({
  id: "game",
  objects: [],
  cullObjects: false,
});

function syncCamera() {
  scene.camera.width = canvas.width;
  scene.camera.height = canvas.height;
  scene.camera.centerX = canvas.width / 2;
  scene.camera.centerY = canvas.height / 2;
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  syncCamera();
}
window.addEventListener("resize", resize);
resize();

const pixelsPerRotation = 128;
const rotationIncrement = Math.PI / 12;

function move(sprite: Sprite, amount: number, angleOffset = 0) {
  sprite.car_rotation += angleOffset * (amount / pixelsPerRotation);
  const angle = sprite.car_rotation - Math.PI / 2;
  sprite.x += Math.cos(angle) * amount;
  sprite.y += Math.sin(angle) * amount;
}

const maxVelocity = 2000;

async function main() {
  const [carImage] = (await load(carImageURL)) as HTMLImageElement[];

  const car = Sprite({
    x: 100,
    y: 100,
    car_velocity: 0, // Do not use `velocity` because kontra types that as a Vector2
    car_rotation: 0,
    rotation: 0,
    width: 32,
    height: 32,
    scaleX: 2,
    scaleY: 2,
    image: carImage,
    anchor: { x: 0.5, y: 0.5 },
    update(this: Sprite, dt = 1 / 60) {
      const speed = 280;
      let angleOffset = 0;
      if (keyPressed("arrowright") || keyPressed("d")) angleOffset = 1;
      if (keyPressed("arrowleft") || keyPressed("a")) angleOffset = -1;
      if (keyPressed("arrowdown") || keyPressed("s"))
        this.car_velocity -= speed * dt;
      if (keyPressed("arrowup") || keyPressed("w"))
        this.car_velocity += speed * dt;
      this.car_velocity *= Math.pow(0.25, dt); // friction
      this.car_velocity = Math.max(
        -maxVelocity,
        Math.min(maxVelocity, this.car_velocity),
      );
      move(this, this.car_velocity * dt, angleOffset);

      // Decouple visual rotation (snapped to 15deg) from functional rotation
      const nearest15 =
        Math.round(this.car_rotation / rotationIncrement) * rotationIncrement;
      if (angleOffset === 0) {
        const rotationDiff = nearest15 - this.car_rotation;
        this.car_rotation += rotationDiff * Math.min(1, dt * 5);
      }
      this.rotation = nearest15;
    },
  });

  const road = new Road(2, 2, scene.camera);

  scene.add(road, car);

  const loop = GameLoop({
    update(dt) {
      scene.update(dt);
      scene.lookAt(car);
    },
    render() {
      this.context!.imageSmoothingEnabled = false;
      scene.render();
    },
  });

  loop.start();
}

main();
