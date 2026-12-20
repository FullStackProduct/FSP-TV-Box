// The phone remote as a web page. It stands in for the Android app: same messages,
// same behaviour, nothing to install. See docs/protocol.md for the messages.

const $ = (id) => document.getElementById(id);
const store = (k, v) => (v === undefined ? localStorage.getItem('tvbox.' + k) : localStorage.setItem('tvbox.' + k, v));

const settings = {
  speed: +(store('speed') || 1),
  flipx: store('flipx') === '1',
  flipy: store('flipy') === '1',
};
let mode = 'pointer';          // pointer: move a cursor. arrows: swipes are arrow keys.
let motion = false;            // move the cursor by turning the phone
let apps = [];
let ws = null, ready = false, retry = 500;
// the time zone the phone is in: the box sets its clock by it
const ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch (e) { return undefined; } })();

// ---------------------------------------------------------------- connection

function send(msg) {
  if (ws && ws.readyState === 1 && (ready || msg.t === 'hello')) ws.send(JSON.stringify(msg));
}

function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  // opened from the code on the TV, the pairing code is already in the address
  ws.onopen = () => { retry = 500; send({ t: 'hello', token: store('token') || undefined, code: (/[#&]c=(\d{4})/.exec(location.hash) || [])[1], zone: ZONE }); };
  ws.onclose = () => {
    ready = false;
    $('dot').classList.remove('on');
    $('where').textContent = 'Connecting';
    $('lag').textContent = '';
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 5000);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'denied') {
      store('token', '');
      $('pair').classList.remove('hidden');
      $('where').textContent = 'Not paired';
      if ($('code').value.length === 4) { $('pairnote').textContent = 'That code did not match. Try again.'; $('code').value = ''; }
    } else if (m.t === 'welcome') {
      ready = true;
      if (m.token) store('token', m.token);
      apps = m.apps || [];
      $('pair').classList.add('hidden');
      $('dot').classList.add('on');
      $('where').textContent = m.name;
      $('where').dataset.name = m.name;
    } else if (m.t === 'state') onState(m);
    else if (m.t === 'pong') $('lag').textContent = Math.round(performance.now() - m.n) + ' ms';
  };
}

$('code').addEventListener('input', () => {
  const v = $('code').value.replace(/\D/g, '');
  $('code').value = v;
  if (v.length === 4) send({ t: 'hello', code: v, zone: ZONE });
});

setInterval(() => send({ t: 'ping', n: performance.now() }), 2000);

let shownApp;
function onState(s) {
  const app = apps.find((a) => a.id === s.app);
  $('where').textContent = ($('where').dataset.name || 'TV box') + (app ? '  ·  ' + app.name : '');
  if (s.app !== shownApp) { shownApp = s.app; setMode(app && app.input === 'arrows' ? 'arrows' : 'pointer'); }
  showKeyboard(s.typing, false);
}

// ---------------------------------------------------------------- pointer movement

// Movement is collected and sent once per screen refresh.
let outX = 0, outY = 0, queued = false;
function move(dx, dy) {
  outX += settings.flipx ? -dx : dx;
  outY += settings.flipy ? -dy : dy;
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (outX || outY) send({ t: 'move', dx: +outX.toFixed(1), dy: +outY.toFixed(1) });
    outX = outY = 0;
  });
}

const buzz = (ms) => { if (navigator.vibrate) navigator.vibrate(ms); };

// ---------------------------------------------------------------- the pad

const pad = $('pad');
const fingers = new Map();
let tapOk = false, swipeX = 0, swipeY = 0;
const TOUCH_GAIN = 2.4;        // screen pixels (of 1920) per pixel of finger travel
const SWIPE_STEP = 46;         // finger travel for one arrow key

pad.addEventListener('pointerdown', (e) => {
  pad.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  tapOk = fingers.size === 1;
  swipeX = swipeY = 0;
  pad.classList.add('down');
  wake();
});

