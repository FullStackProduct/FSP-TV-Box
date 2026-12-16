// Bricks. Clear the wall with the ball; a new wall with a new pattern follows, a little faster.
// Some bricks drop something worth catching with the bat.

const BAT_H = 20, BAT_Y = H - 50, BALL = 12;
const ROWS = [COLOUR.mech, COLOUR.spark, COLOUR.elec, COLOUR.code, COLOUR.paper, '#B9A7FF'];
const COLS = 12, GAP = 10, TOP = 70, BRICK_H = 36, BRICK_W = (W - GAP * (COLS + 1)) / COLS;
const DROPS = {
  wide: { colour: COLOUR.elec, sign: 'W' },    // a wider bat for a while
  more: { colour: COLOUR.spark, sign: '3' },   // three balls
  life: { colour: COLOUR.mech, sign: '+' },    // one more life
  slow: { colour: COLOUR.code, sign: 'S' },    // the balls slow down
};
// which squares of the wall are filled, by level
const WALLS = [
  () => true,
  (row, col) => (row + col) % 2 === 0,
  (row, col) => col >= row && col < COLS - row,
  (row, col) => col % 3 !== 2,
  (row, col) => row % 2 === 0 || col === 0 || col === COLS - 1,
];

let bat, aim, batW, wide, balls, bricks, drops, score, lives, level, stop, clock;

function wall() {
  bricks = [];
  const fills = WALLS[level % WALLS.length];
  ROWS.forEach((colour, row) => {
    for (let col = 0; col < COLS; col++) {
      if (!fills(row, col)) continue;
      // from the second wall on, the top row takes two hits
      bricks.push({ x: GAP + col * (BRICK_W + GAP), y: TOP + row * (BRICK_H + GAP), colour, worth: ROWS.length - row, hits: level > 0 && row === 0 ? 2 : 1 });
    }
  });
  drops = [];
}

const speedNow = () => 640 + level * 55;

function serve() {
  balls = [{ x: bat, y: BAT_Y - BALL - 2, vx: speedNow() * 0.45 * (Math.random() < 0.5 ? -1 : 1), vy: -speedNow() * 0.9, rest: 0.9, trail: [] }];
}

function start() {
  bat = W / 2; aim = W / 2; batW = 220; wide = 0;
  score = 0; lives = 3; level = 0; clock = 0;
  say('score', 0); say('lives', 3);
  wall(); serve();
  stop = loop(step);
}

function over() {
  stop();
  tune([392, 330, 262]);
  say('best', best('bricks', score));
  showPanel('Game over', 'You scored ' + score + ' and reached wall ' + (level + 1) + '.', start);
}

function caught(kind) {
  tune([660, 880]);
  if (kind === 'wide') wide = 12;
  else if (kind === 'life') { lives++; say('lives', lives); }
  else if (kind === 'slow') balls.forEach((b) => { b.vx *= 0.7; b.vy *= 0.7; });
  else if (kind === 'more') {
    const b = balls[0];
    const speed = Math.hypot(b.vx, b.vy);
    for (const turn of [-0.5, 0.5]) {
      const a = Math.atan2(b.vy, b.vx) + turn;
      balls.push({ x: b.x, y: b.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, rest: 0, trail: [] });
    }
  }
}

function hitBrick(ball, index) {
  const b = bricks[index];
  // off the side it came in from: whichever edge it has gone past the least
  const fromSide = Math.min(ball.x + BALL - b.x, b.x + BRICK_W - (ball.x - BALL)) < Math.min(ball.y + BALL - b.y, b.y + BRICK_H - (ball.y - BALL));
  if (fromSide) ball.vx = -ball.vx; else ball.vy = -ball.vy;
  if (--b.hits > 0) { beep(180, 40); return; }
  bricks.splice(index, 1);
  burst(b.x + BRICK_W / 2, b.y + BRICK_H / 2, b.colour, 10, 300);
  beep(330 + b.worth * 70, 45);
  shake(4);
  score += b.worth * 10;
  say('score', score);
  if (Math.random() < 0.12) {
    const kinds = Object.keys(DROPS);
    drops.push({ x: b.x + BRICK_W / 2, y: b.y + BRICK_H / 2, kind: kinds[Math.floor(Math.random() * kinds.length)] });
  }
}

