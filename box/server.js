// The service on the box. It starts the browser, shows the home screen in it,
// and takes commands from the phone: move the pointer, click, type, open an app, go home.
//
//   node box/server.js --kiosk              the real thing: full screen, no window frame
//   node box/server.js --window 1920x1080   try it on a computer, in a normal window
//   add --lan to let a phone on the same Wi-Fi connect (asks for the code shown on the TV)
//
// The browser and a phone on a USB cable reach the service on this machine only
// (127.0.0.1). With --lan a second, encrypted port is opened to the local network.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { WebSocketServer } = require('ws');
const qrcode = require('qrcode-generator');
const { Weather } = require('./weather');
const { Tv } = require('./tv');
const { Media } = require('./media');
const { Vpn } = require('./vpn');
const { System } = require('./system');
const { Wifi } = require('./wifi');
const { BluetoothSetup } = require('./bluetooth');
const { Browser, defaultProfile } = require('./browser');

const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };

const PORT = +opt('port', process.env.TVBOX_PORT || 4500);
const LAN_PORT = PORT + 1;
const DEBUG_PORT = +opt('debug-port', 9340);
const ROOT = path.join(__dirname, '..');
const LOCAL = path.join(ROOT, '.local');
const HOME = 'http://127.0.0.1:' + PORT + '/home/';
let NAME = process.env.TVBOX_NAME || 'TV box';   // can be changed in the setup menu
const REF_WIDTH = 1920;   // the phone sends pointer movement as if the screen were this wide

const APPS = JSON.parse(fs.readFileSync(path.join(__dirname, 'apps.json'), 'utf8'));
// the setup menu is an app too, but it is opened from the gear on the home screen and has no tile
APPS.push({ id: 'setup', name: 'Setup', url: '/apps/setup/', input: 'arrows', hidden: true });
// apps and games somebody chose to hide from the phone: an app's id, or games/ and the game's page
const put = new Set();
// the order somebody gave the apps and the games from the phone; anything not in it keeps its place at the end
const order = { apps: [], games: [] };
const inOrder = (list, ids, key) => { const at = (x) => { const n = ids.indexOf(key(x)); return n < 0 ? ids.length + list.indexOf(x) : n; }; return [...list].sort((a, b) => at(a) - at(b)); };
const tiles = (all) => inOrder(APPS, order.apps, (a) => a.id).filter((a) => !a.hidden && (all || !put.has(a.id))).map(({ id, name, note, colour, input, icon }) => ({ id, name, note, colour, input, icon }));
const INJECT = fs.readFileSync(path.join(__dirname, 'inject.js'), 'utf8');

// The games are read from their own menu page, so a game added there is also
// offered on the phone: one button per game, with its page, colour, picture,
// name and a line about it.
const GAMES = [];
try {
  const menu = fs.readFileSync(path.join(__dirname, 'apps', 'games', 'index.html'), 'utf8');
  const button = /<button class="game" data-go="([\w-]+\.html)" style="--c: (#[0-9A-Fa-f]{3,8})">\s*(<svg[\s\S]*?<\/svg>)?\s*<b>([^<]*)<\/b><span>([^<]*)<\/span>/g;
  for (const m of menu.matchAll(button)) GAMES.push({ page: m[1], colour: m[2], svg: m[3] || '', name: m[4], note: m[5] });
} catch (e) { /* no games on this box */ }

