// A VPN for everything the box sends and fetches. Two ways are supported:
//
//   NordVPN     through its own command line program (nordvpn), which is logged
//               in once with an access token from the Nord account
//   WireGuard   through wg-quick and a .conf file from any provider, put in
//               .local/vpn/. wg-quick needs root, so it is run with "sudo -n",
//               which has to be allowed for it without a password
//
// On a machine with neither, such as a PC running the simulation, nothing on the
// network is changed: the state is only kept here so the setup menu can be tried.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const SAMPLE = ['Australia', 'Germany', 'Japan', 'Netherlands', 'Singapore', 'Sweden', 'United Kingdom', 'United States'];
const clean = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '').replace(/[\r-]*[|/\\-]\r/g, '').trim();   // nordvpn draws a spinner

function run(cmd, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout }, (err, out, errOut) => (err ? reject(new Error(clean(errOut || out || err.message))) : resolve(clean(out))));
  });
}
const has = (cmd) => run(cmd, ['--version'], 4000).then(() => true, () => false);

class Vpn {
  constructor(local) {
    this.dir = path.join(local, 'vpn');
    this.file = path.join(local, 'vpn.json');
    this.nord = false; this.wg = false;
    this.want = { provider: '', place: '', on: false };
    try { Object.assign(this.want, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch (e) { /* never set up */ }
    this.now = { on: false, place: '', ip: '', signedIn: false, places: [], busy: false, error: '' };
    this.ready = this.find();
  }

  async find() {
    [this.nord, this.wg] = await Promise.all([has('nordvpn'), process.platform === 'linux' ? run('wg-quick', ['--help'], 4000).then(() => true, (e) => /usage/i.test(e.message)) : false]);
    if (!this.providers().some((p) => p.id === this.want.provider)) this.want.provider = this.providers()[0].id;
    await this.check();
    // back on after a restart, if it was on before
    if (this.want.on && !this.now.on) await this.set(true);
  }

  get real() { return this.nord || this.wg; }
  configs() {
    try { return fs.readdirSync(this.dir).filter((f) => /^[\w-]{1,15}\.conf$/.test(f)).map((f) => f.slice(0, -5)).sort(); } catch (e) { return []; }
  }
  providers() {
    const list = [];
    if (this.nord) list.push({ id: 'nordvpn', name: 'NordVPN' });
    if (this.wg) list.push({ id: 'wireguard', name: 'WireGuard file' });
    if (!list.length) list.push({ id: 'nordvpn', name: 'NordVPN' }, { id: 'wireguard', name: 'WireGuard file' });   // to try the menu
    return list;
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.want));
  }

  // what the setup menu shows
  status() {
    return {
      real: this.real, provider: this.want.provider, providers: this.providers(),
      on: this.now.on, place: this.now.place || this.want.place, ip: this.now.ip,
      signedIn: this.now.signedIn, places: this.now.places, busy: this.now.busy, error: this.now.error,
      folder: this.dir,
    };
  }

  async check() {
    const p = this.want.provider;
    if (!this.real) {
      this.now.signedIn = p !== 'nordvpn' || !!this.pretendSignedIn;
      this.now.places = p === 'nordvpn' ? SAMPLE : ['home', 'travel'];
      return;
    }
    if (p === 'nordvpn') {
      this.now.signedIn = await run('nordvpn', ['account'], 10000).then((out) => !/not logged in/i.test(out), () => false);
      if (this.now.signedIn && !this.now.places.length) {
        this.now.places = await run('nordvpn', ['countries'], 10000).then((out) => out.split(/[\s,]+/).filter((w) => /^[A-Z][A-Za-z_]+$/.test(w)).map((w) => w.replace(/_/g, ' ')).sort(), () => []);
      }
      const out = await run('nordvpn', ['status'], 10000).catch(() => '');
      this.now.on = /Status:\s*Connected/i.test(out);
      this.now.place = this.now.on ? ((/Country:\s*(.+)/i.exec(out) || [])[1] || '').trim() : '';
      this.now.ip = this.now.on ? ((/IP:\s*([0-9a-f.:]+)/i.exec(out) || [])[1] || '') : '';
    } else {
      this.now.signedIn = true;
      this.now.places = this.configs();
      const up = this.now.places.find((name) => Object.hasOwn(os.networkInterfaces(), name));
      this.now.on = !!up;
      this.now.place = up || '';
      this.now.ip = '';
    }
  }

  async work(job) {
    if (this.now.busy) return this.status();
    this.now.busy = true; this.now.error = '';
    try { await job(); } catch (e) { this.now.error = e.message.split('\n').pop().slice(0, 160); }
    this.now.busy = false;
    await this.check().catch(() => {});
    return this.status();
  }

  choose(provider) {
    return this.work(async () => {
      if (!this.providers().some((p) => p.id === provider) || provider === this.want.provider) return;
      if (this.now.on) await this.down();
      this.want = { provider, place: '', on: false };
      this.now.places = [];
      this.save();
    });
  }

  // NordVPN only: the token is handed to its program and not kept by the box
  signIn(token) {
    return this.work(async () => {
      if (this.want.provider !== 'nordvpn' || !/^[A-Za-z0-9]{20,120}$/.test(token)) throw new Error('That does not look like an access token');
      if (!this.real) { this.pretendSignedIn = true; return; }
      await run('nordvpn', ['login', '--token', token]);
    });
  }
  signOut() {
    return this.work(async () => {
      if (this.want.provider !== 'nordvpn') return;
      if (!this.real) { this.pretendSignedIn = false; this.now.on = false; }
      else await run('nordvpn', ['logout', '--persist-token']);
      this.want.on = false; this.save();
    });
  }

  place(name) {
    return this.work(async () => {
      // an empty name is NordVPN's own pick of the fastest server
      if (!(name === '' && this.want.provider === 'nordvpn') && !this.now.places.includes(name)) return;
      const was = this.now.on;
      if (was && this.want.provider === 'wireguard') await this.down();
      this.want.place = name; this.save();
      if (was) await this.up();
    });
  }

  set(on) {
    return this.work(async () => {
      if (on) await this.up(); else await this.down();
      this.want.on = !!on; this.save();
    });
  }

  async up() {
    const { provider } = this.want;
    const place = this.want.place || (provider === 'wireguard' ? this.now.places[0] : '');
    if (!this.real) {
      if (!this.now.signedIn) throw new Error('Sign in first');
      this.now.on = true; this.now.place = place || 'Fastest'; this.now.ip = '';
      return;
    }
    if (provider === 'nordvpn') {
      // the phone must still reach the box on the home network
      await run('nordvpn', ['set', 'lan-discovery', 'enable']).catch(() => {});
      await run('nordvpn', place ? ['connect', place.replace(/ /g, '_')] : ['connect'], 60000);
    } else {
      if (!place) throw new Error('No .conf file in ' + this.dir);
      await run('sudo', ['-n', 'wg-quick', 'up', path.join(this.dir, place + '.conf')]);
    }
  }

  async down() {
    if (!this.real) { this.now.on = false; this.now.ip = ''; return; }
    if (this.want.provider === 'nordvpn') await run('nordvpn', ['disconnect']);
    else if (this.now.place) await run('sudo', ['-n', 'wg-quick', 'down', path.join(this.dir, this.now.place + '.conf')]);
  }
}

module.exports = { Vpn };
