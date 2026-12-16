// Starts the browser that shows everything on the TV, and talks to it over its
// remote debugging channel. The channel only listens on the box itself.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const CANDIDATES = [
  process.env.TVBOX_BROWSER,
  '/usr/bin/brave-browser',
  '/usr/bin/brave',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
  'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
  'C:/Program Files (x86)/BraveSoftware/Brave-Browser/Application/brave.exe',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Browser {
  constructor({ port }) {
    this.port = port;
    this.socket = null;
    this.nextId = 1;
    this.waiting = new Map();
    this.handlers = new Map();
    this.process = null;
  }

  static find() {
    return CANDIDATES.find((p) => fs.existsSync(p));
  }

  // kiosk: fill the screen with no window frame. size: "1920x1080" opens a plain window instead.
  launch({ exe, profile, kiosk, size }) {
    fs.mkdirSync(profile, { recursive: true });
    const args = [
      '--remote-debugging-port=' + this.port,
      '--user-data-dir=' + profile,
      '--no-first-run',
      '--no-default-browser-check',
      '--noerrdialogs',
      '--disable-session-crashed-bubble',
      '--disable-infobars',
      '--autoplay-policy=no-user-gesture-required',
      '--overscroll-history-navigation=0',
      '--password-store=basic',   // or Linux asks for a keyring password over the home screen
    ];
    if (kiosk) args.push('--kiosk', 'about:blank');
    else {
      const [w, h] = (size || '1920x1080').split('x').map(Number);
      args.push('--window-size=' + w + ',' + h, '--window-position=40,40', '--app=about:blank');
    }
    this.process = spawn(exe, args, { stdio: 'ignore', detached: false });
    this.process.on('exit', () => { this.process = null; this.emit('exit'); });
  }

  async connect() {
    let target;
    for (let i = 0; i < 100 && !target; i++) {
      try {
        const list = await (await fetch('http://127.0.0.1:' + this.port + '/json/list')).json();
        target = list.find((t) => t.type === 'page');
      } catch (e) { /* not up yet */ }
      if (!target) await sleep(200);
    }
    if (!target) throw new Error('The browser did not start its control channel on port ' + this.port);
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', () => reject(new Error('Could not connect to the browser')));
      ws.addEventListener('close', () => { this.socket = null; this.emit('close'); });
      ws.addEventListener('message', (e) => this.receive(JSON.parse(e.data)));
      this.socket = ws;
    });
  }

  receive(msg) {
    if (msg.id) {
      const w = this.waiting.get(msg.id);
      if (!w) return;
      this.waiting.delete(msg.id);
      if (msg.error) w.reject(new Error(msg.error.message)); else w.resolve(msg.result);
    } else if (msg.method) this.emit(msg.method, msg.params);
  }

  send(method, params = {}) {
    if (!this.socket) return Promise.reject(new Error('Browser is not connected'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  // For input that is sent many times a second: nobody waits for the answer.
  fire(method, params = {}) {
    this.send(method, params).catch(() => {});
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    return r.result ? r.result.value : undefined;
  }

  on(name, fn) {
    if (!this.handlers.has(name)) this.handlers.set(name, []);
    this.handlers.get(name).push(fn);
  }

  emit(name, params) {
    for (const fn of this.handlers.get(name) || []) fn(params);
  }

  close() {
    if (this.process) this.process.kill();
  }
}

module.exports = { Browser, defaultProfile: path.join(__dirname, '..', '.local', 'profile') };
