import { Scene } from "kontra";
import type { AudioManager } from "./audio";
import { Car, PlayerController } from "./car";
import { CollisionSystem } from "./collision";
import { MusicDirector } from "./director";
import { Road } from "./road";
import { syncSceneCamera } from "./scene";
import type { ManagedScene } from "./scene";
import { TrafficManager } from "./traffic";

export function createGameScene(
  carImage: HTMLImageElement,
  audio: AudioManager,
): ManagedScene {
  let road: Road | null = null;
  const scene = Scene({
    id: "game",
    objects: [],
    cullObjects: true,
    cullFunction(camera, obj) {
      if (obj === road) return true;
      const cam = camera as {
        x: number;
        y: number;
        width: number;
        height: number;
        scaleX: number;
        scaleY: number;
      };
      const scaleX = cam.scaleX || 1;
      const scaleY = cam.scaleY || 1;
      const halfW = cam.width / 2 / scaleX + 90;
      const halfH = cam.height / 2 / scaleY + 90;
      const pos = obj as { x: number; y: number };
      return (
        Math.abs(pos.x - cam.x) <= halfW && Math.abs(pos.y - cam.y) <= halfH
      );
    },
  });

  const car = new Car(0, 0, new PlayerController(), carImage);
  scene.lookAt(car);

  road = new Road(16, 16, scene.camera);
  scene.add(road, car);

  const traffic = new TrafficManager(scene, road, car, carImage);
  const collisions = new CollisionSystem();
  const director = new MusicDirector(scene, road, car, traffic, audio);

  return {
    scene,
    update(dt) {
      traffic.update(dt);
      scene.update(dt);
      collisions.resolveCars(traffic.getAllCars(), car);
      director.update(dt);
    },
    render() {
      scene.context.imageSmoothingEnabled = false;
      scene.render();
    },
    onResize(width, height) {
      syncSceneCamera(scene, width, height, false);
    },
    onEnter() {
      if (!audio.isPlaying("main")) {
        audio.playMusic("main", { loop: false });
      }
    },
  };
}
