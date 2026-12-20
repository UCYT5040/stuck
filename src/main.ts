import { init, load, GameLoop, initKeys, Scene } from "kontra";
import carImageURL from "./assets/car.png";
import { Road } from "./road";
import { Car, PlayerController } from "./car";
import { TrafficManager } from "./traffic";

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

async function main() {
  const [carImage] = (await load(carImageURL)) as HTMLImageElement[];

  const car = new Car(0, 0, new PlayerController(), carImage);

  const road = new Road(16, 16, scene.camera);

  scene.add(road, car);

  const traffic = new TrafficManager(scene, road, car, carImage);

  const loop = GameLoop({
    update(dt) {
      traffic.update(dt);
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
