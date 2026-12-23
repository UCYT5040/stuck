import { Scene } from "kontra";
import type { Assets } from "./assets";
import type { AudioManager } from "./audio";
import { Car } from "./car";
import { CollisionSystem } from "./collision";
import { MusicDirector } from "./director";
import { createPersonSpriteSheet, Person, PlayerController } from "./person";
import { Phone } from "./phone";
import { Road } from "./road";
import { saveWorldSave, worldSerializer } from "./save";
import type { WorldSaveData } from "./save";
import { syncSceneCamera } from "./scene";
import type { ManagedScene } from "./scene";
import { TrafficManager } from "./traffic";

const autoSaveIntervalSec = 2;
const enterDoorRadius = 56;
const enterCarCenterRadius = 72;

export function createGameScene(
  assets: Assets,
  audio: AudioManager,
  savedWorld?: WorldSaveData | null,
): ManagedScene {
  const carImage = assets.images.car;
  const personImage = assets.images.person;
  if (!carImage || !personImage) {
    throw new Error("Game images must be loaded before creating game scene");
  }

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

  const personSheet = createPersonSpriteSheet(personImage);
  const playerCar = new Car(0, 0, carImage);
  const player = new Person({
    x: 0,
    y: 0,
    controller: new PlayerController(),
    animations: personSheet.animations,
  });
  if (savedWorld) {
    playerCar.applySerialized(savedWorld.playerCar);
    player.applySerialized(savedWorld.player);
    if (savedWorld.playerInCar) {
      player.enterCar(playerCar);
    }
  } else {
    player.enterCar(playerCar);
  }
  scene.lookAt(player);

  road = new Road(16, 16, scene.camera);
  if (savedWorld) {
    road.loadState(savedWorld.road);
  }
  scene.add(road, playerCar);

  const traffic = new TrafficManager(
    scene,
    road,
    playerCar,
    carImage,
    personImage,
    savedWorld ? { initialState: savedWorld.traffic } : undefined,
  );
  if (player.vehicle === null) {
    scene.add(player);
  }
  const collisions = new CollisionSystem();
  const director = new MusicDirector(scene, road, player, traffic, audio);
  if (savedWorld) {
    director.loadState(savedWorld.director);
  }

  const persistWorld = () => {
    saveWorldSave(
      worldSerializer.serialize({ player, playerCar, road, traffic, director }),
    );
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      persistWorld();
    }
  };

  const handleVehicleIntent = (person: Person) => {
    if (person.vehicle !== null && person.vehicleIntent === "exit") {
      person.exitCar();
      scene.add(person);
    } else if (person.vehicle === null && person.vehicleIntent === "enter") {
      let bestCar: Car | null = null;
      let bestDist = Infinity;
      for (const candidate of traffic.getActiveCars()) {
        if (candidate.driver !== null) continue;
        const door = candidate.getDriverExitPosition();
        const doorDist = Math.hypot(door.x - person.x, door.y - person.y);
        const centerDist = Math.hypot(
          candidate.x - person.x,
          candidate.y - person.y,
        );
        if (
          (doorDist <= enterDoorRadius || centerDist <= enterCarCenterRadius) &&
          doorDist < bestDist
        ) {
          bestDist = doorDist;
          bestCar = candidate;
        }
      }
      if (bestCar && person.enterCar(bestCar)) {
        scene.remove(person);
      }
    }
  };

  const activePersons: Person[] = [player];
  const phone = new Phone(
    assets,
    scene.context?.canvas.width ?? window.innerWidth,
    scene.context?.canvas.height ?? window.innerHeight,
    {
      player: player,
      playerCar: playerCar,
      road: road,
      traffic: traffic,
    },
  );
  let saveTimer = 0;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Tab") {
      e.preventDefault();
      if (!e.repeat) {
        phone.toggle();
      }
    } else if (e.key === "Escape" && phone.open) {
      e.preventDefault();
      phone.close();
    }
  };

  return {
    scene,
    update(dt) {
      traffic.update(dt);
      scene.update(dt);
      handleVehicleIntent(player);
      collisions.resolveCars(traffic.getActiveCars(), playerCar);
      collisions.resolvePersonsAgainstCars(activePersons);
      director.update(dt);
      phone.update(dt);

      saveTimer += dt;
      if (saveTimer >= autoSaveIntervalSec) {
        saveTimer = 0;
        persistWorld();
      }
    },
    render() {
      scene.context.imageSmoothingEnabled = false;
      scene.render();
      phone.render();
    },
    onResize(width, height) {
      syncSceneCamera(scene, width, height, false);
      phone.onResize(width, height);
    },
    onEnter() {
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("pagehide", persistWorld);
      document.addEventListener("visibilitychange", onVisibilityChange);
      if (!audio.isPlaying("main")) {
        audio.playMusic("main", {
          loop: false,
          offsetSec: savedWorld?.director.musicTime ?? 0,
        });
      }
    },
    onExit() {
      persistWorld();
      phone.destroy();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pagehide", persistWorld);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
