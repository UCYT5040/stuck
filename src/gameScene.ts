import { Scene } from "kontra";
import { Car, PlayerController } from "./car";
import { Road } from "./road";
import { syncSceneCamera } from "./scene";
import type { ManagedScene } from "./scene";
import { TrafficManager } from "./traffic";

export function createGameScene(carImage: HTMLImageElement): ManagedScene {
  const scene = Scene({
    id: "game",
    objects: [],
    cullObjects: false,
  });

  const car = new Car(0, 0, new PlayerController(), carImage);
  scene.lookAt(car);

  const road = new Road(16, 16, scene.camera);
  scene.add(road, car);

  const traffic = new TrafficManager(scene, road, car, carImage);

  return {
    scene,
    update(dt) {
      traffic.update(dt);
      scene.update(dt);
      scene.lookAt(car);
    },
    render() {
      scene.context.imageSmoothingEnabled = false;
      scene.render();
    },
    onResize(width, height) {
      syncSceneCamera(scene, width, height, false);
    },
  };
}
