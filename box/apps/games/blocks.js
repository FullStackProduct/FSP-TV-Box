// Blocks. Shapes fall into a well twelve squares wide. A full row disappears.
// The shapes are this game's own: from one square up to five.

const CELL = 40, ACROSS = 12, DOWN = 18;
const LEFT = (W - ACROSS * CELL) / 2, TOP = (H - DOWN * CELL) / 2;
const SHAPES = [
  { colour: COLOUR.paper, cells: [[0, 0]] },
  { colour: COLOUR.grey, cells: [[0, 0], [1, 0]] },
  { colour: COLOUR.elec, cells: [[0, 0], [1, 0], [2, 0]] },
  { colour: COLOUR.code, cells: [[0, 0], [1, 0], [0, 1]] },
  { colour: COLOUR.mech, cells: [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]] },
  { colour: COLOUR.spark, cells: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1]] },
  { colour: '#B9A7FF', cells: [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]] },
  { colour: '#FF8FB1', cells: [[0, 0], [0, 1], [1, 1], [1, 2], [2, 2]] },
];
const BAG = [0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 5, 5, 6, 6, 7, 7];   // how often each shape comes

let well, piece, next, score, rows, wait, pace, fast, aimCol, stop, going, flashing;

const pick = () => { const s = SHAPES[BAG[Math.floor(Math.random() * BAG.length)]]; return { colour: s.colour, cells: s.cells.map((c) => [...c]), x: 0, y: 0 }; };
const width = (p) => Math.max(...p.cells.map((c) => c[0])) + 1;
const fits = (p, x, y, cells = p.cells) => cells.every(([cx, cy]) => {
  const px = x + cx, py = y + cy;
  return px >= 0 && px < ACROSS && py < DOWN && (py < 0 || !well[py][px]);
});

function drop() {
  piece = next;
  next = pick();
  piece.x = Math.floor((ACROSS - width(piece)) / 2);
  piece.y = 0;
  aimCol = null;
  fast = false;
  if (!fits(piece, piece.x, piece.y)) over();
}

function start() {
  well = Array.from({ length: DOWN }, () => Array(ACROSS).fill(null));
  score = 0; rows = 0; wait = 0; pace = 0.7; going = []; flashing = 0;
  say('score', 0); say('rows', 0);
  next = pick();
  stop = loop(step);
  drop();
}

function over() {
  stop();
  shake(22);
  tune([392, 330, 262]);
  say('best', best('blocks', score));
  showPanel('Game over', 'You cleared ' + rows + (rows === 1 ? ' row' : ' rows') + ' and scored ' + score + '.', start);
}

const shift = (by) => { if (fits(piece, piece.x + by, piece.y)) { piece.x += by; beep(240, 18, 'square', 0.025); return true; } return false; };

// a quarter turn; if a wall or the pile is in the way, try a step to either side
function turn() {
  const tall = Math.max(...piece.cells.map((c) => c[1]));
  const turned = piece.cells.map(([x, y]) => [tall - y, x]);
  for (const by of [0, -1, 1, -2, 2]) {
    if (fits(piece, piece.x + by, piece.y, turned)) { piece.cells = turned; piece.x += by; beep(520, 30, 'triangle'); return; }
  }
}

function land() {
  for (const [cx, cy] of piece.cells) if (piece.y + cy >= 0) well[piece.y + cy][piece.x + cx] = piece.colour;
  beep(150, 60, 'triangle', 0.07);
  // full rows light up for a moment before they go
  going = well.map((row, y) => (row.every((c) => c) ? y : -1)).filter((y) => y >= 0);
  if (going.length) { flashing = 0.28; shake(6 + going.length * 5); tune(going.length >= 3 ? [523, 659, 784, 1047] : [523, 784]); return; }
  after();
}

// what happens once a shape has landed and any full rows have had their moment
function after() {
  const left = well.filter((row, y) => !going.includes(y));
  const cleared = going.length;
  if (cleared) {
    for (const y of going) for (let x = 0; x < ACROSS; x++) burst(LEFT + (x + 0.5) * CELL, TOP + (y + 0.5) * CELL, well[y][x], 3, 260);
    well = [...Array.from({ length: cleared }, () => Array(ACROSS).fill(null)), ...left];
    going = [];
    rows += cleared;
    score += [0, 100, 250, 450, 700, 1000][Math.min(cleared, 5)];
    pace = Math.max(0.12, 0.7 - Math.floor(rows / 5) * 0.06);
    say('rows', rows);
  }
  score += piece.cells.length;
  say('score', score);
  drop();
}

