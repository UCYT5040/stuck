import { GameLoop, init, initKeys, load } from "kontra";
import carImageURL from "./assets/car.png";
import mainMusicURL from "./assets/music/shchedryk.wav";
import introMusicURL from "./assets/music/shchedryk_intro_loop.wav";
import { audio } from "./audio";
import { createGameScene } from "./gameScene";
import { createIntroScene } from "./intro";
import type { ManagedScene } from "./scene";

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
  const [carImage] = (await Promise.all([
    load(carImageURL).then((assets) => assets[0] as HTMLImageElement),
    audio.loadTrack("intro", introMusicURL),
  ])) as [HTMLImageElement, AudioBuffer];

  void audio.loadTrack("main", mainMusicURL);

  setScene(
    createIntroScene(audio, () => {
      setScene(createGameScene(carImage, audio));
    }),
  );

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
