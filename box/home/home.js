// Home screen: a row of tiles. Works with the pointer and with the arrow keys.
// Until a phone is paired, a waiting screen with the pairing code covers it.

const tiles = document.getElementById('tiles');

async function load() {
  const apps = await (await fetch('/api/apps')).json();
  // apps next to each other with the same name share one tile, split into a choice for each
  const groups = [];
  for (const app of apps) {
    const last = groups[groups.length - 1];
    if (last && last[0].name === app.name) last.push(app); else groups.push([app]);
  }
  document.body.style.setProperty('--across', Math.min(Math.max(groups.length, 4), 6));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const open = (app) => fetch('/api/open?app=' + encodeURIComponent(app.id));
  tiles.replaceChildren(...groups.map((group) => {
    const app = group[0];
    const split = group.length > 1;
    const tile = el(split ? 'div' : 'button', split ? 'tile split' : 'tile');
    tile.style.setProperty('--c', app.colour);
    const top = el('div', 'top');
    const icon = el('img', 'icon'); icon.src = 'icons/' + app.icon; icon.alt = '';
    if (app.icon) top.append(icon);
    tile.append(top, el('b', '', app.name));
    if (!split) {
      tile.append(el('span', 'note', app.note || ''));
      tile.addEventListener('click', () => open(app));
      tile.addEventListener('mousemove', () => tile.focus());   // one selection, whether it came from the pointer or the arrows
      return tile;
    }
    const halves = el('div', 'halves');
    halves.append(...group.map((one) => {
      const half = el('button', 'half', one.note || one.name);
      half.addEventListener('click', (e) => { e.stopPropagation(); open(one); });
      half.addEventListener('mousemove', () => half.focus());
      return half;
    }));
    tile.append(halves);
    tile.addEventListener('mousemove', () => { if (!tile.contains(document.activeElement)) halves.firstChild.focus(); });
    tile.addEventListener('click', () => open(app));
    return tile;
  }));
  const first = tiles.querySelector('button');
  if (first) first.focus();
}

// Web addresses the people here saved: a row of small buttons under the apps.
// Drawn again only when the list changes, so the selection is not lost.
const links = document.getElementById('links');
let linksShown = '';
function showLinks(list) {
  const now = JSON.stringify(list || []);
  if (now === linksShown) return;
  linksShown = now;
  const had = links.contains(document.activeElement);
  links.hidden = !list || !list.length;
  links.replaceChildren(...(list || []).map((l) => {
    const b = document.createElement('button');
    b.className = 'link';
    b.style.setProperty('--c', l.colour);
    const letter = document.createElement('i'); letter.textContent = l.name.charAt(0).toUpperCase();
    const name = document.createElement('b'); name.textContent = l.name;
    b.append(letter, name);
    b.addEventListener('click', () => fetch('/api/open?app=link&page=' + encodeURIComponent(l.id)));
    b.addEventListener('mousemove', () => b.focus());
    return b;
  }));
  if (had) (links.querySelector('button') || tiles.querySelector('button')).focus();
}

// the guide: opened with the ? in the corner, closed by pressing anything
const help = document.getElementById('help');
const guide = document.getElementById('guide');
const showGuide = (on) => { guide.hidden = !on; if (!on) help.focus(); };
help.addEventListener('mousemove', () => help.focus());

// the gear beside it opens the setup menu
const setup = document.getElementById('setup');
setup.addEventListener('mousemove', () => setup.focus());
setup.addEventListener('click', (e) => { e.stopPropagation(); fetch('/api/open?app=setup'); });
help.addEventListener('click', (e) => { e.stopPropagation(); showGuide(true); });
guide.addEventListener('click', () => showGuide(false));