pad.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y;
  f.x = e.clientX; f.y = e.clientY;
  if (Math.hypot(f.x - f.x0, f.y - f.y0) > 10) tapOk = false;

  if (fingers.size >= 2) {                       // two fingers scroll
    send({ t: 'scroll', dx: Math.round(-dx * 1.6), dy: Math.round(-dy * 1.6) });
  } else if (mode === 'pointer') {
    move(dx * TOUCH_GAIN * settings.speed, dy * TOUCH_GAIN * settings.speed);
  } else {                                       // arrows: one key per step of travel
    swipeX += dx; swipeY += dy;
    while (Math.abs(swipeX) >= SWIPE_STEP) { key(swipeX > 0 ? 'ArrowRight' : 'ArrowLeft'); swipeX -= Math.sign(swipeX) * SWIPE_STEP; swipeY = 0; }
    while (Math.abs(swipeY) >= SWIPE_STEP) { key(swipeY > 0 ? 'ArrowDown' : 'ArrowUp'); swipeY -= Math.sign(swipeY) * SWIPE_STEP; swipeX = 0; }
  }
});

function lift(e) {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  fingers.delete(e.pointerId);
  if (fingers.size === 0) pad.classList.remove('down');
  if (tapOk && fingers.size === 0 && performance.now() - f.t0 < 280) {
    if (mode === 'pointer') send({ t: 'click' }); else send({ t: 'key', key: 'Enter' });
    buzz(8);
  }
  tapOk = false;
}
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', lift);

function key(name) { send({ t: 'key', key: name }); buzz(5); }

// ---------------------------------------------------------------- motion

// Turning the phone moves the cursor. Turning left and right is measured around
// "up" (found from gravity), so it works with the phone flat or tilted. A finger
// held on the pad pauses it, which is how you re-centre.
const MOTION_GAIN = 34;        // screen pixels (of 1920) per degree turned
const STILL = 0.7;             // degrees a second below which the phone counts as still
let grav = [0, 0, 9.8], lastT = 0, sensors = [], readings = 0;

function turned(wx, wy, wz, t) {          // rates in degrees a second, around the phone's x, y, z
  readings++;
  const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
  lastT = t;
  if (!motion || mode !== 'pointer' || fingers.size || !dt) return;
  const n = Math.hypot(grav[0], grav[1], grav[2]) || 1;
  let yaw = (wx * grav[0] + wy * grav[1] + wz * grav[2]) / n;
  let pitch = wx;
  if (Math.abs(yaw) < STILL) yaw = 0;
  if (Math.abs(pitch) < STILL) pitch = 0;
  if (yaw || pitch) move(-yaw * dt * MOTION_GAIN * settings.speed, -pitch * dt * MOTION_GAIN * settings.speed);
}
const gravity = (x, y, z) => { grav = [grav[0] * 0.9 + x * 0.1, grav[1] * 0.9 + y * 0.1, grav[2] * 0.9 + z * 0.1]; };

function onDeviceMotion(e) {
  const a = e.accelerationIncludingGravity, r = e.rotationRate;
  if (a && a.x !== null) gravity(a.x, a.y, a.z);
  if (r && r.alpha !== null) turned(r.alpha, r.beta, r.gamma, e.timeStamp);
}

async function startMotion() {
  lastT = 0;
  if ('Gyroscope' in window && 'Accelerometer' in window) {
    try {
      const gyro = new Gyroscope({ frequency: 60 });
      const acc = new Accelerometer({ frequency: 20 });
      gyro.addEventListener('reading', () => turned(gyro.x * 57.2958, gyro.y * 57.2958, gyro.z * 57.2958, performance.now()));
      acc.addEventListener('reading', () => gravity(acc.x, acc.y, acc.z));
      await new Promise((resolve, reject) => {
        gyro.addEventListener('activate', resolve, { once: true });
        gyro.addEventListener('error', (e) => reject(e.error), { once: true });
        setTimeout(() => reject(new Error('no answer')), 1200);   // some browsers block sensors without saying so
        gyro.start();
      });
      acc.start();
      sensors = [gyro, acc];
      return true;
    } catch (e) { try { sensors.forEach((s) => s.stop()); } catch (x) { /* never started */ } sensors = []; }
  }
  if (!('DeviceMotionEvent' in window)) return false;
  if (typeof DeviceMotionEvent.requestPermission === 'function') {
    try { if (await DeviceMotionEvent.requestPermission() !== 'granted') return false; } catch (e) { return false; }
  }
  window.addEventListener('devicemotion', onDeviceMotion);
  return true;
}

