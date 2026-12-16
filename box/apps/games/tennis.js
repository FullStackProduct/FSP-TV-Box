// Tennis. You have the left bat. The right one is the box's, or a second phone's when one is connected.

const BAT_H = 150, BAT_W = 18, EDGE = 50, BALL = 13, TO_WIN = 7;

let you, box, ball, points, aim, aim2, two, stop, trail, rally, flash;

function serve(towards) {
  const angle = (Math.random() * 0.7 - 0.35);
  ball = { x: W / 2, y: H / 2, vx: Math.cos(angle) * 660 * towards, vy: Math.sin(angle) * 660, rest: 1.1 };
  trail = []; rally = 0;
}

function start() {
  you = H / 2; box = H / 2; aim = H / 2; aim2 = H / 2;
  two = phones > 1;
  document.getElementById('box').previousSibling.textContent = two ? 'Player 2' : 'Box';
  document.getElementById('you').previousSibling.textContent = two ? 'Player 1' : 'You';
  points = [0, 0]; flash = [0, 0];
  say('you', 0); say('box', 0);
  serve(Math.random() < 0.5 ? 1 : -1);
  stop = loop(step);
}

function point(who) {
  points[who]++;
  flash[who] = 1;
  say('you', points[0]); say('box', points[1]);
  shake(18);
  burst(who === 0 ? W - 20 : 20, ball.y, who === 0 ? COLOUR.elec : COLOUR.mech, 30, 520);
  if (points[who] >= TO_WIN) {
    tune(who === 0 || two ? [523, 659, 784, 1047] : [392, 330, 262]);
    stop();
    draw(0);
    const winner = two ? 'Player ' + (who + 1) + ' wins' : who === 0 ? 'You win' : 'The box wins';
    return showPanel(winner, points[0] + ' to ' + points[1] + '.', start);
  }
  beep(who === 0 ? 660 : 220, 220, 'triangle', 0.08);
  serve(who === 0 ? 1 : -1);
}

// The ball leaves a bat at an angle set by where on the bat it landed, a little faster
// each time. A bat that is moving adds some of its own speed, which is how to play a shot.
function offBat(batY, batSpeed, direction, colour) {
  const where = Math.max(-1, Math.min(1, (ball.y - batY) / (BAT_H / 2)));
  const speed = Math.min(1700, Math.hypot(ball.vx, ball.vy) * 1.06);
  ball.vx = Math.cos(where * 0.95) * speed * direction;
  ball.vy = Math.sin(where * 0.95) * speed + batSpeed * 0.25;
  rally++;
  burst(ball.x, ball.y, colour, 8, 300);
  shake(5 + Math.min(10, rally));
  beep(direction > 0 ? 440 : 392, 50);
}

function step(dt) {
  const youBefore = you, boxBefore = box;
  // a bat goes to where it is aimed; the box follows the ball, but only so fast, and guesses a little wrong
  you += (aim - you) * Math.min(1, dt * 14);
  if (two) box += (aim2 - box) * Math.min(1, dt * 14);
  else {
    const want = ball.vx > 0 ? ball.y + Math.sin(ball.x / 90) * 34 : H / 2;
    const reach = (500 + points[0] * 30) * dt;     // it plays better as you pull ahead
    box += Math.max(-reach, Math.min(reach, want - box));
  }
  you = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, you));
  box = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, box));
  const youSpeed = dt ? (you - youBefore) / dt : 0, boxSpeed = dt ? (box - boxBefore) / dt : 0;

  if (ball.rest > 0) ball.rest -= dt;
  else {
    ball.x += ball.vx * dt; ball.y += ball.vy * dt;
    trail.push({ x: ball.x, y: ball.y });
    if (trail.length > 14) trail.shift();
    if (ball.y < BALL) { ball.y = BALL; ball.vy = Math.abs(ball.vy); beep(300, 30); }
    if (ball.y > H - BALL) { ball.y = H - BALL; ball.vy = -Math.abs(ball.vy); beep(300, 30); }
    const left = EDGE + BAT_W, right = W - EDGE - BAT_W;
    if (ball.vx < 0 && ball.x - BALL < left && ball.x > EDGE && Math.abs(ball.y - you) < BAT_H / 2 + BALL) { ball.x = left + BALL; offBat(you, youSpeed, 1, COLOUR.elec); }
    if (ball.vx > 0 && ball.x + BALL > right && ball.x < W - EDGE && Math.abs(ball.y - box) < BAT_H / 2 + BALL) { ball.x = right - BALL; offBat(box, boxSpeed, -1, COLOUR.mech); }
    if (ball.x < -BALL) return point(1);
    if (ball.x > W + BALL) return point(0);
  }
  draw(dt);
}

function draw(dt) {
  beginFrame(dt);
  // the court: a net, and the score large and faint behind the play
  for (let y = 20; y < H; y += 50) roundRect(W / 2 - 3, y, 6, 26, 3, COLOUR.line);
  ctx.textAlign = 'center'; ctx.font = '900 300px Archivo, sans-serif';
  points.forEach((p, i) => {
    flash[i] = Math.max(0, flash[i] - dt * 1.5);
    ctx.fillStyle = `rgba(245,241,232,${0.05 + flash[i] * 0.25})`;
    ctx.fillText(p, W / 2 + (i ? 260 : -260), H / 2 + 105);
  });
  ctx.textAlign = 'left';

  glow(COLOUR.elec, 18); roundRect(EDGE, you - BAT_H / 2, BAT_W, BAT_H, 9, COLOUR.elec);
  glow(COLOUR.mech, 18); roundRect(W - EDGE - BAT_W, box - BAT_H / 2, BAT_W, BAT_H, 9, COLOUR.mech);
  noGlow();

  trail.forEach((p, i) => { ctx.globalAlpha = (i / trail.length) * 0.35; disc(p.x, p.y, BALL * (0.4 + 0.6 * i / trail.length), COLOUR.paper); });
  ctx.globalAlpha = ball.rest > 0 ? 0.4 + 0.6 * Math.abs(Math.sin(ball.rest * 9)) : 1;   // it blinks before a serve
  glow(COLOUR.paper, 20); disc(ball.x, ball.y, BALL, COLOUR.paper); noGlow();
  ctx.globalAlpha = 1;
  if (rally >= 6) { ctx.fillStyle = COLOUR.spark; ctx.font = '500 22px "DM Mono", monospace'; ctx.textAlign = 'center'; ctx.fillText('RALLY ' + rally, W / 2, 44); ctx.textAlign = 'left'; }
  endFrame(dt);
}

window.addEventListener('mousemove', () => { if (pointer.y !== null) aim = pointer.y; });
window.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  aim = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, aim + (e.key === 'ArrowUp' ? -110 : 110)));
});

// the second phone: aiming it or tapping up and down moves the right bat
onGuest((m) => {
  if (m.type === 'move') aim2 += m.dy * GUEST_SCALE;
  else if (m.type === 'key' && (m.key === 'ArrowUp' || m.key === 'ArrowDown')) aim2 += m.key === 'ArrowUp' ? -110 : 110;
  aim2 = Math.max(BAT_H / 2, Math.min(H - BAT_H / 2, aim2));
});

showPanel('Tennis', document.getElementById('panel-text').textContent, start);
