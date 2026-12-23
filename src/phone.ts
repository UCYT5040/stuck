import {
  GameObject,
  Sprite,
  SpriteClass,
  SpriteSheet,
  track,
  untrack,
} from "kontra";
import type {
  GameObject as KontraGameObject,
  Sprite as KontraSprite,
} from "kontra";
import { createDefaultPhoneState, createPhoneApps } from "./apps";
import type {
  AppId,
  PhoneApp,
  PhoneContext,
  PhoneScreenRect,
  PhoneState,
} from "./apps";
import type { Assets } from "./assets";

// Exact art-pixel coordinates inside phone.png (32x64)
const phoneArtWidth = 32;
const phoneArtHeight = 64;
const screenArtX = 3;
const screenArtY = 6;
const screenArtWidth = 26;
const screenArtHeight = 52;
const statusBarArtHeight = 3;

// App icons are 32x32 in apps.png; 0.25x inside 8x phone = 64x64 (exact 2x)
const iconArtSize = 32;
const iconChildScale = 0.25;
const iconRowArtY = 10;
const iconRowArtX = [3.5, 12, 20.5] as const;

const defaultMaxScale = 8;
const minScale = 4;
const rightMarginPx = 24;
const bottomMarginPx = 12;
const slideSpeed = 12;

interface IconEntry {
  appId: AppId;
  sprite: KontraSprite;
  hovered: boolean;
}

interface NavButtonEntry {
  sprite: KontraSprite;
  hovered: boolean;
}

export class Phone extends SpriteClass {
  open: boolean;
  activeAppId: AppId | null;
  readonly state: PhoneState;

  private readonly assets: Assets;
  private readonly apps: Map<AppId, PhoneApp>;
  private readonly appOrder: PhoneApp[];
  private ready: boolean;
  private slideProgress: number;
  private viewportWidth: number;
  private viewportHeight: number;
  private phoneScale: number;
  private homeGroup: KontraGameObject | null;
  private appIcons: IconEntry[];
  private navButtons: NavButtonEntry[];
  private trackedObjects: KontraSprite[];
  private readonly phoneContext: PhoneContext;

  constructor(
    assets: Assets,
    viewportWidth: number,
    viewportHeight: number,
    phoneContext: PhoneContext,
  ) {
    super({
      x: 0,
      y: viewportHeight,
      width: phoneArtWidth,
      height: phoneArtHeight,
      anchor: { x: 0, y: 0 },
    });

    this.open = false;
    this.activeAppId = null;
    this.state = createDefaultPhoneState();
    this.assets = assets;
    this.phoneContext = phoneContext;
    this.appOrder = createPhoneApps(this.state, this.phoneContext);
    this.apps = new Map();
    for (const app of this.appOrder) {
      this.apps.set(app.id, app);
    }
    this.ready = false;
    this.slideProgress = 0;
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
    this.phoneScale = defaultMaxScale;
    this.homeGroup = null;
    this.appIcons = [];
    this.navButtons = [];
    this.trackedObjects = [];

    this.onResize(viewportWidth, viewportHeight);
    this.tryInitAssets();
  }

