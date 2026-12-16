// Pairs. Sixteen cards, eight pairs. Alone, the fewest moves wins. With a second phone
// connected the players take turns, and a match gives another go.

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

window.KEEP_POINTER = true;   // the cards are picked with the pointer, so it stays on the screen

let cards, open, moves, found, busy, two, turnOf, won;

const style = document.createElement('style');
style.textContent = `
  #cards { display: grid; grid-template-columns: repeat(4, 9.4vw); grid-auto-rows: 9.4vw; gap: 1vw; align-content: center; justify-content: center; }
  .card { border: 0.1vw solid var(--line); border-radius: 0.5vw; background: linear-gradient(180deg, #232C46, #171D30); box-shadow: 0 0.4vw 0.8vw rgba(0, 0, 0, 0.35);
    cursor: none; outline: none; padding: 0; display: flex; align-items: center; justify-content: center; transition: transform 0.12s ease-out, border-color 0.12s; }
  .card svg { width: 5vw; height: 5vw; opacity: 0; transition: opacity 0.1s 0.12s; stroke-linecap: round; stroke-linejoin: round; }
  #cards { perspective: 60vw; }
  .card.up, .card.done { animation: flip 0.28s ease-out; }
  .card.done { animation: flip 0.28s ease-out, found 0.5s 0.1s ease-out; }
  @keyframes flip { from { transform: rotateY(90deg); } to { transform: rotateY(0); } }
  @keyframes found { 30% { transform: scale(1.12); } }
  .card.up svg, .card.done svg { opacity: 1; }
  .card.up { background: #0E1220; }
  .card.done { background: #0E1220; border-color: transparent; opacity: 0.45; }
  .card:focus { transform: scale(1.06); border-color: var(--who, var(--paper)); box-shadow: 0 0 0 0.14vw var(--who, var(--paper)), 0 0.8vw 1.4vw rgba(0, 0, 0, 0.5); }
`;
document.head.append(style);

function start() {
  const deck = [...SHAPES.keys(), ...SHAPES.keys()].sort(() => Math.random() - 0.5);
  open = []; moves = 0; found = 0; busy = false;
  two = phones > 1; turnOf = 1; won = [0, 0];
  tell();
  cards = deck.map((shape) => {
    const b = document.createElement('button');
    b.className = 'card';
    b.shape = shape;
    const colour = COLOUR[SHAPES[shape][0]];
    b.innerHTML = `<svg viewBox="0 0 48 48" fill="${colour}" stroke="${colour}" stroke-width="0">${SHAPES[shape][1]}</svg>`;
    b.addEventListener('click', () => { if (!two || turnOf === 1) turn(b); });
    b.addEventListener('mouseenter', () => { if (!two || turnOf === 1) b.focus(); });
    return b;
  });
  field.replaceChildren(...cards);
  cards[0].focus();
}

function turn(card) {
  if (busy || card.classList.contains('up') || card.classList.contains('done')) return;
  card.classList.add('up');
  beep(420, 40, 'triangle');
  open.push(card);
  if (open.length < 2) return;
  moves++;
  const [a, b] = open;
  open = [];
  if (a.shape === b.shape) {
    a.classList.replace('up', 'done'); b.classList.replace('up', 'done');
    won[turnOf - 1]++;
    tune([660, 880]);
    tell();
    if (++found === SHAPES.length) {
      if (two) {
        const title = won[0] === won[1] ? 'A draw' : 'Player ' + (won[0] > won[1] ? 1 : 2) + ' wins';
        return setTimeout(() => showPanel(title, won[0] + ' pairs to ' + won[1] + '.', start), 600);
      }
      const before = +localStorage.getItem('best-pairs') || 0;
      if (!before || moves < before) localStorage.setItem('best-pairs', moves);
      say('best', +localStorage.getItem('best-pairs'));
      setTimeout(() => showPanel('All found', 'It took you ' + moves + ' moves.', start), 600);
    }
  } else {
    busy = true;   // a moment to look at the two before they turn back
    setTimeout(() => {
      a.classList.remove('up'); b.classList.remove('up');
      busy = false;
      if (two) turnOf = 3 - turnOf;
      tell();
    }, 800);
  }
}

// the score, and in a game for two whose turn it is: the frame round the card takes that player's colour
function tell() {
  document.getElementById('moves').previousSibling.textContent = two ? 'Player ' + turnOf + ' to turn' : 'Moves';
  say('moves', two ? won[0] + ' : ' + won[1] : moves);
  field.style.setProperty('--who', two ? (turnOf === 1 ? COLOUR.elec : COLOUR.mech) : COLOUR.paper);
}

// moving along the cards, for whichever player it comes from
function move(key) {
  const i = cards.indexOf(document.activeElement);
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ACROSS, ArrowUp: -ACROSS }[key];
  if (!by) return false;
  const to = (i < 0 ? 0 : i) + by;
  if (to >= 0 && to < cards.length) cards[to].focus();
  return true;
}

// the second phone takes its turns with the same card frame
onGuest((m) => {
  if (!two || turnOf !== 2 || !cards) return;
  if (m.type === 'key' && m.key === 'Enter' || m.type === 'click') { if (cards.includes(document.activeElement)) turn(document.activeElement); }
  else if (m.type === 'key') move(m.key);
});

window.addEventListener('keydown', (e) => {
  if (!panel.hidden || !cards) return;
  if (two && turnOf !== 1) { e.preventDefault(); return; }
  if (e.key === 'Enter') return;
  if (move(e.key)) e.preventDefault();
}, true);

say('best', +localStorage.getItem('best-pairs') || 0);
showPanel('Pairs', document.getElementById('panel-text').textContent, start);
