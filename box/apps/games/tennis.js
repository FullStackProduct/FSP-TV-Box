// Tennis for one. You have the left bat, the box has the right one.

const BAT_H = 150, BAT_W = 18, EDGE = 50, BALL = 13, TO_WIN = 7;

let you, box, ball, points, aim, stop;

function serve(towards) {
  const angle = (Math.random() * 0.7 - 0.35);
  ball = { x: W / 2, y: H / 2, vx: Math.cos(angle) * 640 * towards, vy: Math.sin(angle) * 640, rest: 0.7 };
}

function start() {
  you = H / 2; box = H / 2; aim = H / 2;
  points = [0, 0];
  say('you', 0); say('box', 0);
  serve(Math.random() < 0.5 ? 1 : -1);
  stop = loop(step);
}

function point(who) {
  points[who]++;
  say('you', points[0]); say('box', points[1]);
  if (points[who] >= TO_WIN) {
    stop();
    draw();
    return showPanel(who === 0 ? 'You win' : 'The box wins', points[0] + ' to ' + points[1] + '.', start);
  }
  serve(who === 0 ? 1 : -1);
}

// the ball leaves a bat at an angle set by where on the bat it landed, a little faster each time
function offBat(batY, direction) {
  const where = Math.max(-1, Math.min(1, (ball.y - batY) / (BAT_H / 2)));
  const speed = Math.min(1500, Math.hypot(ball.vx, ball.vy) * 1.05);
  ball.vx = Math.cos(where * 0.95) * speed * direction;
  ball.vy = Math.sin(where * 0.95) * speed;
}

function step(dt) {
  // your bat goes to where you aim; the box follows the ball, but only so fast
  you += (aim - you) * Math.min(1, dt * 14);
  const want = ball.vx > 0 ? ball.y : H / 2;
  box += Math.max(-520 * dt, Math.min(520 * dt, want - box));
  you = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, you));
  box = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, box));

  if (ball.rest > 0) ball.rest -= dt;
  else {
    ball.x += ball.vx * dt; ball.y += ball.vy * dt;
    if (ball.y < BALL) { ball.y = BALL; ball.vy = Math.abs(ball.vy); }
    if (ball.y > H - BALL) { ball.y = H - BALL; ball.vy = -Math.abs(ball.vy); }
    const left = EDGE + BAT_W, right = W - EDGE - BAT_W;
    if (ball.vx < 0 && ball.x - BALL < left && ball.x > EDGE && Math.abs(ball.y - you) < BAT_H / 2 + BALL) { ball.x = left + BALL; offBat(you, 1); }
    if (ball.vx > 0 && ball.x + BALL > right && ball.x < W - EDGE && Math.abs(ball.y - box) < BAT_H / 2 + BALL) { ball.x = right - BALL; offBat(box, -1); }
    if (ball.x < -BALL) return point(1);
    if (ball.x > W + BALL) return point(0);
  }
  draw();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  for (let y = 20; y < H; y += 50) roundRect(W / 2 - 3, y, 6, 26, 3, COLOUR.line);
  roundRect(EDGE, you - BAT_H / 2, BAT_W, BAT_H, 9, COLOUR.elec);
  roundRect(W - EDGE - BAT_W, box - BAT_H / 2, BAT_W, BAT_H, 9, COLOUR.mech);
  disc(ball.x, ball.y, BALL, COLOUR.paper);
}

window.addEventListener('mousemove', () => { if (pointer.y !== null) aim = pointer.y; });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  aim = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, aim + (e.key === 'ArrowUp' ? -110 : 110)));
});

showPanel('Tennis', document.getElementById('panel-text').textContent, start);
