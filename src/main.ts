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

function move(sprite: Sprite, amount: number) {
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
      const speed = 240;
      const rotationSpeed = 3;
      if (keyPressed("arrowright") || keyPressed("d"))
        this.rotation += rotationSpeed * dt;
      if (keyPressed("arrowleft") || keyPressed("a"))
        this.rotation -= rotationSpeed * dt;
      if (keyPressed("arrowdown") || keyPressed("s")) move(this, -speed * dt);

      if (keyPressed("arrowup") || keyPressed("w")) move(this, speed * dt);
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