  private tryInitAssets(): boolean {
    if (this.ready) {
      return true;
    }

    const phoneImage = this.assets.images.phone;
    const appsImage = this.assets.images.apps;
    if (!phoneImage || !appsImage) {
      return false;
    }

    this.image = phoneImage;

    const sheet = SpriteSheet({
      image: appsImage,
      frameWidth: iconArtSize,
      frameHeight: iconArtSize,
      animations: {
        gps_idle: { frames: 0, frameRate: 1 },
        gps_hover: { frames: [1, 2], frameRate: 5 },
        pecr_idle: { frames: 3, frameRate: 1 },
        pecr_hover: { frames: [4, 5], frameRate: 6 },
        txt_idle: { frames: 6, frameRate: 1 },
        txt_hover: { frames: [7, 8], frameRate: 5 },
      },
    });

    this.appIcons = this.appOrder.map((app, index) => {
      const idleAnim = `${app.id}_idle`;
      const hoverAnim = `${app.id}_hover`;
      const entry: IconEntry = {
        appId: app.id,
        sprite: null as unknown as KontraSprite,
        hovered: false,
      };
      const sprite = Sprite({
        x: iconRowArtX[index] ?? 3.5 + index * 8.5,
        y: iconRowArtY,
        width: iconArtSize,
        height: iconArtSize,
        scaleX: iconChildScale,
        scaleY: iconChildScale,
        anchor: { x: 0, y: 0 },
        animations: sheet.animations,
        onOver: () => {
          if (this.activeAppId !== null || !this.open) return;
          entry.hovered = true;
          if (sprite.currentAnimation !== sprite.animations[hoverAnim]) {
            sprite.playAnimation(hoverAnim);
          }
          this.updateCursor();
        },
        onOut: () => {
          entry.hovered = false;
          if (sprite.currentAnimation !== sprite.animations[idleAnim]) {
            sprite.playAnimation(idleAnim);
          }
          this.updateCursor();
        },
        onDown: () => {
          if (this.activeAppId !== null || !this.open) return;
          this.openApp(app.id);
        },
      });
      sprite.playAnimation(idleAnim);
      entry.sprite = sprite;
      track(sprite);
      this.trackedObjects.push(sprite);
      return entry;
    });

    this.homeGroup = GameObject({
      x: 0,
      y: 0,
      children: this.appIcons.map((entry) => entry.sprite),
    });
    if (this.activeAppId === null) {
      this.addChild(this.homeGroup);
    }

    const createNavButton = (
      x: number,
      width: number,
      onClick: () => void,
      interactive: boolean,
    ): NavButtonEntry => {
      const entry: NavButtonEntry = {
        sprite: null as unknown as KontraSprite,
        hovered: false,
      };
      const sprite = Sprite({
        x,
        y: 58,
        width,
        height: 5,
        anchor: { x: 0, y: 0 },
        onOver: () => {
          if (!interactive || !this.open) return;
          entry.hovered = true;
          this.updateCursor();
        },
        onOut: () => {
          entry.hovered = false;
          this.updateCursor();
        },
        onDown: () => {
          if (!interactive || !this.open) return;
          onClick();
        },
      });
      entry.sprite = sprite;
      this.addChild(sprite);
      track(sprite);
      this.trackedObjects.push(sprite);
      return entry;
    };

    this.navButtons = [
      // '<' Back button: return to home screen from an app
      createNavButton(
        6,
        7,
        () => {
          if (this.activeAppId !== null) {
            this.goHome();
          }
        },
        true,
      ),
      // Center pill Home button: go home if in an app, else close phone
      createNavButton(
        13,
        6,
        () => {
          if (this.activeAppId !== null) {
            this.goHome();
          } else {
            this.close();
          }
        },
        true,
      ),
      // '>' Right button: reserved for future use
      createNavButton(19, 7, () => {}, false),
    ];

    this.ready = true;
    return true;
  }

  private resetHoverStates(): void {
    for (const entry of this.appIcons) {
      entry.hovered = false;
      const idleAnim = `${entry.appId}_idle`;
      if (
        entry.sprite.animations?.[idleAnim] &&
        entry.sprite.currentAnimation !== entry.sprite.animations[idleAnim]
      ) {
        entry.sprite.playAnimation(idleAnim);
      }
    }
    for (const entry of this.navButtons) {
      entry.hovered = false;
    }
    this.updateCursor();
  }

  private updateCursor(): void {
    const canvas = this.context?.canvas;
    if (!canvas) return;
    if (!this.open) {
      canvas.style.cursor = "";
      return;
    }
    const overIcon =
      this.activeAppId === null && this.appIcons.some((e) => e.hovered);
    const overNav = this.navButtons.some((e) => e.hovered);
    canvas.style.cursor = overIcon || overNav ? "pointer" : "";
  }

  isReady(): boolean {
    return this.tryInitAssets();
  }

  isVisible(): boolean {
    return this.ready && (this.open || this.slideProgress > 0.001);
  }

  toggle(): void {
    if (!this.tryInitAssets()) {
      return;
    }
    if (this.open) {
      this.close();
    } else {
      this.openPhone();
    }
  }

  openPhone(): void {
    if (!this.tryInitAssets()) {
      return;
    }
    this.open = true;
    this.updateCursor();
  }

  close(): void {
    this.open = false;
    this.resetHoverStates();
  }

