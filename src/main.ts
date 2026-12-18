import { init, load, Sprite, GameLoop, initKeys, keyPressed } from "kontra";
import carImageURL from "./assets/car.png";

const { canvas } = init("game");
initKeys();

const resize = () => {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
};
window.addEventListener("resize", resize);
resize();

const pixelsPerRotation = 64;

function move(sprite: Sprite, amount: number, angleOffset = 0) {
  sprite.rotation += angleOffset * (amount / pixelsPerRotation);
  const angle = sprite.rotation - Math.PI / 2;
  sprite.x += Math.cos(angle) * amount;
  sprite.y += Math.sin(angle) * amount;
}

async function main() {
  const [carImage] = (await load(carImageURL)) as HTMLImageElement[];

  const car = Sprite({
    x: 100,
    y: 100,
    rotation: 0,
    width: 32,
    height: 32,
    image: carImage,
    anchor: { x: 0.5, y: 0.5 },
    update(this: Sprite, dt = 1 / 60) {
      const speed = 180;
      let angleOffset = 0;
      if (keyPressed("arrowright") || keyPressed("d")) angleOffset = 1;
      if (keyPressed("arrowleft") || keyPressed("a")) angleOffset = -1;
      if (keyPressed("arrowdown") || keyPressed("s"))
        move(this, -speed * dt, angleOffset);

      if (keyPressed("arrowup") || keyPressed("w"))
        move(this, speed * dt, angleOffset);
    },
  });

  const loop = GameLoop({
    update(dt) {
      car.update(dt);
    },
    render() {
      car.render();
    },
  });

  loop.start();
}

main();