// arrow keys move to the nearest tile that way, Enter opens. Down from the tiles goes to the ? in the corner.
let lastTile = null;
document.addEventListener('keydown', (e) => {
  if (saverOn()) return;
  if (!guide.hidden) { e.preventDefault(); showGuide(false); return; }
  const all = [...tiles.querySelectorAll('button'), ...links.querySelectorAll('button')];
  if (document.activeElement === help || document.activeElement === setup) {
    const onHelp = document.activeElement === help;
    if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && !onHelp)) { e.preventDefault(); (lastTile || all[all.length - 1]).focus(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setup.focus(); }
    else if (e.key === 'ArrowRight' && !onHelp) { e.preventDefault(); help.focus(); }
    return;
  }
  const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
  if (!way) return;
  e.preventDefault();
  const from = all.includes(document.activeElement) ? document.activeElement : null;
  if (!from) { if (all[0]) all[0].focus(); return; }
  const middle = (b) => { const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [x, y] = middle(from);
  let next = null, nearest = Infinity;
  for (const b of all) {
    if (b === from) continue;
    const [bx, by] = middle(b);
    const along = (bx - x) * way[0] + (by - y) * way[1];
    const aside = Math.abs((bx - x) * way[1]) + Math.abs((by - y) * way[0]);
    if (along < 4 || aside > along * 2) continue;   // not that way
    if (along + aside * 2 < nearest) { nearest = along + aside * 2; next = b; }
  }
  if (next) next.focus();
  else if (e.key === 'ArrowDown') { lastTile = from; help.focus(); }
});

