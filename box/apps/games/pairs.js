// Pairs. Sixteen cards, eight pairs. Fewest moves wins.

const SHAPES = [
  ['mech', '<circle cx="24" cy="24" r="13"/>'],
  ['elec', '<rect x="11" y="11" width="26" height="26" rx="4"/>'],
  ['code', '<path d="M24 9l15 27H9z"/>'],
  ['spark', '<path d="M24 8l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z"/>'],
  ['mech', '<path d="M12 12l24 24M36 12L12 36" fill="none" stroke-width="7"/>'],
  ['elec', '<path d="M24 8l16 16-16 16L8 24z"/>'],
  ['code', '<circle cx="24" cy="24" r="12" fill="none" stroke-width="7"/>'],
  ['spark', '<rect x="9" y="19" width="30" height="10" rx="5"/><rect x="19" y="9" width="10" height="30" rx="5"/>'],
];
const ACROSS = 4;
const field = document.getElementById('cards');

let cards, open, moves, found, busy;

const style = document.createElement('style');
style.textContent = `
  #cards { display: grid; grid-template-columns: repeat(4, 9.4vw); grid-auto-rows: 9.4vw; gap: 1vw; align-content: center; justify-content: center; }
  .card { border: 0.1vw solid var(--line); border-radius: 0.5vw; background: linear-gradient(180deg, #232C46, #171D30); box-shadow: 0 0.4vw 0.8vw rgba(0, 0, 0, 0.35);
    cursor: none; outline: none; padding: 0; display: flex; align-items: center; justify-content: center; transition: transform 0.12s ease-out, border-color 0.12s; }
  .card svg { width: 5vw; height: 5vw; opacity: 0; transition: opacity 0.15s; stroke-linecap: round; stroke-linejoin: round; }
  .card.up svg, .card.done svg { opacity: 1; }
  .card.up { background: #0E1220; }
  .card.done { background: #0E1220; border-color: transparent; opacity: 0.45; }
  .card:focus { transform: scale(1.06); border-color: var(--paper); box-shadow: 0 0 0 0.14vw var(--paper), 0 0.8vw 1.4vw rgba(0, 0, 0, 0.5); }
`;
document.head.append(style);

function start() {
  const deck = [...SHAPES.keys(), ...SHAPES.keys()].sort(() => Math.random() - 0.5);
  open = []; moves = 0; found = 0; busy = false;
  say('moves', 0);
  cards = deck.map((shape) => {
    const b = document.createElement('button');
    b.className = 'card';
    b.shape = shape;
    const colour = COLOUR[SHAPES[shape][0]];
    b.innerHTML = `<svg viewBox="0 0 48 48" fill="${colour}" stroke="${colour}" stroke-width="0">${SHAPES[shape][1]}</svg>`;
    b.addEventListener('click', () => turn(b));
    b.addEventListener('mouseenter', () => b.focus());
    return b;
  });
  field.replaceChildren(...cards);
  cards[0].focus();
}

function turn(card) {
  if (busy || card.classList.contains('up') || card.classList.contains('done')) return;
  card.classList.add('up');
  open.push(card);
  if (open.length < 2) return;
  moves++;
  say('moves', moves);
  const [a, b] = open;
  open = [];
  if (a.shape === b.shape) {
    a.classList.replace('up', 'done'); b.classList.replace('up', 'done');
    if (++found === SHAPES.length) {
      const before = +localStorage.getItem('best-pairs') || 0;
      if (!before || moves < before) localStorage.setItem('best-pairs', moves);
      say('best', +localStorage.getItem('best-pairs'));
      setTimeout(() => showPanel('All found', 'It took you ' + moves + ' moves.', start), 600);
    }
  } else {
    busy = true;   // a moment to look at the two before they turn back
    setTimeout(() => { a.classList.remove('up'); b.classList.remove('up'); busy = false; }, 800);
  }
}

window.addEventListener('keydown', (e) => {
  if (!panel.hidden || !cards) return;
  const i = cards.indexOf(document.activeElement);
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ACROSS, ArrowUp: -ACROSS }[e.key];
  if (!by) return;
  e.preventDefault();
  const to = (i < 0 ? 0 : i) + by;
  if (to >= 0 && to < cards.length) cards[to].focus();
});

say('best', +localStorage.getItem('best-pairs') || 0);
showPanel('Pairs', document.getElementById('panel-text').textContent, start);