function stopMotion() {
  sensors.forEach((s) => s.stop());
  sensors = [];
  window.removeEventListener('devicemotion', onDeviceMotion);
}

$('motion').addEventListener('click', async () => {
  if (motion) { motion = false; stopMotion(); }
  else {
    $('motion').textContent = 'Starting';
    readings = 0;
    motion = await startMotion();
    // sensors that are switched on but stay silent are blocked by the browser
    if (motion) { await new Promise((r) => setTimeout(r, 900)); if (!readings) { motion = false; stopMotion(); } }
    $('motion').textContent = 'Motion';
    if (!motion) note(window.isSecureContext
      ? 'This browser is not giving the page its motion sensors. In Brave: tap the lion, then allow motion sensors for this site. Chrome allows them by default.'
      : 'Motion needs a secure connection. Use the https address or the USB cable.', 12000);
  }
  $('motion').classList.toggle('on', motion);
  hint();
  wake();
});

// ---------------------------------------------------------------- modes, keys, typing

function setMode(m) {
  mode = m;
  if (m === 'arrows') send({ t: 'pointer', on: false });
  $('mode-pointer').classList.toggle('on', m === 'pointer');
  $('mode-arrows').classList.toggle('on', m === 'arrows');
  hint();
}
$('mode-pointer').addEventListener('click', () => setMode('pointer'));
$('mode-arrows').addEventListener('click', () => setMode('arrows'));

let noteTimer = 0;
function note(text, ms = 5000) {
  $('padnote').textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(hint, ms);
}
function hint() {
  $('padnote').textContent = mode === 'arrows'
    ? 'Swipe to move. Tap to select.'
    : motion ? 'Turn the phone to point. Tap to click. Hold a finger down to re-centre. Two fingers scroll.'
      : 'Drag to point. Tap to click. Two fingers scroll.';
}

document.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => { send({ t: b.dataset.do }); buzz(8); }));
document.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => key(b.dataset.key)));

// Typing: the field mirrors what was typed. Each change is sent as the letters
// added and the backspaces needed, which also copes with word suggestions.
const text = $('text');
let sent = '', byHand = false;

function showKeyboard(on, hand) {
  if (hand) byHand = on;
  const show = on || byHand;
  $('type').classList.toggle('hidden', !show);
  $('keyboard').classList.toggle('on', show);
  if (show && document.activeElement !== text) text.focus({ preventScroll: true });
  if (!show) { text.blur(); text.value = ''; sent = ''; }
}
$('keyboard').addEventListener('click', () => showKeyboard($('type').classList.contains('hidden'), true));

text.addEventListener('input', () => {
  const now = text.value;
  let same = 0;
  while (same < sent.length && same < now.length && sent[same] === now[same]) same++;
  for (let i = sent.length; i > same; i--) send({ t: 'key', key: 'Backspace' });
  if (now.length > same) send({ t: 'text', text: now.slice(same) });
  sent = now;
});
text.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); send({ t: 'key', key: 'Enter' }); text.value = ''; sent = ''; }
  else if (e.key === 'Backspace' && text.value === '') send({ t: 'key', key: 'Backspace' });
});

// ---------------------------------------------------------------- settings

$('gear').addEventListener('click', () => $('settings').classList.toggle('hidden'));
$('speed').value = settings.speed;
$('flipx').checked = settings.flipx;
$('flipy').checked = settings.flipy;
$('speed').addEventListener('input', () => { settings.speed = +$('speed').value; store('speed', settings.speed); });
$('flipx').addEventListener('change', () => { settings.flipx = $('flipx').checked; store('flipx', settings.flipx ? '1' : '0'); });
$('flipy').addEventListener('change', () => { settings.flipy = $('flipy').checked; store('flipy', settings.flipy ? '1' : '0'); });

// keep the phone's screen on while the remote is open
let lock = null;
async function wake() {
  if (lock || !navigator.wakeLock) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch (e) { /* not allowed */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

hint();
connect();
