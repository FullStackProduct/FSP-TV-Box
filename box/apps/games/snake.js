// Snake. The field is 40 by 20 squares. With a second phone connected there are two
// snakes, and the one that crashes loses.

const CELL = 40, ACROSS = W / CELL, DOWN = H / CELL;
const TURN = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

let snakes, food, bonus, wait, pace, two, stop, clock, ended;

const cells = () => snakes.flatMap((s) => s.body);
const free = () => {
  let spot;
  do { spot = { x: Math.floor(Math.random() * ACROSS), y: Math.floor(Math.random() * DOWN) }; }
  while (cells().some((c) => c.x === spot.x && c.y === spot.y) || (food && food.x === spot.x && food.y === spot.y));
  return spot;
};

const newSnake = (x, y, dir, colour, dark) => ({
  body: [0, 1, 2].map((i) => ({ x: x - dir * i, y })),
  was: null,          // where each square was a step ago, to slide between the two
  heading: [dir, 0],
  turns: [],          // turns asked for and not taken yet, so two quick ones both count
  colour, dark, eaten: 0, out: false, grow: 0,
});

function start() {
  two = phones > 1;
  snakes = [newSnake(8, two ? 6 : 10, 1, COLOUR.elec, '#0C8F72')];
  if (two) snakes.push(newSnake(ACROSS - 9, DOWN - 7, -1, COLOUR.mech, '#B83C10'));
  pace = 0.13; wait = 0; clock = 0; ended = false;
  food = null; bonus = null;
  food = free();
  score();
  stop = loop(step);
}

function score() {
  say('score', two ? snakes[0].eaten + ' : ' + snakes[1].eaten : snakes[0].eaten);
}

function over() {
  ended = true;
  shake(26);
  beep(110, 350, 'sawtooth', 0.08);
  for (const s of snakes) if (s.out) burst((s.body[0].x + 0.5) * CELL, (s.body[0].y + 0.5) * CELL, s.colour, 26, 420);
  // let the crash be seen before the panel comes up
  setTimeout(() => {
    stop();
    if (!two) {
      const n = snakes[0].eaten;
      say('best', best('snake', n));
      return showPanel('Game over', 'You scored ' + n + '.', start);
    }
    const [a, b] = snakes;
    const title = a.out && b.out ? 'Both crashed' : 'Player ' + (a.out ? 2 : 1) + ' wins';
    showPanel(title, 'Player 1 scored ' + a.eaten + ', player 2 scored ' + b.eaten + '.', start);
  }, 900);
}

function tick() {
  // every snake picks where its head goes, then they all move at once
  const heads = snakes.map((s) => {
    const next = s.turns.shift();
    if (next && !(next[0] === -s.heading[0] && next[1] === -s.heading[1])) s.heading = next;
    return { x: s.body[0].x + s.heading[0], y: s.body[0].y + s.heading[1] };
  });
  const solid = snakes.flatMap((s) => (s.grow ? s.body : s.body.slice(0, -1)));
  snakes.forEach((s, i) => {
    const h = heads[i];
    const wall = h.x < 0 || h.y < 0 || h.x >= ACROSS || h.y >= DOWN;
    const headOn = heads.some((o, j) => j !== i && o.x === h.x && o.y === h.y);
    s.out = wall || headOn || solid.some((c) => c.x === h.x && c.y === h.y);
  });
  if (snakes.some((s) => s.out)) return over();
  snakes.forEach((s, i) => {
    s.was = s.body.map((c) => ({ ...c }));
    s.body.unshift(heads[i]);
    const h = heads[i];
    if (h.x === food.x && h.y === food.y) {
      s.eaten++; s.grow++;
      pace = Math.max(0.06, pace * 0.975);
      burst((h.x + 0.5) * CELL, (h.y + 0.5) * CELL, COLOUR.spark, 12);
      beep(660, 60); setTimeout(() => beep(880, 80), 60);
      food = free();
      // now and then a bonus turns up for a few seconds, worth five
      if (!bonus && Math.random() < 0.3) bonus = { ...free(), left: 6 };
      score();
    } else if (bonus && h.x === bonus.x && h.y === bonus.y) {
      s.eaten += 5; s.grow += 2;
      burst((h.x + 0.5) * CELL, (h.y + 0.5) * CELL, COLOUR.mech, 24, 380);
      tune([660, 880, 1100]);
      bonus = null;
      score();
    }
    if (s.grow) { s.grow--; s.was.push(s.was[s.was.length - 1]); } else s.body.pop();
  });
}

function step(dt) {
  clock += dt;
  if (!ended) {
    wait += dt;
    if (bonus && (bonus.left -= dt) <= 0) bonus = null;
    while (wait >= pace && !ended) { wait -= pace; tick(); }
  }
  draw(dt);
}

function draw(dt) {
  beginFrame(dt);
  // a faint board, so speed can be seen
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let x = 0; x < ACROSS; x++) for (let y = (x % 2); y < DOWN; y += 2) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);

  const beat = 1 + Math.sin(clock * 6) * 0.12;
  glow(COLOUR.spark, 22);
  disc((food.x + 0.5) * CELL, (food.y + 0.5) * CELL, CELL * 0.3 * beat, COLOUR.spark);
  if (bonus) {
    glow(COLOUR.mech, 26);
    ctx.globalAlpha = bonus.left < 2 ? 0.4 + 0.6 * Math.abs(Math.sin(clock * 12)) : 1;
    disc((bonus.x + 0.5) * CELL, (bonus.y + 0.5) * CELL, CELL * 0.42 * beat, COLOUR.mech);
    disc((bonus.x + 0.5) * CELL, (bonus.y + 0.5) * CELL, CELL * 0.16, COLOUR.paper);
    ctx.globalAlpha = 1;
  }
  noGlow();

  const t = ended ? 1 : Math.min(1, wait / pace);
  for (const s of snakes) {
    // each square slides from where it was to where it is, so the snake glides
    const at = s.body.map((c, i) => {
      const start = s.was ? (s.was[i] || s.was[s.was.length - 1]) : c;
      return { x: (lerp(start.x, c.x, t) + 0.5) * CELL, y: (lerp(start.y, c.y, t) + 0.5) * CELL };
    });
    ctx.globalAlpha = s.out ? 0.35 : 1;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = s.dark; ctx.lineWidth = CELL - 6;
    ctx.beginPath(); at.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    ctx.strokeStyle = s.colour; ctx.lineWidth = CELL - 14;
    ctx.beginPath(); at.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke();
    // the head, with eyes looking where it is going
    const h = at[0], [dx, dy] = s.heading;
    disc(h.x, h.y, CELL * 0.5, s.colour);
    for (const side of [-1, 1]) {
      const ex = h.x + dx * 7 + -dy * side * 9, ey = h.y + dy * 7 + dx * side * 9;
      disc(ex, ey, 6, COLOUR.paper);
      disc(ex + dx * 2.5, ey + dy * 2.5, 3, COLOUR.ink);
    }
    ctx.globalAlpha = 1;
  }
  endFrame(dt);
}

const turn = (snake, key) => { if (snake && TURN[key] && snake.turns.length < 3) snake.turns.push(TURN[key]); };

window.addEventListener('keydown', (e) => {
  if (!TURN[e.key] || !panel.hidden) return;
  e.preventDefault();
  turn(snakes[0], e.key);
});
onGuest((m) => { if (m.type === 'key') turn(snakes[1], m.key); });

say('best', best('snake', 0));
showPanel('Snake', document.getElementById('panel-text').textContent, start);
