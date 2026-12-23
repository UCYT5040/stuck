import { Scene } from "kontra";
import type { AudioManager } from "./audio";
import { syncSceneCamera } from "./scene";
import type { ManagedScene } from "./scene";

export interface LoadingScene extends ManagedScene {
  setReady(): void;
  setError(message: string): void;
}

export function createLoadingScene(
  audio: AudioManager,
  onStart: () => void,
): LoadingScene {
  const scene = Scene({
    id: "loading",
    objects: [],
    cullObjects: false,
  });

  let status: "loading" | "ready" | "error" = "loading";
  let errorMessage = "";
  let started = false;
  let dotTimer = 0;

  const triggerStart = () => {
    if (status !== "ready" || started) return;
    started = true;
    void audio.unlock().then(() => {
      onStart();
    });
  };

  const onPointerDown = () => {
    triggerStart();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      triggerStart();
    }
  };

  return {
    scene,
    setReady() {
      status = "ready";
      if (scene.context?.canvas) {
        scene.context.canvas.style.cursor = "pointer";
      }
    },
    setError(message: string) {
      status = "error";
      errorMessage = message;
      if (scene.context?.canvas) {
        scene.context.canvas.style.cursor = "";
      }
    },
    update(dt) {
      if (status === "loading") {
        dotTimer += dt;
      }
    },
    render() {
      const ctx = scene.context;
      const w = ctx.canvas.width;
      const h = ctx.canvas.height;

      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = status === "error" ? "#ff6b6b" : "#ffffff";
      ctx.font = "18px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      const label =
        status === "loading"
          ? "Loading" + ".".repeat((Math.floor(dotTimer * 2.5) % 3) + 1)
          : status === "ready"
            ? "Click anywhere to start"
            : errorMessage || "Failed to load assets.";

      ctx.fillText(label, w / 2, h / 2);
    },
    onResize(width, height) {
      syncSceneCamera(scene, width, height, true);
    },
    onEnter() {
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      if (status === "ready" && scene.context?.canvas) {
        scene.context.canvas.style.cursor = "pointer";
      }
    },
    onExit() {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      if (scene.context?.canvas) {
        scene.context.canvas.style.cursor = "";
      }
    },
  };
}