function step(dt) {
  if (flashing > 0) {
    flashing -= dt;
    if (flashing <= 0) { after(); if (!panel.hidden) return; }
    return draw(dt);
  }
  // with the pointer, the shape goes to the column being pointed at, one square a frame
  if (aimCol !== null) {
    const want = Math.max(0, Math.min(ACROSS - width(piece), aimCol - Math.floor(width(piece) / 2)));
    if (want !== piece.x && !shift(Math.sign(want - piece.x))) aimCol = null;
  }
  wait += dt;
  const every = fast ? 0.04 : pace;
  while (wait >= every) {
    wait -= every;
    if (fits(piece, piece.x, piece.y + 1)) piece.y++; else { land(); if (!panel.hidden) return; break; }
  }
  draw(dt);
}

// a square with a line of light along its top, so the shapes look like solid blocks
function square(x, y, colour, size = CELL) {
  roundRect(x + 2, y + 2, size - 4, size - 4, 7, colour);
  roundRect(x + 6, y + 6, size - 12, 5, 3, 'rgba(255,255,255,0.3)');
  roundRect(x + 6, y + size - 10, size - 12, 4, 2, 'rgba(0,0,0,0.18)');
}

function draw(dt = 0) {
  beginFrame(dt);
  roundRect(LEFT - 6, TOP - 6, ACROSS * CELL + 12, DOWN * CELL + 12, 10, '#0B0E18');
  ctx.strokeStyle = COLOUR.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(LEFT - 6, TOP - 6, ACROSS * CELL + 12, DOWN * CELL + 12, 10); ctx.stroke();
  // where the shape would land
  let low = piece.y;
  while (fits(piece, piece.x, low + 1)) low++;
  ctx.globalAlpha = flashing > 0 ? 0 : 0.16;
  for (const [cx, cy] of piece.cells) square(LEFT + (piece.x + cx) * CELL, TOP + (low + cy) * CELL, piece.colour);
  ctx.globalAlpha = 1;
  well.forEach((row, y) => row.forEach((c, x) => { if (c) square(LEFT + x * CELL, TOP + y * CELL, going.includes(y) ? COLOUR.paper : c); }));
  if (flashing <= 0) for (const [cx, cy] of piece.cells) square(LEFT + (piece.x + cx) * CELL, TOP + (piece.y + cy) * CELL, piece.colour);
  // the next shape, to the right of the well
  ctx.fillStyle = COLOUR.grey; ctx.font = '500 20px "DM Mono", monospace'; ctx.fillText('NEXT', LEFT + ACROSS * CELL + 60, TOP + 30);
  for (const [cx, cy] of next.cells) square(LEFT + ACROSS * CELL + 60 + cx * 32, TOP + 54 + cy * 32, next.colour, 32);
  ctx.fillStyle = COLOUR.grey; ctx.fillText('LEVEL', LEFT - 150, TOP + 30);
  ctx.fillStyle = COLOUR.paper; ctx.font = '900 60px Archivo, sans-serif'; ctx.fillText(1 + Math.floor(rows / 5), LEFT - 150, TOP + 96);
  endFrame(dt);
}

window.addEventListener('mousemove', () => {
  if (pointer.x !== null && panel.hidden) aimCol = Math.floor((pointer.x - LEFT) / CELL);
});
canvas.addEventListener('click', () => { if (panel.hidden) turn(); });
window.addEventListener('keydown', (e) => {
  if (!panel.hidden) return;
  if (e.key === 'ArrowLeft') { aimCol = null; shift(-1); }
  else if (e.key === 'ArrowRight') { aimCol = null; shift(1); }
  else if (e.key === 'ArrowUp' || e.key === 'Enter') turn();
  else if (e.key === 'ArrowDown') fast = !fast;
  else return;
  e.preventDefault();
});

say('best', best('blocks', 0));
showPanel('Blocks', document.getElementById('panel-text').textContent, start);
