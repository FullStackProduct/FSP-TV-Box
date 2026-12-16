// Snake. The field is 40 by 20 squares.

const CELL = 40, ACROSS = W / CELL, DOWN = H / CELL;
const TURN = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

let snake, heading, turns, food, score, wait, pace, stop;

function placeFood() {
  do { food = { x: Math.floor(Math.random() * ACROSS), y: Math.floor(Math.random() * DOWN) }; }
  while (snake.some((s) => s.x === food.x && s.y === food.y));
}

function start() {
  snake = [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
  heading = [1, 0];
  turns = [];          // turns asked for and not taken yet, so two quick ones both count
  score = 0; pace = 0.13; wait = 0;
  placeFood();
  say('score', 0);
  stop = loop(step);
}

function over() {
  stop();
  say('best', best('snake', score));
  showPanel('Game over', 'You ate ' + score + (score === 1 ? ' square.' : ' squares.'), start);
}

function step(dt) {
  wait += dt;
  while (wait >= pace) {
    wait -= pace;
    const next = turns.shift();
    if (next && !(next[0] === -heading[0] && next[1] === -heading[1])) heading = next;
    const head = { x: snake[0].x + heading[0], y: snake[0].y + heading[1] };
    const hit = head.x < 0 || head.y < 0 || head.x >= ACROSS || head.y >= DOWN || snake.slice(0, -1).some((s) => s.x === head.x && s.y === head.y);
    if (hit) return over();
    snake.unshift(head);
    if (head.x === food.x && head.y === food.y) {
      score++;
      say('score', score);
      pace = Math.max(0.055, pace * 0.97);
      placeFood();
    } else snake.pop();
  }
  draw();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  roundRect(food.x * CELL + 6, food.y * CELL + 6, CELL - 12, CELL - 12, 6, COLOUR.spark);
  snake.forEach((s, i) => roundRect(s.x * CELL + 2, s.y * CELL + 2, CELL - 4, CELL - 4, 8, i === 0 ? COLOUR.paper : COLOUR.elec));
}

window.addEventListener('keydown', (e) => {
  if (!TURN[e.key] || !panel.hidden) return;
  e.preventDefault();
  if (turns.length < 3) turns.push(TURN[e.key]);
});

say('best', best('snake', 0));
showPanel('Snake', document.getElementById('panel-text').textContent, start);
