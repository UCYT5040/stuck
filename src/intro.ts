import { Scene, Text, offKey, onKey } from "kontra";
import type { AudioManager } from "./audio";
import { syncSceneCamera } from "./scene";
import type { ManagedScene } from "./scene";

const introMessage = `Hey kid,

You worked hard this year. Go home early. It's almost Christmas.

I heard the traffic's pretty bad out there. At least you get a head start.

- Boss`;

const typingKeys = "`,^.*";
const typingSpeed = 0.1; // seconds per character
const continuePrompt = "\n\n[Press Space or Enter]";

export function createIntroScene(
  audio: AudioManager,
  onComplete: () => void,
): ManagedScene {
  let typed = "";
  let typingProgress = 0;
  let finished = false;
  let transitioning = false;
  let completed = false;

  const finishTyping = (textNode: { text: string }) => {
    typed = introMessage;
    typingProgress = introMessage.length;
    finished = true;
    textNode.text = introMessage + continuePrompt;
  };

  const introText = Text({
    text: "",
    font: "16px monospace",
    color: "white",
    x: 20,
    y: 20,
    update(dt) {
      if (!dt || finished) return;

      if (typed.length < introMessage.length) {
        typingProgress += dt / typingSpeed;
        while (
          typingProgress >= typed.length + 1 &&
          typed.length < introMessage.length
        ) {
          typed += introMessage[typed.length];
        }

        if (typed.length >= introMessage.length) {
          finishTyping(this);
        } else {
          const frac = typingProgress - Math.floor(typingProgress);
          const flickerChar = typingKeys[Math.floor(frac * typingKeys.length)];
          this.text = typed + flickerChar;
        }
      }
    },
  });

  const scene = Scene({
    id: "intro",
    objects: [introText],
    cullObjects: false,
  });

  return {
    scene,
    update(dt) {
      scene.update(dt);

      if (transitioning && !completed) {
        const progress = audio.getTransitionProgress();
        introText.opacity = Math.max(0, 1 - progress);
        if (audio.isTransitionComplete()) {
          completed = true;
          introText.opacity = 0;
          onComplete();
        }
      }
    },
    render() {
      const ctx = scene.context;
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      scene.render();
    },
    onResize(width, height) {
      syncSceneCamera(scene, width, height, true);
    },
    onEnter() {
      audio.playMusic("intro", { loop: true });
      onKey(["space", "enter"], () => {
        void audio.unlock();
        if (!finished) {
          finishTyping(introText);
        } else if (!transitioning) {
          transitioning = true;
          void audio.transitionOnLoopEnd("main", { loop: false });
        }
      });
    },
    onExit() {
      offKey(["space", "enter"]);
    },
  };
}
