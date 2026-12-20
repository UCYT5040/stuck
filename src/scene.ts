import type { Scene } from "kontra";

export interface ManagedScene {
  readonly scene: Scene;
  update(dt: number): void;
  render(): void;
  onResize(width: number, height: number): void;
  onEnter?(): void;
  onExit?(): void;
}

export function syncSceneCamera(
  scene: Scene,
  width: number,
  height: number,
  recenter = false,
): void {
  scene.camera.width = width;
  scene.camera.height = height;
  scene.camera.centerX = width / 2;
  scene.camera.centerY = height / 2;
  if (recenter) {
    scene.camera.x = width / 2;
    scene.camera.y = height / 2;
  }
}
