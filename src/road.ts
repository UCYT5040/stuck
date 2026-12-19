import { GameObject, GameObjectClass } from "kontra";

const laneWidth = 64;
const chunkSize = 512;

function drawMerge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fromLeft: boolean,
) {
  // Up to 75% is regular road, with the remaining 25% physically merging
  ctx.fillStyle = "#444";
  ctx.beginPath();
  if (fromLeft) {
    ctx.moveTo(x, y + chunkSize + 1);
    ctx.lineTo(x + laneWidth + 1, y + chunkSize + 1);
    ctx.lineTo(x + laneWidth + 1, y);
    ctx.lineTo(x, y + chunkSize * 0.25);
  } else {
    ctx.moveTo(x - 1, y + chunkSize + 1);
    ctx.lineTo(x + laneWidth, y + chunkSize + 1);
    ctx.lineTo(x + laneWidth, y + chunkSize * 0.25);
    ctx.lineTo(x - 1, y);
  }
  ctx.closePath();
  ctx.fill();
}

export class Road extends GameObjectClass {
  leftLanes: number;
  rightLanes: number;
  merges: {
    chunk: number;
    fromLeft: boolean;
  }[];
  camera?: GameObject;

  constructor(leftLanes: number, rightLanes: number, camera?: GameObject) {
    super({ x: 0, y: 0 });
    this.leftLanes = leftLanes;
    this.rightLanes = rightLanes;
    this.merges = [
      { chunk: 8, fromLeft: true },
      { chunk: 4, fromLeft: false },
    ];
    this.camera = camera;
  }

  private drawChunk(
    ctx: CanvasRenderingContext2D,
    chunk: number,
    leftLanes: number,
    rightLanes: number,
    mergeLeft?: boolean,
    mergeRight?: boolean,
  ) {
    const y = -(chunk + 1) * chunkSize;
    ctx.fillStyle = "#444";
    ctx.fillRect(
      -leftLanes * laneWidth,
      y,
      (leftLanes + rightLanes) * laneWidth,
      chunkSize + 1,
    );

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    for (let i = 1; i < leftLanes + rightLanes; i++) {
      const x = (i - leftLanes) * laneWidth;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + chunkSize);
      ctx.stroke();
    }

    if (mergeLeft) {
      drawMerge(ctx, -(leftLanes + 1) * laneWidth, y, true);
    }
    if (mergeRight) {
      drawMerge(ctx, rightLanes * laneWidth, y, false);
    }
  }

  draw() {
    const ctx = this.context!;
    const cameraY = this.camera?.y ?? 0;
    const halfHeight = ctx.canvas.height / 2 / (this.camera?.scaleY ?? 1);

    const firstChunk = Math.floor(-(cameraY + halfHeight) / chunkSize);
    const lastChunk = Math.ceil(-(cameraY - halfHeight) / chunkSize);

    for (let i = firstChunk; i < lastChunk; i++) {
      let leftLanes = this.leftLanes;
      let rightLanes = this.rightLanes;
      let mergeLeft = false;
      let mergeRight = false;
      for (const merge of this.merges) {
        if (merge.chunk === i) {
          if (merge.fromLeft) {
            mergeLeft = true;
          } else {
            mergeRight = true;
          }
        }
        if (merge.chunk <= i) {
          if (merge.fromLeft) {
            leftLanes--;
          } else {
            rightLanes--;
          }
        }
      }
      this.drawChunk(ctx, i, leftLanes, rightLanes, mergeLeft, mergeRight);
    }
  }
}
