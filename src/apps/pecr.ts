import { renderPlaceholderApp } from "./types";
import type { PhoneApp, PhoneScreenRect, PhoneState } from "./types";

export class PecrApp implements PhoneApp {
  readonly id = "pecr" as const;
  readonly title = "PECR";
  private readonly state: PhoneState;

  constructor(state: PhoneState) {
    this.state = state;
  }

  onOpen(): void {
    this.state.pecr.unreadCount = 0;
  }

  onClose(): void {
    // Nothing to clean up yet
  }

  update(_dt: number): void {
    // Future: feed scrolling / new posts
  }

  render(ctx: CanvasRenderingContext2D, screen: PhoneScreenRect): void {
    renderPlaceholderApp(ctx, screen, {
      title: this.title,
      headerBg: "#4a2c20",
      bodyBg: "#261c1a",
      accent: "#f3e8dd",
      subtitle: "No signal.\nCannot load feed.",
    });
  }
}
