import type { Car } from "../car";
import type { Person } from "../person";
import type { Road } from "../road";
import type { TrafficManager } from "../traffic";

export type AppId = "gps" | "pecr" | "txt";

export interface PhoneScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GpsState {
  destination: string | null;
}

export interface PecrState {
  unreadCount: number;
}

export interface TxtState {
  unreadCount: number;
}

export interface PhoneState {
  gps: GpsState;
  pecr: PecrState;
  txt: TxtState;
}

export function createDefaultPhoneState(): PhoneState {
  return {
    gps: { destination: null },
    pecr: { unreadCount: 0 },
    txt: { unreadCount: 0 },
  };
}

export interface PhoneContext {
  readonly player: Person;
  readonly playerCar: Car;
  readonly road: Road;
  readonly traffic: TrafficManager;
}

export interface PhoneApp {
  readonly id: AppId;
  readonly title: string;
  onOpen?(): void;
  onClose?(): void;
  update(dt: number): void;
  render(ctx: CanvasRenderingContext2D, screen: PhoneScreenRect): void;
}

export function renderPlaceholderApp(
  ctx: CanvasRenderingContext2D,
  screen: PhoneScreenRect,
  options: {
    title: string;
    headerBg: string;
    bodyBg: string;
    subtitle: string;
    accent?: string;
  },
): void {
  const headerH = Math.max(24, Math.round(screen.height * 0.12));

  ctx.fillStyle = options.bodyBg;
  ctx.fillRect(screen.x, screen.y, screen.width, screen.height);

  ctx.fillStyle = options.headerBg;
  ctx.fillRect(screen.x, screen.y, screen.width, headerH);

  ctx.fillStyle = options.accent ?? "#ffffff";
  const titleFontSize = Math.max(12, Math.round(headerH * 0.48));
  ctx.font = `bold ${titleFontSize}px monospace`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(options.title, screen.x + 12, screen.y + headerH / 2 + 1);

  const bodyFontSize = Math.max(10, Math.round(screen.width * 0.068));
  ctx.font = `${bodyFontSize}px monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";

  const lines = options.subtitle.split("\n");
  const lineH = Math.round(bodyFontSize * 1.45);
  const centerY = screen.y + headerH + (screen.height - headerH) * 0.45;
  const startY = centerY - ((lines.length - 1) * lineH) / 2;

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], screen.x + screen.width / 2, startY + i * lineH);
  }
}
