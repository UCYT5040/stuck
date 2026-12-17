import { init, Sprite, GameLoop, initKeys, keyPressed } from "kontra";

const { canvas } = init("game");
initKeys();

const resize = () => {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
};
window.addEventListener("resize", resize);
resize();

const player = Sprite({
  x: 100,
  y: 100,
  width: 32,
  height: 32,
  color: "#4ade80",
  update(this: Sprite, dt = 1 / 60) {
    const speed = 240;
    if (keyPressed("arrowright") || keyPressed("d")) this.x += speed * dt;
    if (keyPressed("arrowleft") || keyPressed("a")) this.x -= speed * dt;
    if (keyPressed("arrowdown") || keyPressed("s")) this.y += speed * dt;
    if (keyPressed("arrowup") || keyPressed("w")) this.y -= speed * dt;
  },
});

const loop = GameLoop({
  update(dt) {
    player.update(dt);
  },
  render() {
    player.render();
  },
});

loop.start();
