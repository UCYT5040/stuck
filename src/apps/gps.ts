import { getCarColor } from "../car";
import type {
  PhoneApp,
  PhoneContext,
  PhoneScreenRect,
  PhoneState,
} from "./types";

export class GpsApp implements PhoneApp {
  readonly id = "gps" as const;
  readonly title = "GPS";
  readonly state: PhoneState;
  readonly context: PhoneContext;
  zoom: number = 1.0;

  constructor(state: PhoneState, context: PhoneContext) {
    this.state = state;
    this.context = context;
  }

  private positionToMapCoordinates(
    x: number,
    y: number,
    screen: PhoneScreenRect,
  ): { x: number; y: number } {
    const screenCenterX = screen.x + screen.width / 2;
    const screenCenterY = screen.y + screen.height / 2;
    const offsetX = (x - this.context.player.x) * this.zoom;
    const offsetY = (y - this.context.player.y) * this.zoom;
    return {
      x: screenCenterX + offsetX,
      y: screenCenterY + offsetY,
    };
  }

  onOpen(): void {
    // Future: refresh route estimate against current gridlock state
  }

  onClose(): void {
    // Nothing to clean up yet
  }

  update(_dt: number): void {
    // Future: update ETA / traffic overlay
  }

  render(_ctx: CanvasRenderingContext2D, _screen: PhoneScreenRect): void {
    const x = _screen.x + _screen.width / 2;
    const y = _screen.y + _screen.height / 2;
    _ctx.fillStyle = "white";
    _ctx.beginPath();
    _ctx.ellipse(x, y, 6, 2, 0, 0, Math.PI * 2);
    _ctx.ellipse(x, y, 2, 6, 0, 0, Math.PI * 2);
    _ctx.fill();

    for (const car of this.context.traffic.getActiveCars()) {
      const carPos = this.positionToMapCoordinates(car.x, car.y, _screen);
      if (car.id === this.context.playerCar.id) {
        _ctx.fillStyle = "black";
        _ctx.beginPath();
        _ctx.arc(carPos.x, carPos.y, 10, 0, Math.PI * 2);
        _ctx.fill();
      }
      _ctx.fillStyle = getCarColor(car.paletteIndex);
      _ctx.beginPath();
      _ctx.arc(carPos.x, carPos.y, 8, 0, Math.PI * 2);
      _ctx.fill();
    }

    if (
      !this.context.player.vehicle ||
      this.context.player.vehicle.id !== this.context.playerCar.id
    ) {
      const playerCarPos = this.positionToMapCoordinates(
        this.context.playerCar.x,
        this.context.playerCar.y,
        _screen,
      );

      if (
        playerCarPos.x < _screen.x ||
        playerCarPos.x > _screen.x + _screen.width ||
        playerCarPos.y < _screen.y ||
        playerCarPos.y > _screen.y + _screen.height
      ) {
        // Place a dot along the edge
        const dx = playerCarPos.x - x;
        const dy = playerCarPos.y - y;
        const hw = _screen.width / 2;
        const hh = _screen.height / 2;
        const scaleX = hw / Math.abs(dx);
        const scaleY = hh / Math.abs(dy);
        const scale = Math.min(scaleX, scaleY);
        const edgeX = x + dx * scale;
        const edgeY = y + dy * scale;

        _ctx.fillStyle = "black";
        _ctx.beginPath();
        _ctx.arc(edgeX, edgeY, 8, 0, Math.PI * 2);
        _ctx.fill();
        _ctx.fillStyle = getCarColor(this.context.playerCar.paletteIndex);
        _ctx.beginPath();
        _ctx.arc(edgeX, edgeY, 6, 0, Math.PI * 2);
        _ctx.fill();
      }
    }
  }
}
