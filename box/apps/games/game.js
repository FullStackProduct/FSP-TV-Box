// What every game here shares: a canvas drawn on a 1600 by 800 grid whatever the
// screen is, the panel before and after a round, the score in the corner, and the
// way out. Back on the phone leaves the game.

const W = 1600, H = 800;
const COLOUR = { ink: '#0E1220', ink2: '#1B2236', line: '#2A3350', paper: '#F5F1E8', grey: '#8A93A6', mech: '#FF5A1F', elec: '#14C8A0', code: '#2F80FF', spark: '#FFC533' };

const canvas = document.querySelector('canvas');
const ctx = canvas ? canvas.getContext('2d') : null;
if (canvas) { canvas.width = W; canvas.height = H; }

const panel = document.getElementById('panel');
const say = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };

// Shows the panel. The game starts again when OK is pressed or the panel is clicked.
let onGo = null;
function showPanel(title, text, go) {
  say('panel-title', title);
  say('panel-text', text);
  onGo = go;
  panel.hidden = false;
}
function go() {
  if (panel.hidden || !onGo) return;
  panel.hidden = true;
  const start = onGo;
  onGo = null;
  start();
}
window.addEventListener('click', (e) => { if (!panel.hidden) { e.stopPropagation(); go(); } }, true);

// where the pointer is, on the game's own grid; null until it has moved
const pointer = { x: null, y: null };
window.addEventListener('mousemove', (e) => {
  const r = (canvas || document.querySelector('.field')).getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * W;
  pointer.y = ((e.clientY - r.top) / r.height) * H;
});

const leave = () => { location.href = './'; };
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); leave(); }
  else if ((e.key === 'Enter' || e.key === ' ') && !panel.hidden) { e.preventDefault(); e.stopImmediatePropagation(); go(); }
}, true);

// the best score of each game is kept on the box
const best = (name, score) => {
  const key = 'best-' + name;
  const before = +localStorage.getItem(key) || 0;
  if (score > before) localStorage.setItem(key, score);
  return Math.max(before, score || 0);
};

// calls step(seconds since the last call) for every frame, until stop() is called
function loop(step) {
  let last = performance.now(), on = true;
  const frame = (now) => {
    if (!on) return;
    step(Math.min(0.05, (now - last) / 1000));
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => { on = false; };
}

const roundRect = (x, y, w, h, r, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
const disc = (x, y, r, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