function clock() {
  const now = new Date();
  document.getElementById('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  document.getElementById('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  document.getElementById('saver-time').textContent = document.getElementById('time').textContent;
  document.getElementById('saver-date').textContent = document.getElementById('date').textContent;
}

// ---- weather

// Drawings for the sky, on a 48 by 48 grid. One cloud shape is shared.
const CLOUD = '<path class="cloud" d="M15 36h19a8 8 0 0 0 1.4-15.9A11 11 0 0 0 14.6 22.6 6.8 6.8 0 0 0 15 36z"/>';
const rays = (cx, cy, r1, r2, n = 8) => Array.from({ length: n }, (_, i) => {
  const a = (i * 2 * Math.PI) / n, x = Math.cos(a), y = Math.sin(a);
  return `<path class="sun" d="M${(cx + x * r1).toFixed(1)} ${(cy + y * r1).toFixed(1)}L${(cx + x * r2).toFixed(1)} ${(cy + y * r2).toFixed(1)}"/>`;
}).join('');
const SUN = '<circle class="sun" cx="24" cy="24" r="8"/>' + rays(24, 24, 13, 18);
const MOON = '<path class="moon" d="M31 9a15 15 0 1 0 9 26A13 13 0 0 1 31 9z"/>';
const SMALL_SUN = '<circle class="sun" cx="17" cy="15" r="5.5"/>' + rays(17, 15, 9, 12.5);
const SMALL_MOON = '<path class="moon" d="M20 6a9 9 0 1 0 6.5 14A8 8 0 0 1 20 6z"/>';
const drops = (xs, long) => xs.map((x) => `<path class="wet" d="M${x} 40l-${long ? 3 : 1.5} ${long ? 6 : 3}"/>`).join('');
const SKY = {
  clear: (day) => (day ? SUN : MOON),
  partly: (day) => (day ? SMALL_SUN : SMALL_MOON) + CLOUD,
  cloudy: () => '<path d="M30 14a7 7 0 0 1 12 6"/>' + CLOUD,
  fog: () => CLOUD.replace('36h19', '32h19').replace('0 0 0 15 36z', '0 0 0 15 32z') + '<path d="M10 38h28M14 43h20"/>',
  drizzle: () => `<g transform="translate(0 -5)">${CLOUD}</g>` + drops([19, 29], false),
  rain: () => `<g transform="translate(0 -5)">${CLOUD}</g>` + drops([17, 25, 33], true),
  snow: () => `<g transform="translate(0 -5)">${CLOUD}</g>` + [16, 24, 32].map((x, i) => `<circle class="moon" cx="${x}" cy="${i === 1 ? 43 : 39}" r="1.2"/>`).join(''),
  thunder: () => `<g transform="translate(0 -5)">${CLOUD}</g>` + '<path class="bolt" stroke-width="1.2" d="M26 33l-6 7h4.5l-2 6 6.5-8h-4.5z"/>',
};
// the numbers weather services use for the sky, and what they mean
function sky(code) {
  if (code === 0) return ['clear', 'Clear'];
  if (code === 1) return ['partly', 'Mostly clear'];
  if (code === 2) return ['partly', 'Partly cloudy'];
  if (code === 3) return ['cloudy', 'Cloudy'];
  if (code === 45 || code === 48) return ['fog', 'Fog'];
  if (code >= 51 && code <= 57) return ['drizzle', 'Drizzle'];
  if (code >= 61 && code <= 67) return ['rain', code >= 65 ? 'Heavy rain' : 'Rain'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['snow', 'Snow'];
  if (code >= 80 && code <= 82) return ['rain', 'Showers'];
  if (code >= 95) return ['thunder', 'Thunderstorm'];
  return ['cloudy', ''];
}
const skyIcon = (code, day = true) => `<svg viewBox="0 0 48 48">${SKY[sky(code)[0]](day)}</svg>`;

// small drawings for the facts, on a 24 by 24 grid
const FACT = {
  feels: '<path d="M10 14.5V5a2.5 2.5 0 0 1 5 0v9.5a4.5 4.5 0 1 1-5 0z"/><path class="sun" d="M12.5 17v-6"/>',
  humidity: '<path class="wet" d="M12 3.5c3.5 4.2 6 7.3 6 10.5a6 6 0 0 1-12 0c0-3.200 2.5-6.300 6-10.5z"/>',
  wind: '<path d="M3 9h10a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h6"/>',
  rain: '<path class="wet" d="M3 12a9 9 0 0 1 18 0z"/><path d="M12 12v7a2 2 0 0 0 4 0"/>',
  uv: '<circle class="sun" cx="12" cy="12" r="4"/>' + rays(12, 12, 7, 9.5),
  sun: '<path class="sun" d="M5 17a7 7 0 0 1 14 0"/><path d="M2 20h20"/><path class="sun" d="M12 3v4M4.5 8.5l2.5 2.5M19.5 8.5l-2.5 2.5"/>',
};
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const clockOf = (iso) => (iso || '').slice(11, 16);

async function weather() {
  const box = document.getElementById('weather');
  try {
    const w = await (await fetch('/api/weather')).json();
    if (!w.now) { box.hidden = true; return; }
    const fact = (icon, value, label) => `<div class="w-fact"><svg viewBox="0 0 24 24">${FACT[icon]}</svg><div><b>${value}</b><span class="label">${label}</span></div></div>`;
    const uv = Math.round(w.today.uv);
    const uvWord = uv >= 11 ? 'extreme' : uv >= 8 ? 'very high' : uv >= 6 ? 'high' : uv >= 3 ? 'moderate' : 'low';
    box.innerHTML = `
      <div class="w-now">
        ${skyIcon(w.now.code, w.now.day)}
        <div>
          <div class="w-temp">${Math.round(w.now.temp)}<sup>°C</sup></div>
          <div class="label" id="w-place"></div>
        </div>
      </div>
      <div class="w-facts">
        ${fact('feels', Math.round(w.now.feels) + '°', 'Feels like')}
        ${fact('humidity', Math.round(w.now.humidity) + '%', 'Humidity')}
        ${fact('wind', Math.round(w.now.wind) + ' km/h ' + COMPASS[Math.round(w.now.windFrom / 45) % 8], 'Wind')}
        ${fact('rain', Math.round(w.today.rainChance ?? 0) + '%', 'Rain today')}
        ${fact('uv', uv + ' ' + uvWord, 'UV')}
        ${fact('sun', clockOf(w.today.sunrise) + ' / ' + clockOf(w.today.sunset), 'Sun up / down')}
      </div>
      <div class="w-days">
        ${w.days.map((d) => `<div class="w-day"><span class="label">${new Date(d.date + 'T12:00').toLocaleDateString([], { weekday: 'short' })}</span>${skyIcon(d.code)}<b>${Math.round(d.high)}°<i>${Math.round(d.low)}°</i></b></div>`).join('')}
      </div>`;
    document.getElementById('w-place').textContent = w.place || '';
    box.hidden = false;
    $saverWeather.textContent = Math.round(w.now.temp) + '°  ' + sky(w.now.code)[1] + (w.place ? '  ·  ' + w.place : '');
  } catch (e) { /* try again next time */ }
}

// how the screen looks, as chosen on the phone
function look(s) {
  if (!s) return;
  const b = document.body;
  b.dataset.layout = s.layout;
  b.dataset.background = s.background;
  b.classList.toggle('no-brand', !s.branding);
  b.classList.toggle('no-clock', !s.clock);
  b.classList.toggle('no-weather', !s.weather);
  saverAfter = (s.screensaver ?? 5) * 60 * 1000;
}

// ---- screensaver

const saver = document.getElementById('saver');
const card = document.getElementById('saver-card');
const $saverWeather = document.getElementById('saver-weather');
const frames = [document.getElementById('photoA'), document.getElementById('photoB')];
let saverAfter = 5 * 60 * 1000;   // how long nothing may happen before it starts; 0 is never
let lastTouch = Date.now();
let saverTimer = 0;
const saverOn = () => !saver.hidden;

// the card fades out, moves somewhere else and fades in again
function moveCard() {
  card.classList.add('away');
  setTimeout(() => {
    const x = Math.random() * (innerWidth - card.offsetWidth - innerWidth * 0.1) + innerWidth * 0.05;
    const y = Math.random() * (innerHeight - card.offsetHeight - innerHeight * 0.16) + innerHeight * 0.08;
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    card.classList.remove('away');
  }, 1300);
}

async function startSaver() {
  let photos = [];
  try { photos = await (await fetch('/api/media/photos')).json(); } catch (e) { /* none */ }
  saver.classList.toggle('photos', photos.length > 0);
  saver.hidden = false;
  clock();
  if (photos.length) {
    photos.sort(() => Math.random() - 0.5);
    let n = 0;
    const next = () => {
      const front = frames[n % 2], back = frames[(n + 1) % 2];
      const url = '/media/file?path=' + encodeURIComponent(photos[n % photos.length]);
      const img = new Image();
      img.onload = () => { front.style.backgroundImage = `url("${url}")`; front.classList.add('on'); back.classList.remove('on'); };
      img.src = url;
      n++;
    };
    next();
    saverTimer = setInterval(next, 12000);
  } else {
    card.style.transform = `translate(${Math.round(innerWidth * 0.3)}px, ${Math.round(innerHeight * 0.38)}px)`;
    saverTimer = setInterval(moveCard, 40000);
  }
}

function stopSaver() {
  saver.hidden = true;
  clearInterval(saverTimer);
  frames.forEach((f) => { f.classList.remove('on'); f.style.backgroundImage = ''; });
  card.classList.remove('away');
  card.style.transform = '';
}

// Anything the phone does ends it, and that touch does nothing else.
for (const type of ['keydown', 'mousemove', 'mousedown', 'click', 'wheel']) {
  window.addEventListener(type, (e) => {
    lastTouch = Date.now();
    if (!saverOn()) return;
    stopSaver();
    e.stopPropagation();
    if (type !== 'mousemove') e.preventDefault();
  }, { capture: true, passive: false });
}
setInterval(() => {
  const quiet = document.getElementById('wait').hidden && document.getElementById('standby').hidden;
  if (!saverOn() && saverAfter && quiet && Date.now() - lastTouch > saverAfter) startSaver();
}, 5000);
if (location.hash === '#saver') startSaver();   // to look at it without waiting

// the Wi-Fi mark in the corner
function network(el, w) {
  el.hidden = false;
  el.className = el.className.replace(/ (s[123]|off)\b/g, '');
  let text;
  if (w.joining) { text = 'Joining ' + w.joining; el.classList.add('s1'); }
  else if (w.setup) { text = 'No Wi-Fi yet'; el.classList.add('off'); }
  else if (!w.on) { text = 'No network'; el.classList.add('off'); }
  else if (w.wired && !w.ssid) text = 'Cable';
  else { text = w.ssid || 'Connected'; el.classList.add(w.signal >= 60 || !w.real ? 's3' : w.signal >= 35 ? 's2' : 's1'); }
  el.lastElementChild.textContent = text;
}

// What the waiting screen says. With no network the box puts up its own, and the
// same code then takes the phone through choosing a Wi-Fi.
function waitingFor(i, w, reach) {
  const set = (id, html) => { const el = document.getElementById(id); if (el.innerHTML !== html) el.innerHTML = html; };
  const byHand = document.getElementById('byhand');
  byHand.className = 'by-hand';
  document.getElementById('wait-row').hidden = !reach || !!w.joining;
  if (w.joining) {
    set('wait-label', 'Wi-Fi setup');
    set('wait-title', 'Joining the network');
    byHand.replaceChildren('Connecting to ' + w.joining + '. This takes up to half a minute.');
  } else if (w.setup) {
    set('wait-label', 'Wi-Fi setup');
    set('wait-title', 'Connect this box to Wi-Fi');
    set('step1', 'Open the <b>FSP TV Box</b> app on your phone');
    set('step2', 'Tap <b>Scan the code on the TV</b> and point the camera here');
    set('step3', 'Choose your Wi-Fi on the phone and type its password');
    if (w.failed) { byHand.className = 'by-hand warn'; byHand.replaceChildren('Could not join ' + w.failed + '. Check the password and scan again.'); }
    else byHand.replaceChildren('The phone will ask to join ' + w.setup.ssid + ' for a moment. That is this box.');
  } else if (!reach) {
    set('wait-label', 'Starting');
    set('wait-title', 'Looking for a network');
    byHand.replaceChildren('If the box finds none, it will show a code here to set up Wi-Fi from your phone.');
  } else {
    set('wait-label', 'Waiting for a phone');
    set('wait-title', 'Pair your phone to start');
    set('step1', 'Put your phone on the same Wi-Fi as this box' + (w.ssid ? ': <b></b>' : ''));
    if (w.ssid) document.querySelector('#step1 b').textContent = w.ssid;
    set('step2', 'Open the <b>FSP TV Box</b> app');
    set('step3', 'Tap <b>Scan the code on the TV</b> and point the camera here');
    const code = document.createElement('em'); code.textContent = i.code;
    byHand.replaceChildren('No camera? Open https://' + i.addresses[0] + ':' + i.port + ' on the phone and type ', code);
  }
}

let lastRemotes = -1, hiddenShown = null;
async function info() {
  try {
    const i = await (await fetch('/api/info')).json();
    document.getElementById('name').textContent = i.name;
    look(i.settings);
    showLinks(i.links);
    // an app was hidden, shown again or moved from the phone: lay the tiles out again
    const put = (i.hidden || []).join() + '|' + ((i.order || {}).apps || []).join();
    if (hiddenShown !== null && put !== hiddenShown) load();
    hiddenShown = put;
    // with no real TV to switch off, the screen goes dark instead
    document.getElementById('standby').hidden = !(i.tv && !i.tv.real && i.tv.power === 'off');
    // No phone yet: the waiting screen with the code to scan covers the home screen.
    // The code is asked for again when the address or the code changes.
    const w = i.wifi || {};
    const waiting = !i.remotes && i.lan;
    const reach = i.addresses.length > 0;   // there is somewhere for a phone to find the box
    const key = waiting && reach ? i.addresses[0] + i.code + (w.setup ? w.setup.ssid : '') : '';
    const qr = document.getElementById('qr');
    if (key && qr.dataset.key !== key) { qr.dataset.key = key; qr.src = '/api/pair.svg?' + Date.now(); }
    network(document.getElementById('net'), w);
    network(document.getElementById('wait-net'), w);
    if (waiting) waitingFor(i, w, reach);
    const wait = document.getElementById('wait');
    if (wait.hidden !== !waiting) {
      wait.hidden = !waiting;
      if (!waiting && tiles.firstChild) tiles.firstChild.focus();
    }
    help.classList.toggle('on', i.remotes > 0);
    document.getElementById('vpn').hidden = !(i.vpn && i.vpn.on);
    document.getElementById('vpn-place').textContent = i.vpn && i.vpn.place ? 'VPN · ' + i.vpn.place : 'VPN';
    if (i.remotes !== lastRemotes) { lastRemotes = i.remotes; setTimeout(weather, 2500); }   // a phone may have brought a new place
  } catch (e) { /* service is restarting */ }
}

load();
clock(); setInterval(clock, 10000);
info(); setInterval(info, 1500);
weather(); setInterval(weather, 5 * 60 * 1000);
