export type RGBA = readonly [r: number, g: number, b: number, a: number];
export type PixelColor = string | RGBA;

const colorCache = new Map<string, RGBA>();

export function parseColor(color: PixelColor): RGBA {
  if (typeof color !== "string") {
    return color;
  }

  const cached = colorCache.get(color);
  if (cached) {
    return cached;
  }

  if (!color.startsWith("#")) {
    throw new Error(`Invalid hex color: "${color}"`);
  }

  const hex = color.slice(1);
  let r: number;
  let g: number;
  let b: number;
  let a = 255;

  if (hex.length === 3 || hex.length === 4) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
    if (hex.length === 4) {
      a = parseInt(hex[3] + hex[3], 16);
    }
  } else if (hex.length === 6 || hex.length === 8) {
    r = parseInt(hex.slice(0, 2), 16);
    g = parseInt(hex.slice(2, 4), 16);
    b = parseInt(hex.slice(4, 6), 16);
    if (hex.length === 8) {
      a = parseInt(hex.slice(6, 8), 16);
    }
  } else {
    throw new Error(`Invalid hex color: "${color}"`);
  }

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) || Number.isNaN(a)) {
    throw new Error(`Invalid hex color: "${color}"`);
  }

  const rgba: RGBA = [r, g, b, a];
  colorCache.set(color, rgba);
  return rgba;
}

export function smoothstep(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export class PixelSurface {
  readonly width: number;
  readonly height: number;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;

  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create 2D context for PixelSurface");
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
    this.imageData = this.ctx.createImageData(this.width, this.height);
  }

  clear(): void {
    this.imageData.data.fill(0);
  }

  setPixel(x: number, y: number, color: PixelColor): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) {
      return;
    }
    const [r, g, b, a] = parseColor(color);
    const idx = (iy * this.width + ix) * 4;
    const data = this.imageData.data;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }

  fillRect(x: number, y: number, w: number, h: number, color: PixelColor): void {
    const rgba = parseColor(color);
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.floor(x + w));
    const y1 = Math.min(this.height, Math.floor(y + h));
    const data = this.imageData.data;

    for (let py = y0; py < y1; py++) {
      let idx = (py * this.width + x0) * 4;
      for (let px = x0; px < x1; px++) {
        data[idx] = rgba[0];
        data[idx + 1] = rgba[1];
        data[idx + 2] = rgba[2];
        data[idx + 3] = rgba[3];
        idx += 4;
      }
    }
  }

  fillSpan(
    y: number,
    xStart: number,
    xEnd: number,
    colorOrFn: PixelColor | ((x: number, y: number) => PixelColor),
  ): void {
    const iy = Math.floor(y);
    if (iy < 0 || iy >= this.height) {
      return;
    }

    const start = Math.max(0, Math.floor(Math.min(xStart, xEnd)));
    const end = Math.min(this.width - 1, Math.floor(Math.max(xStart, xEnd)));
    if (start > end) {
      return;
    }

    const data = this.imageData.data;
    let idx = (iy * this.width + start) * 4;

    if (typeof colorOrFn === "function") {
      for (let x = start; x <= end; x++) {
        const rgba = parseColor(colorOrFn(x, iy));
        data[idx] = rgba[0];
        data[idx + 1] = rgba[1];
        data[idx + 2] = rgba[2];
        data[idx + 3] = rgba[3];
        idx += 4;
      }
    } else {
      const rgba = parseColor(colorOrFn);
      for (let x = start; x <= end; x++) {
        data[idx] = rgba[0];
        data[idx + 1] = rgba[1];
        data[idx + 2] = rgba[2];
        data[idx + 3] = rgba[3];
        idx += 4;
      }
    }
  }

  drawLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: PixelColor,
  ): void {
    const rgba = parseColor(color);
    let ix0 = Math.floor(x0);
    let iy0 = Math.floor(y0);
    const ix1 = Math.floor(x1);
    const iy1 = Math.floor(y1);

    const dx = Math.abs(ix1 - ix0);
    const dy = -Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;

    while (true) {
      this.setPixel(ix0, iy0, rgba);
      if (ix0 === ix1 && iy0 === iy1) {
        break;
      }
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ix0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  drawDashedLine(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: PixelColor,
    dashLength: number,
    gapLength: number,
    phase = 0,
  ): void {
    const period = dashLength + gapLength;
    if (period <= 0 || dashLength <= 0) {
      return;
    }

    const rgba = parseColor(color);
    let ix0 = Math.floor(x0);
    let iy0 = Math.floor(y0);
    const ix1 = Math.floor(x1);
    const iy1 = Math.floor(y1);

    const dx = Math.abs(ix1 - ix0);
    const dy = -Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;
    let step = 0;

    while (true) {
      const cyclePos = (((step + phase) % period) + period) % period;
      if (cyclePos < dashLength) {
        this.setPixel(ix0, iy0, rgba);
      }
      if (ix0 === ix1 && iy0 === iy1) {
        break;
      }
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ix0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        iy0 += sy;
      }
      step++;
    }
  }

  drawHorizontalCurve(
    yStart: number,
    yEnd: number,
    xAtT: (t: number) => number,
    color: PixelColor,
  ): void {
    const rgba = parseColor(color);
    const start = Math.floor(Math.min(yStart, yEnd));
    const end = Math.floor(Math.max(yStart, yEnd));
    const span = end - start;

    let prevX: number | null = null;
    for (let y = start; y <= end; y++) {
      const t = span === 0 ? 0 : (y - start) / span;
      const x = Math.round(xAtT(t));
      if (prevX !== null && Math.abs(x - prevX) > 1) {
        const minX = Math.min(prevX, x);
        const maxX = Math.max(prevX, x);
        this.fillSpan(y, minX, maxX, rgba);
      } else {
        this.setPixel(x, y, rgba);
      }
      prevX = x;
    }
  }

  commit(): HTMLCanvasElement {
    this.ctx.putImageData(this.imageData, 0, 0);
    return this.canvas;
  }

  blit(
    targetCtx: CanvasRenderingContext2D,
    x: number,
    y: number,
    pixelScale = 1,
  ): void {
    targetCtx.imageSmoothingEnabled = false;
    targetCtx.drawImage(
      this.canvas,
      x,
      y,
      this.width * pixelScale,
      this.height * pixelScale,
    );
  }
}

export function recolorImage(
  image: HTMLImageElement | HTMLCanvasElement,
  replacements: ReadonlyArray<readonly [from: PixelColor, to: PixelColor]>,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create 2D context for recolorImage");
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  const pairs = replacements.map(
    ([from, to]) => [parseColor(from), parseColor(to)] as const,
  );

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    for (const [from, to] of pairs) {
      if (
        data[i] === from[0] &&
        data[i + 1] === from[1] &&
        data[i + 2] === from[2]
      ) {
        data[i] = to[0];
        data[i + 1] = to[1];
        data[i + 2] = to[2];
        break;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}
