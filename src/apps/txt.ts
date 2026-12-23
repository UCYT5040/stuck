import { renderPlaceholderApp } from "./types";
import type { PhoneApp, PhoneScreenRect, PhoneState } from "./types";

export class TxtApp implements PhoneApp {
  readonly id = "txt" as const;
  readonly title = "TXT";
  private readonly state: PhoneState;

  constructor(state: PhoneState) {
    this.state = state;
  }

  onOpen(): void {
    this.state.txt.unreadCount = 0;
  }

  onClose(): void {
    // Nothing to clean up yet
  }

  update(_dt: number): void {
    // Future: message delivery & scrolling
  }

  render(ctx: CanvasRenderingContext2D, screen: PhoneScreenRect): void {
    renderPlaceholderApp(ctx, screen, {
      title: this.title,
      headerBg: "#254057",
      bodyBg: "#182633",
      accent: "#eaf4ff",
      subtitle: "No messages yet.",
    });
  }
}