function step(dt) {
  clock += dt;
  wide = Math.max(0, wide - dt);
  batW += ((wide > 0 ? 340 : 220) - batW) * Math.min(1, dt * 8);
  bat += (aim - bat) * Math.min(1, dt * 16);
  bat = Math.max(batW / 2, Math.min(W - batW / 2, bat));

  for (const d of drops) d.y += 260 * dt;
  drops = drops.filter((d) => {
    if (d.y > BAT_Y - 14 && d.y < BAT_Y + BAT_H + 14 && Math.abs(d.x - bat) < batW / 2 + 14) { caught(d.kind); return false; }
    return d.y < H + 30;
  });

  for (const ball of balls) {
    if (ball.rest > 0) { ball.rest -= dt; ball.x = bat; continue; }
    // in two half steps, so a fast ball does not jump through a brick
    for (let n = 0; n < 2; n++) {
      ball.x += ball.vx * dt / 2; ball.y += ball.vy * dt / 2;
      if (ball.x < BALL) { ball.x = BALL; ball.vx = Math.abs(ball.vx); beep(260, 25); }
      if (ball.x > W - BALL) { ball.x = W - BALL; ball.vx = -Math.abs(ball.vx); beep(260, 25); }
      if (ball.y < BALL) { ball.y = BALL; ball.vy = Math.abs(ball.vy); beep(260, 25); }
      if (ball.vy > 0 && ball.y + BALL > BAT_Y && ball.y < BAT_Y + BAT_H && Math.abs(ball.x - bat) < batW / 2 + BALL) {
        const where = Math.max(-1, Math.min(1, (ball.x - bat) / (batW / 2)));
        const speed = Math.max(speedNow() * 0.8, Math.min(speedNow() * 1.5, Math.hypot(ball.vx, ball.vy) * 1.02));
        ball.vx = Math.sin(where * 1.05) * speed; ball.vy = -Math.cos(where * 1.05) * speed;
        ball.y = BAT_Y - BALL;
        beep(440, 40);
      }
      const hit = bricks.findIndex((b) => ball.x + BALL > b.x && ball.x - BALL < b.x + BRICK_W && ball.y + BALL > b.y && ball.y - BALL < b.y + BRICK_H);
      if (hit >= 0) { hitBrick(ball, hit); break; }
    }
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 10) ball.trail.shift();
  }

  if (!bricks.length) {
    level++;
    tune([523, 659, 784, 1047]);
    wall(); serve();
  }
  balls = balls.filter((b) => b.y < H + BALL);
  if (!balls.length) {
    lives--;
    say('lives', lives);
    shake(20);
    beep(120, 300, 'sawtooth', 0.07);
    if (lives <= 0) return over();
    wide = 0; drops = [];
    serve();
  }
  draw(dt);
}

function draw(dt) {
  beginFrame(dt);
  for (const b of bricks) {
    roundRect(b.x, b.y, BRICK_W, BRICK_H, 6, b.colour);
    roundRect(b.x + 4, b.y + 4, BRICK_W - 8, 5, 3, 'rgba(255,255,255,0.28)');   // a line of light along the top
    if (b.hits > 1) { ctx.strokeStyle = COLOUR.ink; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(b.x + 7, b.y + 7, BRICK_W - 14, BRICK_H - 14, 4); ctx.stroke(); }
  }
  ctx.textAlign = 'center'; ctx.font = '900 22px Archivo, sans-serif';
  for (const d of drops) {
    const kind = DROPS[d.kind];
    glow(kind.colour, 16); disc(d.x, d.y, 17, kind.colour); noGlow();
    ctx.fillStyle = COLOUR.ink; ctx.fillText(kind.sign, d.x, d.y + 8);
  }
  ctx.textAlign = 'left';
  glow(COLOUR.elec, wide > 0 ? 30 : 16);
  if (!(wide > 0 && wide < 2.5 && Math.sin(clock * 20) > 0)) roundRect(bat - batW / 2, BAT_Y, batW, BAT_H, 10, COLOUR.elec);   // it blinks when the wide bat is about to end
  noGlow();
  for (const ball of balls) {
    ball.trail.forEach((p, i) => { ctx.globalAlpha = (i / ball.trail.length) * 0.3; disc(p.x, p.y, BALL * (0.4 + 0.6 * i / ball.trail.length), COLOUR.paper); });
    ctx.globalAlpha = 1;
    glow(COLOUR.paper, 18); disc(ball.x, ball.y, BALL, COLOUR.paper); noGlow();
  }
  ctx.fillStyle = COLOUR.grey; ctx.font = '500 20px "DM Mono", monospace'; ctx.fillText('WALL ' + (level + 1), 16, H - 14);
  endFrame(dt);
}

window.addEventListener('mousemove', () => { if (pointer.x !== null) aim = pointer.x; });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  aim = Math.max(batW / 2, Math.min(W - batW / 2, aim + (e.key === 'ArrowLeft' ? -170 : 170)));
});

say('best', best('bricks', 0));
showPanel('Bricks', document.getElementById('panel-text').textContent, start);
