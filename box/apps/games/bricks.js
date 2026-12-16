// Bricks. Clear the wall with the ball; a new, faster wall follows.

const BAT_W = 220, BAT_H = 20, BAT_Y = H - 50, BALL = 12;
const ROWS = [COLOUR.mech, COLOUR.spark, COLOUR.elec, COLOUR.code, COLOUR.paper];
const COLS = 12, GAP = 10, TOP = 70, BRICK_H = 36, BRICK_W = (W - GAP * (COLS + 1)) / COLS;

let bat, aim, ball, bricks, score, lives, level, stop;

function wall() {
  bricks = [];
  ROWS.forEach((colour, row) => {
    for (let col = 0; col < COLS; col++) bricks.push({ x: GAP + col * (BRICK_W + GAP), y: TOP + row * (BRICK_H + GAP), colour, worth: ROWS.length - row });
  });
}

function serve() {
  const speed = 620 + level * 60;
  ball = { x: bat, y: BAT_Y - BALL - 2, vx: speed * 0.45 * (Math.random() < 0.5 ? -1 : 1), vy: -speed * 0.9, rest: 0.8 };
}

function start() {
  bat = W / 2; aim = W / 2;
  score = 0; lives = 3; level = 0;
  say('score', 0); say('lives', 3);
  wall(); serve();
  stop = loop(step);
}

function over() {
  stop();
  say('best', best('bricks', score));
  showPanel('Game over', 'You scored ' + score + '.', start);
}

function step(dt) {
  bat += (aim - bat) * Math.min(1, dt * 16);
  bat = Math.max(BAT_W / 2, Math.min(W - BAT_W / 2, bat));

  if (ball.rest > 0) { ball.rest -= dt; ball.x = bat; }
  else {
    // in two half steps, so a fast ball does not jump through a brick
    for (let n = 0; n < 2; n++) {
      ball.x += ball.vx * dt / 2; ball.y += ball.vy * dt / 2;
      if (ball.x < BALL) { ball.x = BALL; ball.vx = Math.abs(ball.vx); }
      if (ball.x > W - BALL) { ball.x = W - BALL; ball.vx = -Math.abs(ball.vx); }
      if (ball.y < BALL) { ball.y = BALL; ball.vy = Math.abs(ball.vy); }
      if (ball.vy > 0 && ball.y + BALL > BAT_Y && ball.y < BAT_Y + BAT_H && Math.abs(ball.x - bat) < BAT_W / 2 + BALL) {
        const where = Math.max(-1, Math.min(1, (ball.x - bat) / (BAT_W / 2)));
        const speed = Math.hypot(ball.vx, ball.vy);
        ball.vx = Math.sin(where * 1.05) * speed; ball.vy = -Math.cos(where * 1.05) * speed;
        ball.y = BAT_Y - BALL;
      }
      const hit = bricks.findIndex((b) => ball.x + BALL > b.x && ball.x - BALL < b.x + BRICK_W && ball.y + BALL > b.y && ball.y - BALL < b.y + BRICK_H);
      if (hit >= 0) {
        const b = bricks[hit];
        // off the side it came in from: whichever edge it has gone past the least
        const fromSide = Math.min(ball.x + BALL - b.x, b.x + BRICK_W - (ball.x - BALL)) < Math.min(ball.y + BALL - b.y, b.y + BRICK_H - (ball.y - BALL));
        if (fromSide) ball.vx = -ball.vx; else ball.vy = -ball.vy;
        bricks.splice(hit, 1);
        score += b.worth * 10;
        say('score', score);
        if (!bricks.length) { level++; wall(); serve(); }
        break;
      }
    }
    if (ball.y > H + BALL) {
      lives--;
      say('lives', lives);
      if (lives <= 0) return over();
      serve();
    }
  }
  draw();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  for (const b of bricks) roundRect(b.x, b.y, BRICK_W, BRICK_H, 6, b.colour);
  roundRect(bat - BAT_W / 2, BAT_Y, BAT_W, BAT_H, 10, COLOUR.elec);
  disc(ball.x, ball.y, BALL, COLOUR.paper);
}

window.addEventListener('mousemove', () => { if (pointer.x !== null) aim = pointer.x; });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  aim = Math.max(BAT_W / 2, Math.min(W - BAT_W / 2, aim + (e.key === 'ArrowLeft' ? -170 : 170)));
});

say('best', best('bricks', 0));
showPanel('Bricks', document.getElementById('panel-text').textContent, start);