// What the phone shows as shortcuts: every app on the home screen, every game,
// each with its picture as SVG text, and the web addresses the people here have
// saved. Read when asked, so it is never stale.
function shortcuts() {
  const picture = (file) => { try { return fs.readFileSync(path.join(__dirname, 'home', 'icons', path.basename(file || '')), 'utf8'); } catch (e) { return ''; } };
  const whole = (svg) => (svg && !svg.includes('xmlns=') ? svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"') : svg);
  return {
    t: 'shortcuts',
    apps: tiles(true).map((a) => ({ id: a.id, name: a.name, note: a.note, colour: a.colour, svg: whole(picture(a.icon)), hidden: put.has(a.id) })),
    games: inOrder(GAMES, order.games, (g) => g.page).map((g) => ({ ...g, svg: whole(g.svg), hidden: put.has('games/' + g.page) })),
    links,
  };
}

// A link sent from the phone is treated as an app of its own, steered with the pointer.
const LINK = { id: 'link', input: 'pointer' };
const currentApp = () => (state.app === LINK.id ? LINK : APPS.find((a) => a.id === state.app));

// Turns a swipe into arrow keys: one for each stretch of finger travel, the way the
// finger went. The phone sends where the page should go, the opposite of the finger.
function swipeKeys(acc, dx, dy, press) {
  if (Date.now() - acc.at > 400) { acc.x = 0; acc.y = 0; }   // a new swipe starts from nothing
  acc.at = Date.now();
  acc.x += dx; acc.y += dy;
  const along = Math.abs(acc.x) > Math.abs(acc.y) ? 'x' : 'y';
  while (Math.abs(acc[along]) >= SWIPE_STEP) {
    const forward = acc[along] > 0;
    press(along === 'x' ? (forward ? 'ArrowLeft' : 'ArrowRight') : (forward ? 'ArrowUp' : 'ArrowDown'));
    acc[along] -= forward ? SWIPE_STEP : -SWIPE_STEP;
    acc[along === 'x' ? 'y' : 'x'] = 0;
  }
}

// ---------------------------------------------------------------- the screen

const browser = new Browser({ port: DEBUG_PORT });
const state = { app: null, url: '', title: '', typing: false, media: false, screen: { w: 1920, h: 1080 } };
const pointer = { x: 960, y: 540, dx: 0, dy: 0, queued: false };
const wheel = { dx: 0, dy: 0, queued: false };
const swipe = { x: 0, y: 0, at: 0 };
const SWIPE_STEP = 220;   // how much swipe, in the phone's scroll units, moves the selection one step
let defaultAgent = '';

// keys the phone can send: name -> [key code, code name, text it types]
const KEYS = {
  ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'],
  Enter: [13, 'Enter', '\r'], Escape: [27, 'Escape'], Backspace: [8, 'Backspace'], Tab: [9, 'Tab'],
  ' ': [32, 'Space', ' '], MediaPlayPause: [179, 'MediaPlayPause'],
};

const screenApi = {
  async start() {
    await browser.connect();
    defaultAgent = (await browser.send('Browser.getVersion')).userAgent;
    await browser.send('Page.enable');
    await browser.send('Runtime.enable');
    await browser.send('Runtime.addBinding', { name: '__tvbox' });
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
    browser.on('Runtime.bindingCalled', (p) => {
      if (p.name !== '__tvbox') return;
      let data = {};
      try { data = JSON.parse(p.payload); } catch (e) { return; }
      if (typeof data.typing === 'boolean' && data.typing !== state.typing) { state.typing = data.typing; announce(); }
      // a film has started in an app that asks for films to fill the screen
      if (data.film && (currentApp() || {}).video === 'full') {
        browser.send('Runtime.evaluate', { expression: 'window.__tvboxFill && window.__tvboxFill()' }).catch(() => {});
      }
    });
    browser.on('Page.frameNavigated', (p) => {
      if (p.frame.parentId) return;
      state.url = p.frame.url;
      state.typing = false;
      if (state.url.startsWith(HOME)) state.app = null;
      announce();
    });
    browser.on('Page.loadEventFired', () => this.measure());
    await this.home();
  },

  async measure() {
    try {
      const v = await browser.evaluate('[innerWidth, innerHeight, document.title]');
      if (!v) return;
      state.screen = { w: v[0], h: v[1] };
      state.title = v[2];
      pointer.x = Math.min(pointer.x, state.screen.w - 1);
      pointer.y = Math.min(pointer.y, state.screen.h - 1);
      announce();
    } catch (e) { /* page is changing */ }
  },

  async home() {
    state.app = null;
    await browser.send('Emulation.setUserAgentOverride', { userAgent: defaultAgent });
    await browser.send('Page.navigate', { url: HOME });
  },

  // a web address sent from the phone
  async showLink(address) {
    let url;
    try { url = new URL(String(address)); } catch (e) { return false; }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (asleep || tv.power === 'off') await power('on');   // sending something to a TV that is off turns it on
    state.app = LINK.id;
    await browser.send('Emulation.setUserAgentOverride', { userAgent: defaultAgent });
    await browser.send('Page.navigate', { url: url.href });
    return true;
  },

  // page: one game, to go straight to it past the games menu
  async open(id, page) {
    if (id === LINK.id) {
      // one of the saved web addresses
      const link = links.find((l) => l.id === page);
      return link ? this.showLink(link.url) : false;
    }
    const app = APPS.find((a) => a.id === id);
    if (!app) return false;
    state.app = app.id;
    const url = id === 'games' && GAMES.some((g) => g.page === page) ? app.url + page : app.url;
    await browser.send('Emulation.setUserAgentOverride', { userAgent: app.userAgent || defaultAgent });
    await browser.send('Page.navigate', { url: url.startsWith('/') ? 'http://127.0.0.1:' + PORT + url : url });
    return true;
  },

  back() {
    const app = currentApp();
    // on the home screen there is nowhere to go back to: Escape closes the guide if it is open
    if (!app || app.input === 'arrows') this.key('Escape'); else browser.evaluate('history.back()').catch(() => {});
  },

  // Movement arrives in small steps, many times a second. Steps that arrive
  // before the last one was sent are added together.
  move(dx, dy) {
    pointer.dx += dx; pointer.dy += dy;
    if (pointer.queued) return;
    pointer.queued = true;
    setImmediate(() => {
      pointer.queued = false;
      const k = state.screen.w / REF_WIDTH;
      pointer.x = Math.max(0, Math.min(state.screen.w - 1, pointer.x + pointer.dx * k));
      pointer.y = Math.max(0, Math.min(state.screen.h - 1, pointer.y + pointer.dy * k));
      pointer.dx = pointer.dy = 0;
      this.show();
    });
  },

  show() {
    const x = Math.round(pointer.x), y = Math.round(pointer.y);
    browser.fire('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    browser.fire('Runtime.evaluate', { expression: 'window.__tvboxMove&&__tvboxMove(' + x + ',' + y + ')' });
    // the dot fades when the pointer is held still; the mouse is put away with it,
    // so nothing stays picked out under a pointer nobody can see. Not in a game,
    // where the pointer steers without being drawn.
    clearTimeout(pointer.idle);
    if (state.app !== 'games') pointer.idle = setTimeout(() => this.rest(), 4000);
  },

  // Put the pointer away: the dot goes, and the mouse leaves the page so that what
  // it was over is no longer picked out. It comes back where it was when it moves.
  rest() {
    clearTimeout(pointer.idle);
    browser.fire('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -1, y: -1 });
    browser.fire('Runtime.evaluate', { expression: 'window.__tvboxRest&&__tvboxRest()' });
  },

  click() {
    const at = { x: Math.round(pointer.x), y: Math.round(pointer.y), button: 'left', clickCount: 1 };
    browser.fire('Runtime.evaluate', { expression: 'window.__tvboxPress&&__tvboxPress(true)' });
    browser.fire('Input.dispatchMouseEvent', { type: 'mousePressed', ...at });
    browser.fire('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at });
    setTimeout(() => browser.fire('Runtime.evaluate', { expression: 'window.__tvboxPress&&__tvboxPress(false)' }), 110);
    this.show();
  },

  // A swipe on the phone. On pages steered with the pointer it scrolls. On the home
  // screen and in apps steered with arrows it moves the selection instead, one step
  // for each stretch of finger travel, the way the finger went.
  scroll(dx, dy) {
    const app = currentApp();
    if (!app || app.input === 'arrows') return swipeKeys(swipe, dx, dy, (key) => this.key(key));
    // many small steps arrive each second: add them up and send one wheel turn a frame
    wheel.dx += dx; wheel.dy += dy;
    if (wheel.queued) return;
    wheel.queued = true;
    setTimeout(() => {
      wheel.queued = false;
      const turn = { deltaX: wheel.dx, deltaY: wheel.dy };
      wheel.dx = 0; wheel.dy = 0;
      browser.fire('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(pointer.x), y: Math.round(pointer.y), ...turn });
    }, 16);
  },

  key(name) {
    let k = KEYS[name];
    if (!k && /^[a-z0-9]$/i.test(name)) k = [name.toUpperCase().charCodeAt(0), (/\d/.test(name) ? 'Digit' : 'Key') + name.toUpperCase(), name];
    if (!k) return;
    const base = { key: name, code: k[1], windowsVirtualKeyCode: k[0], nativeVirtualKeyCode: k[0] };
    browser.fire('Input.dispatchKeyEvent', { type: k[2] ? 'keyDown' : 'rawKeyDown', ...base, ...(k[2] ? { text: k[2] } : {}) });
    browser.fire('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  },

  text(s) {
    if (s) browser.fire('Input.insertText', { text: String(s).slice(0, 500) });
  },
};

// ---------------------------------------------------------------- phones

const clients = new Set();
const pairCode = String(crypto.randomInt(0, 10000)).padStart(4, '0');
const tokenFile = path.join(LOCAL, 'tokens.json');
const weather = new Weather(LOCAL);
const tv = new Tv();
const media = new Media({ extra: opt('media', process.env.TVBOX_MEDIA || ''), fallback: path.join(LOCAL, 'media') });
const vpn = new Vpn(LOCAL);
const system = new System({ root: ROOT, real: process.platform === 'linux' && flag('kiosk') });
const wifi = new Wifi({ real: process.platform === 'linux' && flag('kiosk') });
const bluetooth = new BluetoothSetup({ real: wifi.real });

// How loud the box is. A new box is at full volume and the TV's own volume does
// the rest: sound systems start much lower, which makes a quiet box.
const loud = { level: 100, muted: false };

// How the home screen looks. Changed from the phone, kept between restarts.
const settingsFile = path.join(LOCAL, 'settings.json');
const CHOICES = {
  layout: ['tiles', 'compact', 'list'],
  background: ['grid', 'plain', 'black', 'aurora'],
  branding: [true, false], clock: [true, false], weather: [true, false],
  pairing: [true, false],       // go back to the pairing screen when no phone is connected
  screensaver: [0, 2, 5, 15],   // minutes without a touch before it starts; 0 is never
};
const settings = { layout: 'tiles', background: 'grid', branding: true, clock: true, weather: true, screensaver: 5, pairing: true };
try {
  const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  for (const key of Object.keys(CHOICES)) if (CHOICES[key].includes(saved[key])) settings[key] = saved[key];
  if (typeof saved.name === 'string' && saved.name.trim()) NAME = saved.name.trim().slice(0, 24);
  if (typeof saved.volume === 'number') loud.level = Math.max(0, Math.min(100, Math.round(saved.volume)));
} catch (e) { /* the defaults */ }
const saveSettings = () => { fs.mkdirSync(LOCAL, { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, name: NAME, volume: loud.level })); };

function setSetting(key, value) {
  if (!Object.hasOwn(CHOICES, key) || !CHOICES[key].includes(value)) return;
  settings[key] = value;
  saveSettings();
  const msg = JSON.stringify({ t: 'settings', settings });
  for (const c of clients) if (c.ok && c.ws.readyState === 1) c.ws.send(msg);
}
let tokens = [];
try { tokens = JSON.parse(fs.readFileSync(tokenFile, 'utf8')); } catch (e) { /* none yet */ }

// ---------------------------------------------------------------- saved web addresses

// Shortcuts the people here made themselves: a name and a web address, opened in
// the browser like a link sent from the phone. They can be added and removed on
// the phone and in the setup menu, and both show the same list, kept on the box.
const linksFile = path.join(LOCAL, 'links.json');
const LINK_COLOURS = ['#14C8A0', '#2F80FF', '#FFC533', '#FF5A1F', '#B9A7FF'];
const MAX_LINKS = 12;
let links = [];
try {
  const saved = JSON.parse(fs.readFileSync(linksFile, 'utf8'));
  for (const l of Array.isArray(saved) ? saved : []) {
    const good = tidyLink(l.name, l.url);
    if (good && links.length < MAX_LINKS) links.push({ id: String(l.id || crypto.randomBytes(4).toString('hex')), ...good, colour: LINK_COLOURS[links.length % LINK_COLOURS.length] });
  }
} catch (e) { /* none yet */ }

// "abc.net.au/news" is enough: https is assumed. Only web pages, nothing else.
function tidyLink(name, address) {
  let text = String(address || '').trim().slice(0, 500);
  if (!text || /\s/.test(text)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = 'https://' + text;
  let url;
  try { url = new URL(text); } catch (e) { return null; }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname.includes('.')) return null;
  const host = url.hostname.replace(/^www\./, '');
  const given = typeof name === 'string' ? name.trim().slice(0, 24) : '';
  return { name: given || host.charAt(0).toUpperCase() + host.slice(1, 24), url: url.href, note: host };
}

// every phone hears when the shortcuts change, whoever changed them
function tellShortcuts() {
  const msg = JSON.stringify(shortcuts());
  for (const c of clients) if (c.ok && c.ws.readyState === 1) c.ws.send(msg);
}

function linksChanged() {
  links.forEach((l, n) => { l.colour = LINK_COLOURS[n % LINK_COLOURS.length]; });
  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(linksFile, JSON.stringify(links.map(({ id, name, url }) => ({ id, name, url }))));
  tellShortcuts();
}

// Hiding an app or a game takes it off the home screen, the games menu and the
// phone's list. It is still on the box and comes back when it is shown again.
const putFile = path.join(LOCAL, 'hidden.json');
const canHide = (key) => APPS.some((a) => !a.hidden && a.id === key) || GAMES.some((g) => 'games/' + g.page === key);
try { for (const key of JSON.parse(fs.readFileSync(putFile, 'utf8'))) if (canHide(key)) put.add(key); } catch (e) { /* nothing hidden */ }

// The order of the apps, the games or the saved web addresses, as a list of their
// ids (pages for the games). The home screen, the games menu and every phone follow it.
const orderFile = path.join(LOCAL, 'order.json');
try {
  const saved = JSON.parse(fs.readFileSync(orderFile, 'utf8'));
  for (const what of ['apps', 'games']) if (Array.isArray(saved[what])) order[what] = saved[what].filter((x) => typeof x === 'string').slice(0, 100);
} catch (e) { /* as they come */ }

function arrange(what, ids) {
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((x) => typeof x === 'string')) return;
  if (what === 'links') {
    links = inOrder(links, ids, (l) => l.id);
    return linksChanged();
  }
  if (what !== 'apps' && what !== 'games') return;
  order[what] = [...new Set(ids)];
  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(orderFile, JSON.stringify(order));
  tellShortcuts();
}

function hide(key, hidden) {
  if (!canHide(key) || put.has(key) === !!hidden) return;
  if (hidden) put.add(key); else put.delete(key);
  fs.mkdirSync(LOCAL, { recursive: true });
  fs.writeFileSync(putFile, JSON.stringify([...put]));
  tellShortcuts();
}

function addLink(name, address) {
  const good = tidyLink(name, address);
  if (!good || links.length >= MAX_LINKS) return false;
  const same = links.find((l) => l.url === good.url);
  if (same) same.name = good.name; else links.push({ id: crypto.randomBytes(4).toString('hex'), ...good });
  linksChanged();
  return true;
}

function removeLink(id) {
  const before = links.length;
  links = links.filter((l) => l.id !== id);
  if (links.length !== before) linksChanged();
}

// ---------------------------------------------------------------- the setup menu

// everything the setup menu shows, in one go
function setupInfo() {
  return {
    name: NAME, settings, choices: CHOICES,
    links, linksFull: links.length >= MAX_LINKS, hidden: put.size,
    system: system.info(media.roots().map((r) => r.dir)),
    network: { addresses: addresses(), lan: lanOn, port: LAN_PORT, wifi: wifi.view() },
    vpn: vpn.status(),
    phones: { paired: tokens.length, here: [...clients].filter((c) => c.ok && c.remote).length, code: pairCode, lan: lanOn },
    tv: { real: tv.real, power: tv.power, address: tv.address },
  };
}

// what the setup menu can change
async function setupDo(m) {
  switch (m.what) {
    case 'set': setSetting(m.key, m.value); break;
    case 'name':
      if (typeof m.name === 'string' && m.name.trim()) { NAME = m.name.trim().slice(0, 24); saveSettings(); }
      break;
    case 'forget':
      // every phone has to pair again; the ones connected now are dropped
      tokens = [];
      fs.mkdirSync(LOCAL, { recursive: true });
      fs.writeFileSync(tokenFile, '[]');
      for (const c of [...clients]) if (c.remote) c.ws.close();
      break;
    case 'tv': await power(m.power); break;
    case 'power': return { ...setupInfo(), done: await system.power(m.how) };
    case 'vpn-provider': await vpn.choose(m.provider); break;
    case 'vpn-sign-in': await vpn.signIn(String(m.token || '').trim()); break;
    case 'vpn-sign-out': await vpn.signOut(); break;
    case 'vpn-place': await vpn.place(m.place); break;
    case 'vpn': await vpn.set(!!m.on); break;
    case 'link-add': if (!addLink(m.name, m.url)) return { ...setupInfo(), refused: true }; break;
    case 'link-remove': removeLink(String(m.id)); break;
    case 'show-all': for (const key of [...put]) hide(key, false); break;
    case 'wifi-setup': await enterSetup(); break;
    case 'wifi-forget': await wifi.forget(); known = false; await enterSetup(); break;
  }
  return setupInfo();
}

// Off from the phone means the TV goes to standby and the box goes to sleep: the
// picture is switched off and the browser shows an empty page, so nothing is
// drawn or played. The service keeps listening, which is how the phone wakes it.
let asleep = false;
async function power(want) {
  if (want === 'toggle') want = asleep || tv.power === 'off' ? 'on' : 'off';
  if (want !== 'on' && want !== 'off') return;
  if (want === 'off') {
    asleep = true;
    announce();
    await tv.set('off').catch(() => {});
    await browser.send('Page.navigate', { url: HOME + 'asleep.html' }).catch(() => {});
    await system.screen(false);
  } else {
    const was = asleep;
    asleep = false;
    if (await system.screen(true)) await sleep(1500);   // the TV has to see the box again before it can be woken
    await tv.set('on').catch(() => {});
    if (was) await screenApi.home().catch(() => {});
  }
  announce();
}

const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const publicState = () => ({ t: 'state', tv: asleep ? 'off' : tv.power, asleep, app: state.app, url: state.url, title: state.title, typing: state.typing, media: state.media, screen: state.screen });
function announce() {
  const msg = JSON.stringify(publicState());
  for (const c of clients) if (c.ok && c.ws.readyState === 1) c.ws.send(msg);
}

// Each phone is a player: 1 for the first, 2 for the next, and so on. Everywhere
// but in the games all phones steer the same screen. In a game, player 1 keeps the
// arrows and the pointer, and what the others do is handed to the game with their
// number, so it can give each of them something of their own to move.
function seat(c) {
  if (c.player) return;
  const taken = new Set([...clients].map((o) => o.player));
  c.player = 1;
  while (taken.has(c.player)) c.player++;
  c.swipe = { x: 0, y: 0, at: 0 };
  players();
}
function players() {
  const count = [...clients].filter((c) => c.player).length;
  for (const c of clients) if (c.player && c.ws.readyState === 1) c.ws.send(JSON.stringify({ t: 'players', you: c.player, count }));
}
function leave(c) {
  clients.delete(c);
  if (c.player) players();
}
// The phone turns the volume up or down by steps, sets it, or mutes. Every phone
// hears the new level, and the page on the TV shows it for a moment.
let saveLoud = null;
// Winding a film back and forward. The phone sends how many seconds to move, many
// times a second while a finger turns its dial; the steps that arrive while one is
// being carried out are added up. The film or song is the one that is playing, or
// failing that the first one on the page. A live stream has no length and is left alone.
const PLAYER = "(() => { const all = [...document.querySelectorAll('video,audio')].filter((m) => m.duration > 0 && isFinite(m.duration)); return all.find((m) => !m.paused) || all[0] || null; })()";
let windBy = 0, windBusy = false;
async function seek(by, from) {
  windBy += Math.max(-900, Math.min(900, by));
  if (windBusy) return;
  windBusy = true;
  while (windBy !== 0) {
    const step = windBy;
    windBy = 0;
    const now = await browser.evaluate('(() => { const m = ' + PLAYER + '; if (!m) return null; m.currentTime = Math.max(0, Math.min(m.duration - 1, m.currentTime + (' + step + '))); return [m.currentTime, m.duration]; })()').catch(() => null);
    if (!now) break;
    say(from, { t: 'seek', at: Math.round(now[0]), of: Math.round(now[1]) });
    browser.fire('Runtime.evaluate', { expression: 'window.__tvboxSeek && window.__tvboxSeek(' + now[0] + ',' + now[1] + ')' });
  }
  windBy = 0;
  windBusy = false;
}

// whether there is something on the page that can be wound, looked at every two seconds
async function watchMedia() {
  const media = asleep ? false : !!(await browser.evaluate('!!' + PLAYER).catch(() => false));
  if (media !== state.media) { state.media = media; announce(); }
}

// The level is changed here at once, shown on the TV and told to the phones, and
// the sound itself follows: a finger dragging a slider sends many levels a second,
// and only the newest one is worth setting. The phone that sent a level is not told
// it back, or its slider would be pulled to where the finger was a moment ago.
let loudBusy = false, loudAgain = false;
async function applyLoud() {
  if (loudBusy) { loudAgain = true; return; }
  loudBusy = true;
  do {
    loudAgain = false;
    await system.setVolume({ level: loud.level, muted: loud.muted }).catch(() => {});
  } while (loudAgain);
  loudBusy = false;
}

async function setLoud(m, from) {
  const before = loud.level + ' ' + loud.muted;
  const level = typeof m.by === 'number' ? loud.level + Math.max(-20, Math.min(20, m.by)) : typeof m.level === 'number' ? m.level : null;
  if (level !== null) { loud.level = Math.max(0, Math.min(100, Math.round(level))); loud.muted = false; }   // turning it up or down also ends a mute
  if (m.mute === 'toggle') loud.muted = !loud.muted;
  else if (typeof m.mute === 'boolean') loud.muted = m.mute;
  if (loud.level + ' ' + loud.muted === before) return;
  const dragged = typeof m.level === 'number' && typeof m.by !== 'number' && m.mute === undefined;
  const msg = JSON.stringify({ t: 'volume', ...loud });
  for (const c of clients) if (c.ok && c.ws.readyState === 1 && !(dragged && c === from)) c.ws.send(msg);
  browser.fire('Runtime.evaluate', { expression: 'window.__tvboxVolume && window.__tvboxVolume(' + loud.level + ',' + loud.muted + ')' });
  clearTimeout(saveLoud);
  saveLoud = setTimeout(saveSettings, 1500);
  applyLoud();
}

const toGame = (player, what) => browser.fire('Runtime.evaluate', { expression: 'window.__tvboxInput && window.__tvboxInput(' + JSON.stringify({ player, ...what }) + ')' });

function welcome(c, token) {
  c.ok = true;
  seat(c);
  c.ws.send(JSON.stringify({ t: 'welcome', name: NAME, token, settings, volume: loud, player: c.player, apps: tiles(true), wifi: wifi.view() }));
  c.ws.send(JSON.stringify(publicState()));
}

function onMessage(c, raw) {
  let m;
  try { m = JSON.parse(raw); } catch (e) { return; }
  if (!m || typeof m.t !== 'string') return;

  if (m.t === 'hello') {
    if (c.ok) return welcome(c);
    // a phone that is let in also says which time zone it is in
    if (typeof m.token === 'string' && tokens.includes(m.token)) { system.region({ zone: m.zone }); return welcome(c, m.token); }
    if (typeof m.code === 'string' && m.code === pairCode) {
      const token = crypto.randomBytes(24).toString('hex');
      tokens = [...tokens, token].slice(-20);
      fs.mkdirSync(LOCAL, { recursive: true });
      fs.writeFileSync(tokenFile, JSON.stringify(tokens));
      system.region({ zone: m.zone });
      return welcome(c, token);
    }
    return c.ws.send(JSON.stringify({ t: 'denied' }));
  }
  if (!c.ok) return;
  // asleep, the box only listens for being woken and for questions about itself
  if (asleep && !['tv', 'show', 'ping', 'wifi', 'wifi-join', 'place', 'shortcuts'].includes(m.t)) return;

  const n = (v) => (Number.isFinite(v) ? Math.max(-4000, Math.min(4000, v)) : 0);
  seat(c);
  if (state.app === 'games' && c.player > 1) {
    switch (m.t) {
      case 'move': return toGame(c.player, { type: 'move', dx: n(m.dx), dy: n(m.dy) });
      case 'click': return toGame(c.player, { type: 'click' });
      case 'key': return typeof m.key === 'string' && toGame(c.player, { type: 'key', key: m.key.slice(0, 20) });
      case 'scroll': return swipeKeys(c.swipe, n(m.dx), n(m.dy), (key) => toGame(c.player, { type: 'key', key }));
      case 'text': return;
    }
  }
  switch (m.t) {
    case 'move': return screenApi.move(n(m.dx), n(m.dy));
    case 'click': return screenApi.click();
    case 'pointer': return m.on === false && screenApi.rest();
    case 'scroll': return screenApi.scroll(n(m.dx), n(m.dy));
    case 'key': return typeof m.key === 'string' && screenApi.key(m.key);
    case 'text': return typeof m.text === 'string' && screenApi.text(m.text);
    case 'home': return screenApi.home().catch(() => {});
    case 'back': return screenApi.back();
    case 'open': return typeof m.app === 'string' && screenApi.open(m.app, typeof m.page === 'string' ? m.page : '').catch(() => {});
    case 'shortcuts': return say(c, shortcuts());
    case 'link-add': return addLink(m.name, m.url) || say(c, { t: 'link-refused' });
    case 'link-remove': return removeLink(String(m.id));
    case 'order': return arrange(m.what, m.ids);
    case 'hide': return hide(typeof m.page === 'string' && m.page ? 'games/' + m.page : String(m.app), m.hidden !== false);
    case 'show': return typeof m.url === 'string' && screenApi.showLink(m.url).catch(() => {});
    case 'tv': return power(m.power);
    case 'set': return setSetting(m.key, m.value);
    case 'place': return weather.setPlace(m.lat, m.lon, m.name);
    case 'ping': return c.ws.send(JSON.stringify({ t: 'pong', n: m.n }));
    case 'volume': return setLoud(m, c).catch(() => {});
    case 'seek': return typeof m.by === 'number' && isFinite(m.by) && seek(m.by, c).catch(() => {});
    case 'wifi': return system.region(m).then(() => wifi.scan()).then((networks) => say(c, { t: 'wifi', status: wifi.view(), networks }), () => {});
    case 'wifi-join': return typeof m.ssid === 'string' && system.region(m).then(() => joinFrom(c, m.ssid, typeof m.password === 'string' ? m.password : ''));
  }
}

// ---------------------------------------------------------------- the box's network

const say = (c, m) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
let setupSince = 0;
let watching = false;
let known = null;   // does the box remember a Wi-Fi network from before

// Setup starts when the box has no network of its own. A phone that scans the
// code on the TV tells the box which Wi-Fi to use: over Bluetooth, or by joining
// the small network the box puts up for phones that cannot do that.
async function enterSetup() {
  const up = await wifi.startSetup();
  if (up) {
    setupSince = Date.now();
    bluetooth.start(up.key, overBluetooth);
    // the network the phones were on is gone, and the code to set up with is on the home screen
    for (const c of [...clients]) if (c.remote) { c.ws.terminate(); leave(c); }
    if (state.app !== null) await screenApi.home().catch(() => {});
  }
  return !!up;
}

// The messages a phone sends over Bluetooth are the Wi-Fi ones of the remote.
async function overBluetooth(m, reply) {
  // the phone says where it is, so the radio is on the right channels before it looks around
  if (m.t === 'wifi' || m.t === 'wifi-join') await system.region(m);
  if (m.t === 'wifi') return reply({ t: 'wifi', status: wifi.view(), networks: (await wifi.scan()).slice(0, 16) });
  if (m.t !== 'wifi-join' || typeof m.ssid !== 'string') return;
  reply({ t: 'wifi-joining', ssid: m.ssid, away: false });
  const r = await wifi.join(m.ssid, typeof m.password === 'string' ? m.password : '');
  if (!r.ok) setupSince = Date.now();
  reply({ t: 'wifi-result', ok: r.ok, error: r.error || '', ssid: m.ssid, addresses: r.ok ? addresses() : [], port: LAN_PORT });
}

async function watchNetwork() {
  if (watching || wifi.busy) return;
  watching = true;
  try {
    const now = await wifi.status();
    if (!now.real) return;
    // a box that knows a network gets time to find it; a new one goes straight to setup
    if (known === null) known = await wifi.known();
    if (!now.on && !wifi.setup && Date.now() - started > (known ? 25000 : 3000)) await enterSetup();
    else if (!wifi.setup && bluetooth.on && Date.now() - bluetooth.used > 15000) bluetooth.stop();
    else if (wifi.setup && Date.now() - setupSince > 4 * 60 * 1000 && Date.now() - bluetooth.used > 60000 && ![...clients].some((c) => c.ok && c.remote)) {
      // nobody came: step aside for a moment so a network the box already knows can be joined again
      const again = wifi.setup;
      await wifi.stopSetup();
      await sleep(25000);
      if (!(await wifi.status()).on) await wifi.startSetup(again);
      setupSince = Date.now();
    }
  } catch (e) { console.error('Network check failed: ' + e.message); } finally { watching = false; }
}

// A phone has chosen a network. When it came in over the setup network, the box is
// about to drop off that network, so the phone is told first.
async function joinFrom(c, ssid, password) {
  const away = !!wifi.setup && wifi.real;
  say(c, { t: 'wifi-joining', ssid, away });
  if (away) await sleep(600);
  const r = await wifi.join(ssid, password);
  if (!r.ok && away) setupSince = Date.now();
  say(c, { t: 'wifi-result', ok: r.ok, error: r.error || '', ssid });
}

// ---------------------------------------------------------------- web server

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const FOLDERS = { '/home/': path.join(__dirname, 'home'), '/apps/': path.join(__dirname, 'apps'), '/remote/': path.join(ROOT, 'remote') };

// where a phone finds the box: on the home network, or on the box's own setup network
function addresses() {
  if (wifi.setup) return [wifi.setupAddress()];
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const json = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };

  if (url.pathname === '/') { res.writeHead(302, { Location: isLocal(req) && !/Mobile|Android/.test(req.headers['user-agent'] || '') ? '/home/' : '/remote/' }); return res.end(); }

  // a phone looking for boxes on the Wi-Fi asks this: it says a box is here and what it is called, nothing more
  if (url.pathname === '/who') return json(200, { tvbox: 1, name: NAME });

  if (url.pathname.startsWith('/api/')) {
    // the home screen asks these; nothing outside the box may
    if (!isLocal(req)) return json(403, { error: 'only from the box itself' });
    if (url.pathname === '/api/apps') return json(200, tiles());
    if (url.pathname === '/api/info') return json(200, { name: NAME, settings, hidden: [...put].sort(), order, links: links.map(({ id, name, note, colour }) => ({ id, name, note, colour })), tv: { power: tv.power, real: tv.real }, vpn: { on: vpn.now.on, place: vpn.now.place }, asleep, code: pairCode, lan: lanOn, port: LAN_PORT, addresses: addresses(), wifi: wifi.view(), remotes: [...clients].filter((c) => c.ok).length, players: [...clients].filter((c) => c.player).map((c) => c.player).sort() });
    if (url.pathname === '/api/setup') return json(200, setupInfo());
    if (url.pathname === '/api/setup/do') {
      // only the setup page itself may change things, not a website open in the same browser
      if (req.method !== 'POST' || req.headers['sec-fetch-site'] !== 'same-origin') return json(403, { error: 'only from the setup menu' });
      let body = '';
      req.on('data', (d) => { body += d; if (body.length > 4096) req.destroy(); });
      req.on('end', () => {
        let m;
        try { m = JSON.parse(body); } catch (e) { return json(400, { error: 'not understood' }); }
        setupDo(m || {}).then((info) => json(200, info), (e) => json(500, { error: e.message }));
      });
      return;
    }
    if (url.pathname === '/api/weather') return weather.get().then((w) => json(200, w), () => json(200, {}));
    if (url.pathname === '/api/home') return screenApi.home().then(() => json(200, { ok: true }), () => json(500, { ok: false }));
    if (url.pathname === '/api/media/list') { const l = media.list(url.searchParams.get('path')); return json(l ? 200 : 404, l || { error: 'not found' }); }
    if (url.pathname === '/api/media/photos') return json(200, media.photos());
    if (url.pathname === '/api/pair.svg') {
      if (!lanOn || !addresses().length) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(qrSvg(pairLink()));
    }
    if (url.pathname === '/api/open') return screenApi.open(url.searchParams.get('app'), url.searchParams.get('page') || '').then((ok) => json(ok ? 200 : 404, { ok }), () => json(500, { ok: false }));
    return json(404, { error: 'not found' });
  }

  // files from the drives go to the box's own screen only
  if (url.pathname === '/media/file') { if (!isLocal(req)) { res.writeHead(403); return res.end(); } return media.serve(req, res, url.searchParams.get('path')); }

  const prefix = Object.keys(FOLDERS).find((p) => url.pathname.startsWith(p));
  if (!prefix) { res.writeHead(404); return res.end('Not found'); }
  let rel = decodeURIComponent(url.pathname.slice(prefix.length));
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const file = path.join(FOLDERS[prefix], rel);
  if (!file.startsWith(FOLDERS[prefix] + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
function upgrade(req, socket, head) {
  if (new URL(req.url, 'http://x').pathname !== '/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    const c = { ws, ok: isLocal(req), remote: !isLocal(req), heard: Date.now() };
    clients.add(c);
    ws.on('pong', () => { c.heard = Date.now(); });
    ws.on('ping', () => { c.heard = Date.now(); });
    // one bad message must not stop the box
    ws.on('message', (raw) => { c.heard = Date.now(); try { onMessage(c, raw); } catch (e) { console.error('Message dropped: ' + e.message); } });
    ws.on('close', () => leave(c));
    ws.on('error', () => leave(c));
  });
}

// A phone that walks out of range, or a network that goes away, does not say
// goodbye. Every phone is asked for a sign of life now and then, and one that
// has been quiet for half a minute is taken as gone.
function checkPhones() {
  for (const c of [...clients]) {
    if (!c.remote) continue;
    if (Date.now() - c.heard > 30000) { c.ws.terminate(); leave(c); }
    else if (c.ws.readyState === 1) c.ws.ping();
  }
}

// With no phone connected nobody can steer the box, so it goes back to the home
// screen, which shows the code to pair with. It waits a minute, and leaves a film
// or music that is playing alone: a phone drops its connection when its own
// screen goes dark. Switched off under Phones in the setup menu.
let alone = 0;
async function backToPairing() {
  if ([...clients].some((c) => c.ok && c.remote)) { alone = 0; return; }
  if (!alone) alone = Date.now();
  if (!settings.pairing || asleep || state.app === null || Date.now() - alone < 60000) return;
  const playing = await browser.evaluate("[...document.querySelectorAll('video,audio')].some((m) => !m.paused && !m.ended && m.readyState > 2)").catch(() => false);
  if (playing) { alone = Date.now(); return; }
  await screenApi.home().catch(() => {});
}

// A certificate the box makes for itself, so the phone's browser will hand over
// its motion sensors. The phone shows a warning the first time.
function certificate() {
  const key = path.join(LOCAL, 'key.pem'), cert = path.join(LOCAL, 'cert.pem');
  if (!fs.existsSync(key) || !fs.existsSync(cert)) {
    fs.mkdirSync(LOCAL, { recursive: true });
    const tools = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
    const made = tools.some((tool) => {
      try { execFileSync(tool, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '825', '-subj', '/CN=tvbox'], { stdio: 'ignore' }); return true; } catch (e) { return false; }
    });
    if (!made) return null;
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

// set TVBOX_PAIR_PAGE to your own page, or to nothing for a code only the app understands
const PAIR_PAGE = process.env.TVBOX_PAIR_PAGE ?? 'https://www.fullstackproducts.com.au/tv';
let lanOn = false;
let fingerprint = '';

// What the QR code on the TV says: where the box is, the pairing code, and the
// fingerprint of the box's certificate so the app can be sure it is talking to this box.
function pairLink() {
  let details = 'h=' + addresses()[0] + '&p=' + LAN_PORT + '&c=' + pairCode + '&f=' + fingerprint + '&n=' + encodeURIComponent(NAME);
  // on the setup network the phone also needs to know which network to join first
  if (wifi.setup && wifi.real) details += '&s=' + encodeURIComponent(wifi.setup.ssid) + '&k=' + wifi.setup.key;
  // The code is a web link, so any phone's camera can do something with it: with the
  // app installed it opens the app, without it a page that offers the app or the
  // remote in the browser. The details come after the #, which a browser keeps to
  // itself and never sends to the website.
  return PAIR_PAGE ? PAIR_PAGE + '#' + details : 'tvbox://pair?' + details;
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), pad = 3;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + pad) + ' ' + (r + pad) + 'h1v1h-1z';
  const size = n + pad * 2;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges"><rect width="' + size + '" height="' + size + '" fill="#fff"/><path d="' + d + '" fill="#0E1220"/></svg>';
}

async function main() {
  const local = http.createServer(handle);
  local.on('upgrade', upgrade);
  await new Promise((resolve, reject) => { local.once('error', reject); local.listen(PORT, '127.0.0.1', resolve); });
  console.log('Service on http://127.0.0.1:' + PORT + ' (this machine only)');

  if (flag('lan')) {
    const tls = certificate();
    if (!tls) console.log('No openssl found, so the Wi-Fi port stays closed. Use a USB cable and "npm run phone".');
    else {
      const lan = https.createServer(tls, handle);
      lan.on('upgrade', upgrade);
      await new Promise((resolve, reject) => { lan.once('error', reject); lan.listen(LAN_PORT, '0.0.0.0', resolve); });
      lanOn = true;
      fingerprint = new crypto.X509Certificate(tls.cert).fingerprint256.replace(/:/g, '').toLowerCase();
      for (const a of addresses()) console.log('Phone on Wi-Fi: https://' + a + ':' + LAN_PORT + '/remote/   code ' + pairCode);
    }
  }

  if (!flag('no-browser')) {
    const exe = Browser.find();
    if (!exe) throw new Error('No Brave or Chromium found. Set TVBOX_BROWSER to the browser program.');
    await Browser.quitOld(DEBUG_PORT);
    browser.launch({ exe, profile: process.env.TVBOX_PROFILE || defaultProfile, kiosk: flag('kiosk'), size: opt('window', '1920x1080') });
    browser.on('exit', () => { console.log('Browser closed, stopping.'); process.exit(0); });
  }
  await screenApi.start();
  setInterval(() => screenApi.measure(), 5000).unref();
  setInterval(() => watchMedia().catch(() => {}), 2000).unref();
  await system.setVolume({ level: loud.level, muted: false }).catch(() => {});
  await wifi.tidy();
  if (flag('wifi-setup')) await enterSetup();   // to look at the setup screen without pulling the network
  watchNetwork();
  setInterval(watchNetwork, 5000).unref();
  setInterval(checkPhones, 10000).unref();
  setInterval(() => backToPairing().catch((e) => console.error('Back to pairing failed: ' + e.message)), 10000).unref();
  console.log('Home screen is up. Phone on USB: run "npm run phone".');
}

const stop = () => { browser.close(); bluetooth.stop(); wifi.stopSetup().finally(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
main().catch((e) => { console.error(e.message); browser.close(); process.exit(1); });
