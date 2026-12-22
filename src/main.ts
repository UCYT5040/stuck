import { GameLoop, init, initKeys, load } from "kontra";
import carImageURL from "./assets/car.png";
import mainMusicURL from "./assets/music/shchedryk.wav";
import introMusicURL from "./assets/music/shchedryk_intro_loop.wav";
import { audio } from "./audio";
import { createGameScene } from "./gameScene";
import { createIntroScene } from "./intro";
import {
  clearAllSaves,
  clearWorldSave,
  loadGlobalSave,
  loadWorldSave,
  updateGlobalSave,
} from "./save";
import type { ManagedScene } from "./scene";

(window as unknown as { stuckSave?: unknown }).stuckSave = {
  loadGlobalSave,
  loadWorldSave,
  clearWorldSave,
  clearAllSaves,
};

const { canvas } = init("game");
initKeys();

let activeScene: ManagedScene | null = null;

function setScene(next: ManagedScene): void {
  activeScene?.onExit?.();
  activeScene?.scene.hide();
  activeScene = next;
  next.scene.show();
  next.onResize(canvas.width, canvas.height);
  next.onEnter?.();
}

function resize(): void {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  activeScene?.onResize(canvas.width, canvas.height);
}
window.addEventListener("resize", resize);
resize();

async function main() {
  const globalSave = loadGlobalSave();

  if (globalSave.introCompleted) {
    const [carImage] = (await Promise.all([
      load(carImageURL).then((assets) => assets[0] as HTMLImageElement),
      audio.loadTrack("main", mainMusicURL),
    ])) as [HTMLImageElement, AudioBuffer];

    const savedWorld = loadWorldSave();
    setScene(createGameScene(carImage, audio, savedWorld));
  } else {
    const [carImage] = (await Promise.all([
      load(carImageURL).then((assets) => assets[0] as HTMLImageElement),
      audio.loadTrack("intro", introMusicURL),
    ])) as [HTMLImageElement, AudioBuffer];

    void audio.loadTrack("main", mainMusicURL);

    setScene(
      createIntroScene(audio, () => {
        updateGlobalSave({ introCompleted: true });
        setScene(createGameScene(carImage, audio, null));
      }),
    );
  }

  const loop = GameLoop({
    update(dt) {
      activeScene?.update(dt);
    },
    render() {
      this.context!.imageSmoothingEnabled = false;
      activeScene?.render();
    },
  });

  loop.start();
}

main();
