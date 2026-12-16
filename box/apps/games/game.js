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
  window.__tvboxNoPointer = false;
}
function go() {
  if (panel.hidden || !onGo) return;
  panel.hidden = true;
  window.__tvboxNoPointer = !window.KEEP_POINTER;   // while a round is on, the pointer steers without being drawn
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

// ---- more than one phone
// Player 1 plays with the ordinary arrows and pointer. What the other phones do
// arrives here with their player number: { player, type: 'key' | 'move' | 'click', ... }.
const guests = [];
const onGuest = (fn) => guests.push(fn);
window.__tvboxInput = (m) => {
  if (!panel.hidden) { if (m.type === 'click' || (m.type === 'key' && m.key === 'Enter')) go(); return; }
  for (const fn of guests) fn(m);
};
// pointer movement from a phone is in pixels of a screen 1920 wide; the field is 90% of that
const GUEST_SCALE = W / (1920 * 0.9);

// How many phones are connected. Games that two can play show it on their panel and
// decide when a round starts whether it is for one or for two.
let phones = 1;
async function countPhones() {
  try { phones = Math.max(1, (await (await fetch('/api/info')).json()).players.length); } catch (e) { /* keep the last count */ }
  const note = document.getElementById('two');
  if (note) note.textContent = phones > 1 ? 'Two phones connected: this round is for two players' : 'Connect a second phone to play against each other';
  return phones;
}
countPhones();
setInterval(countPhones, 2000);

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

// ---- sound: short tones made on the spot, so there are no files to load
let audio = null;
function beep(freq, ms = 70, type = 'square', loud = 0.05) {
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(loud, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + ms / 1000);
  } catch (e) { /* no sound, the game goes on */ }
}
const tune = (notes, gap = 90) => notes.forEach((f, i) => setTimeout(() => beep(f, gap * 1.6, 'triangle', 0.07), i * gap));

// ---- effects: bits that fly off when something is hit, and a shake of the whole field
const bits = [];
function burst(x, y, colour, count = 10, speed = 260) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
    bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.3, colour, size: 4 + Math.random() * 5 });
  }
}
let shaking = 0;
const shake = (amount) => { shaking = Math.max(shaking, amount); };

// Every game draws a frame between these two: the first clears and shakes, the second adds the flying bits.
function beginFrame(dt) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (shaking > 0.5) { ctx.translate((Math.random() - 0.5) * shaking, (Math.random() - 0.5) * shaking); shaking *= Math.pow(0.001, dt); } else shaking = 0;
}
function endFrame(dt) {
  for (let i = bits.length - 1; i >= 0; i--) {
    const b = bits[i];
    b.life -= dt;
    if (b.life <= 0) { bits.splice(i, 1); continue; }
    b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 500 * dt;
    ctx.globalAlpha = Math.min(1, b.life * 2.5);
    ctx.fillStyle = b.colour;
    ctx.fillRect(b.x - b.size / 2, b.y - b.size / 2, b.size, b.size);
  }
  ctx.globalAlpha = 1;
}
const glow = (colour, blur) => { ctx.shadowColor = colour; ctx.shadowBlur = blur; };
const noGlow = () => { ctx.shadowBlur = 0; };
const lerp = (a, b, t) => a + (b - a) * t;

const roundRect = (x, y, w, h, r, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); };
const disc = (x, y, r, colour) => { ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
