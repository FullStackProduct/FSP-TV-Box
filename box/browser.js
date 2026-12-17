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
  // The browser's own pop-ups (save this password, translate this page, allow
  // notifications) sit outside the page, where the phone's pointer cannot reach
  // them. They are switched off in the profile's settings before it starts.
  static quiet(profile) {
    const file = path.join(profile, 'Default', 'Preferences');
    let prefs = {};
    try { prefs = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* a new profile */ }
    const set = (keys, value) => {
      let at = prefs;
      for (const k of keys.slice(0, -1)) { if (typeof at[k] !== 'object' || at[k] === null) at[k] = {}; at = at[k]; }
      at[keys[keys.length - 1]] = value;
    };
    set(['credentials_enable_service'], false);
    set(['credentials_enable_autosignin'], false);
    set(['profile', 'password_manager_enabled'], false);
    set(['profile', 'password_manager_leak_detection'], false);
    set(['autofill', 'profile_enabled'], false);
    set(['autofill', 'credit_card_enabled'], false);
    set(['translate', 'enabled'], false);
    set(['profile', 'default_content_setting_values', 'notifications'], 2);   // 2 is "block", so sites cannot ask
    set(['profile', 'default_content_setting_values', 'geolocation'], 2);
    set(['profile', 'exit_type'], 'Normal');   // no "restore pages?" after the power was pulled
    set(['profile', 'exited_cleanly'], true);
    set(['session', 'restore_on_startup'], 5);   // start empty, not with the pages of last time
    set(['browser', 'check_default_browser'], false);
    set(['brave', 'p3a', 'enabled'], false);
    set(['brave', 'wallet', 'show_wallet_icon_on_toolbar'], false);
    set(['brave', 'rewards', 'show_brave_rewards_button_in_location_bar'], false);
    set(['brave', 'web_view_rounded_corners'], false);   // no frame around the page
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(prefs));

    // Brave keeps its notice about usage statistics, and the statistics themselves, with the browser's own state
    const stateFile = path.join(profile, 'Local State');
    let state = {};
    try { state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch (e) { /* a new profile */ }
    state.brave = state.brave || {};
    state.brave.p3a = { ...(state.brave.p3a || {}), enabled: false, notice_acknowledged: true };
    state.brave.stats = { ...(state.brave.stats || {}), reporting_enabled: false };
    fs.writeFileSync(stateFile, JSON.stringify(state));
  }

  // A browser left from an earlier run still owns the profile: a new one would only
  // hand over to it and exit. On Linux the browser moves itself out of the service
  // that started it, so it can outlive a restart. It is asked to close first.
  static async quitOld(port) {
    const version = () => fetch('http://127.0.0.1:' + port + '/json/version').then((r) => r.json());
    let old;
    try { old = await version(); } catch (e) { return; }
    await new Promise((resolve) => {
      const ws = new WebSocket(old.webSocketDebuggerUrl);
      ws.addEventListener('open', () => ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })));
      ws.addEventListener('close', resolve);
      ws.addEventListener('error', resolve);
      setTimeout(resolve, 5000);
    });
    for (let i = 0; i < 50; i++) {
      try { await version(); } catch (e) { break; }
      await sleep(200);
    }
    await sleep(800);   // time to let go of the profile
  }

  launch({ exe, profile, kiosk, size }) {
    fs.mkdirSync(profile, { recursive: true });
    Browser.quiet(profile);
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
      '--disable-save-password-bubble',
      '--disable-translate',
      '--disable-notifications',
      '--deny-permission-prompts',
      '--hide-crash-restore-bubble',
      '--disable-search-engine-choice-screen',
      '--disable-features=Translate,TranslateUI,PasswordLeakDetection,AutofillServerCommunication,MediaRouter,GlobalMediaControls,BraveRewards,BraveWallet,BraveWebViewRoundedCorners',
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
    // the box shows one page. Any other one, restored or opened by a site, is closed.
    try {
      const list = await (await fetch('http://127.0.0.1:' + this.port + '/json/list')).json();
      for (const t of list) {
        if (t.type === 'page' && t.id !== target.id) await fetch('http://127.0.0.1:' + this.port + '/json/close/' + t.id).catch(() => {});
      }
    } catch (e) { /* nothing else open */ }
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
    if (this.socket) this.fire('Browser.close');   // reaches it even where killing the process would not
    if (this.process) this.process.kill();
  }
}

module.exports = { Browser, defaultProfile: path.join(__dirname, '..', '.local', 'profile') };