  openApp(id: AppId): void {
    const nextApp = this.apps.get(id);
    if (!nextApp) return;

    if (this.activeAppId !== null) {
      if (this.activeAppId === id) return;
      this.apps.get(this.activeAppId)?.onClose?.();
    }

    if (this.homeGroup && this.children.includes(this.homeGroup)) {
      this.removeChild(this.homeGroup);
    }

    this.activeAppId = id;
    this.resetHoverStates();
    nextApp.onOpen?.();
  }

  goHome(): void {
    if (this.activeAppId === null) return;
    this.apps.get(this.activeAppId)?.onClose?.();
    this.activeAppId = null;

    if (this.homeGroup && !this.children.includes(this.homeGroup)) {
      this.addChild(this.homeGroup);
    }

    this.resetHoverStates();
  }

  onResize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.phoneScale = Math.max(
      minScale,
      Math.min(defaultMaxScale, Math.floor((height - 32) / phoneArtHeight)),
    );
    this.scaleX = this.phoneScale;
    this.scaleY = this.phoneScale;
    this.syncPosition();
  }

  private syncPosition(): void {
    const scaledW = phoneArtWidth * this.phoneScale;
    const scaledH = phoneArtHeight * this.phoneScale;
    this.x = Math.round(this.viewportWidth - scaledW - rightMarginPx);
    const closedY = this.viewportHeight + 16;
    const openY = this.viewportHeight - scaledH - bottomMarginPx;
    this.y = Math.round(closedY + (openY - closedY) * this.slideProgress);
  }

  update(dt = 1 / 60): void {
    this.tryInitAssets();
    if (!this.ready) {
      return;
    }

    const target = this.open ? 1 : 0;
    const rate = 1 - Math.exp(-slideSpeed * dt);
    this.slideProgress += (target - this.slideProgress) * rate;
    if (Math.abs(target - this.slideProgress) < 0.002) {
      this.slideProgress = target;
    }
    this.syncPosition();

    if (!this.isVisible()) {
      return;
    }

    if (this.activeAppId === null) {
      for (const entry of this.appIcons) {
        entry.sprite.advance(dt);
      }
    } else {
      this.apps.get(this.activeAppId)?.update(dt);
    }
  }

  render(): void {
    if (!this.isVisible()) {
      return;
    }

    const ctx = this.context;
    if (!ctx) {
      return;
    }

    ctx.imageSmoothingEnabled = false;
    super.render();

    const screen: PhoneScreenRect = {
      x: this.x + screenArtX * this.phoneScale,
      y: this.y + screenArtY * this.phoneScale,
      width: screenArtWidth * this.phoneScale,
      height: screenArtHeight * this.phoneScale,
    };
    const statusH = Math.round(statusBarArtHeight * this.phoneScale);

    ctx.save();
    ctx.beginPath();
    ctx.rect(screen.x, screen.y, screen.width, screen.height);
    ctx.clip();

    // Minimal top status bar
    ctx.fillStyle = "rgba(13, 7, 31, 0.72)";
    ctx.fillRect(screen.x, screen.y, screen.width, statusH);
    const fontSize = Math.max(9, Math.round(statusH * 0.56));
    ctx.font = `${fontSize}px monospace`;
    ctx.fillStyle = "#c9bed1";
    ctx.textBaseline = "middle";
    const statusCenterY = screen.y + statusH / 2 + 0.5;
    ctx.textAlign = "left";
    ctx.fillText("5:14 PM", screen.x + 6, statusCenterY);
    ctx.textAlign = "right";
    ctx.fillText("LOW SVC", screen.x + screen.width - 6, statusCenterY);

    if (this.activeAppId !== null) {
      const contentRect: PhoneScreenRect = {
        x: screen.x,
        y: screen.y + statusH,
        width: screen.width,
        height: screen.height - statusH,
      };
      ctx.beginPath();
      ctx.rect(
        contentRect.x,
        contentRect.y,
        contentRect.width,
        contentRect.height,
      );
      ctx.clip();
      this.apps.get(this.activeAppId)?.render(ctx, contentRect);
    }

    ctx.restore();
  }

  destroy(): void {
    if (this.trackedObjects.length > 0) {
      untrack(this.trackedObjects);
      this.trackedObjects.length = 0;
    }
    const canvas = this.context?.canvas;
    if (canvas) {
      canvas.style.cursor = "";
    }
  }
}
