import { GameLoop, init, initKeys, initPointer } from "kontra";
import { Assets } from "./assets";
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
initPointer();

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
  const isIntro = !globalSave.introCompleted;
  const assets = new Assets();

  await assets.loadASAP(isIntro);
  const lazyLoad = assets.loadLazy(isIntro);
  void lazyLoad.catch((err) => {
    console.error("Failed to lazy-load game assets:", err);
  });

  if (isIntro) {
    setScene(
      createIntroScene(audio, () => {
        void lazyLoad
          .catch(() => assets.loadASAP(false))
          .then(() => {
            updateGlobalSave({ introCompleted: true });
            setScene(createGameScene(assets, audio, null));
          })
          .catch((err) => {
            console.error("Failed to load game assets:", err);
          });
      }),
    );
  } else {
    const savedWorld = loadWorldSave();
    setScene(createGameScene(assets, audio, savedWorld));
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
