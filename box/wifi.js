// The box's own network connection: what it is on, which Wi-Fi networks it can
// see, joining one, and the setup network it puts up when it has none.
//
// On Linux this drives NetworkManager through nmcli. Anywhere else, and in the
// simulation, it reports the computer's network and only pretends to change it.

const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');

const SETUP_PROFILE = 'tvbox-setup';
const SETUP_ADDRESS = '10.42.0.1';   // what NetworkManager gives the box on a network it shares

const run = (args, ms = 20000) => new Promise((resolve) => {
  execFile('nmcli', args, { timeout: ms }, (err, out, errOut) => resolve({ ok: !err, out: String(out || ''), err: String(errOut || (err && err.message) || '') }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// one line of "nmcli -t -e no": the first fields are split off, the last one keeps its colons
const fields = (line, n) => { const parts = line.split(':'); return [...parts.slice(0, n - 1), parts.slice(n - 1).join(':')]; };

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

const SAMPLE = [
  { ssid: 'Home Wi-Fi', signal: 82, secure: true },
  { ssid: 'Workshop', signal: 61, secure: true },
  { ssid: 'Neighbour 5G', signal: 34, secure: true },
  { ssid: 'Cafe guest', signal: 22, secure: false },
];

class Wifi {
  constructor({ real }) {
    this.real = !!real && ['/usr/bin/nmcli', '/bin/nmcli'].some((p) => fs.existsSync(p));
    this.device = '';
    this.setup = null;        // { ssid, key } while the box's own setup network is up
    this.seen = [];           // the last list of networks, kept for when the radio is busy being a setup network
    this.busy = '';           // name of the network being joined right now
    this.failed = '';         // name of the network that could not be joined last time
    this.now = { real: this.real, wired: false, on: false, ssid: '', signal: 0, addresses: [] };
    this.pretend = { ssid: 'Home Wi-Fi', signal: 82 };
  }

  // What the box is connected to. Cheap enough to ask every few seconds.
  async status() {
    const addresses = lanAddresses().filter((a) => a !== SETUP_ADDRESS || !this.setup);
    if (!this.real) {
      this.now = { real: false, wired: false, on: addresses.length > 0 && !this.setup, ssid: this.setup ? '' : this.pretend.ssid, signal: this.pretend.signal, addresses };
      return this.view();
    }
    const dev = await run(['-t', '-e', 'no', '-f', 'DEVICE,TYPE,STATE,CONNECTION', 'device']);
    let wired = false, ssid = '', signal = 0, wifiUp = false, sharing = false;
    for (const line of dev.out.split('\n').filter(Boolean)) {
      const [name, type, state, connection] = fields(line, 4);
      if (type === 'ethernet' && state === 'connected') wired = true;
      if (type === 'wifi') { this.device = name; sharing = connection === SETUP_PROFILE; wifiUp = state === 'connected' && !sharing; }
    }
    // the setup network was taken down from outside, or the box found its own way onto a network
    if (this.setup && !this.busy && dev.ok && !sharing && (wifiUp || wired)) this.setup = null;
    if (wifiUp) {
      const list = await run(['-t', '-e', 'no', '-f', 'IN-USE,SIGNAL,SSID', 'device', 'wifi', 'list', '--rescan', 'no']);
      for (const line of list.out.split('\n')) {
        const [used, strength, name] = fields(line, 3);
        if (used === '*') { ssid = name; signal = Number(strength) || 0; }
      }
    }
    this.now = { real: true, wired, on: wired || wifiUp, ssid, signal, addresses };
    return this.view();
  }

  view() {
    return { ...this.now, setup: this.setup ? { ssid: this.setup.ssid } : null, joining: this.busy, failed: this.failed };
  }

  // The networks in range, strongest first. While the setup network is up the radio
  // cannot look around, so the list from just before is given instead.
  async scan() {
    if (!this.real) { this.seen = SAMPLE.map((n) => ({ ...n, current: !this.setup && n.ssid === this.pretend.ssid })); return this.seen; }
    if (this.setup || this.busy) return this.seen;
    const list = await run(['-t', '-e', 'no', '-f', 'IN-USE,SIGNAL,SECURITY,SSID', 'device', 'wifi', 'list', '--rescan', 'yes'], 25000);
    const best = new Map();
    for (const line of list.out.split('\n').filter(Boolean)) {
      const [used, strength, security, ssid] = fields(line, 4);
      if (!ssid) continue;
      const signal = Number(strength) || 0;
      const old = best.get(ssid);
      if (!old || signal > old.signal || used === '*') best.set(ssid, { ssid, signal: Math.max(signal, old ? old.signal : 0), secure: !!security && security !== '--', current: used === '*' || (old && old.current) || false });
    }
    this.seen = [...best.values()].sort((a, b) => b.signal - a.signal).slice(0, 30);
    return this.seen;
  }

  // Joins a network. If it does not work, the box goes back to what it had: the
  // network it was on, or the setup network.
  async join(ssid, password) {
    ssid = String(ssid || '').slice(0, 32);
    password = String(password || '');
    if (!ssid) return { ok: false, error: 'No network chosen' };
    if (password && (password.length < 8 || password.length > 63)) return { ok: false, error: 'A Wi-Fi password has 8 to 63 characters' };
    if (this.busy) return { ok: false, error: 'Already joining a network' };
    this.busy = ssid;
    this.failed = '';
    try {
      if (!this.real) {
        await sleep(2500);
        if (password === 'wrongpass') throw new Error('The password was not accepted');
        this.pretend = { ssid, signal: (SAMPLE.find((n) => n.ssid === ssid) || { signal: 70 }).signal };
        this.setup = null;
        return { ok: true };
      }
      const wasSetup = this.setup;
      const before = await this.active();
      if (wasSetup) await this.stopSetup();
      const profile = 'tvbox-' + ssid;
      await run(['connection', 'delete', 'id', profile]);
      // power saving off: with it on, the box is slow to answer a phone that has been quiet
      const add = ['connection', 'add', 'type', 'wifi', 'ifname', this.device || 'wlan0', 'con-name', profile, 'ssid', ssid, 'connection.autoconnect', 'yes', '802-11-wireless.powersave', '2'];
      if (password) add.push('wifi-sec.key-mgmt', 'wpa-psk', 'wifi-sec.psk', password);
      const made = await run(add);
      const up = made.ok ? await run(['--wait', '35', 'connection', 'up', 'id', profile], 45000) : made;
      if (!up.ok) {
        await run(['connection', 'delete', 'id', profile]);
        if (wasSetup) await this.startSetup(wasSetup);
        else if (before) await run(['--wait', '30', 'connection', 'up', 'id', before], 40000);
        throw new Error(/secrets|password|psk|802-1x|auth/i.test(up.err) ? 'The password was not accepted' : 'The network could not be joined');
      }
      return { ok: true };
    } catch (e) {
      this.failed = ssid;
      return { ok: false, error: e.message };
    } finally {
      this.busy = '';
      await this.status();
    }
  }

  // does the box remember a Wi-Fi network from before
  async known() {
    if (!this.real) return true;
    const r = await run(['-t', '-e', 'no', '-f', 'TYPE,NAME', 'connection', 'show']);
    return r.out.split('\n').some((l) => l.startsWith('802-11-wireless:') && fields(l, 2)[1] !== SETUP_PROFILE);
  }

  // Forgets every Wi-Fi network the box remembers. It is then without a network
  // until a phone gives it one, also after a restart.
  async forget() {
    if (!this.real) return;
    const r = await run(['-t', '-e', 'no', '-f', 'TYPE,NAME', 'connection', 'show']);
    for (const line of r.out.split('\n').filter((l) => l.startsWith('802-11-wireless:'))) {
      const name = fields(line, 2)[1];
      if (name !== SETUP_PROFILE) await run(['connection', 'delete', 'id', name]);
    }
  }

  async active() {
    const r = await run(['-t', '-e', 'no', '-f', 'TYPE,NAME', 'connection', 'show', '--active']);
    const line = r.out.split('\n').find((l) => l.startsWith('802-11-wireless:'));
    const name = line ? fields(line, 2)[1] : '';
    return name === SETUP_PROFILE ? '' : name;
  }

  // The setup network: a small Wi-Fi network of the box's own that a phone joins to
  // tell the box which real network to use. Its name and password go in the code on the TV.
  async startSetup(again) {
    if (this.setup) return this.setup;
    const id = { ssid: again ? again.ssid : 'FSP-TV-Box-' + crypto.randomInt(1000, 10000), key: again ? again.key : crypto.randomBytes(10).toString('hex') };
    if (this.real) {
      if (!again) await this.scan();   // while the radio can still look around
      await run(['connection', 'delete', 'id', SETUP_PROFILE]);
      const up = await run(['--wait', '25', 'device', 'wifi', 'hotspot', 'ifname', this.device || 'wlan0', 'con-name', SETUP_PROFILE, 'ssid', id.ssid, 'password', id.key], 35000);
      if (!up.ok) return null;
      await run(['connection', 'modify', 'id', SETUP_PROFILE, 'connection.autoconnect', 'no']);
    } else if (!this.seen.length) await this.scan();
    this.setup = id;
    await this.status();
    return id;
  }

  async stopSetup() {
    if (!this.setup) return;
    this.setup = null;
    if (this.real) {
      await run(['connection', 'down', 'id', SETUP_PROFILE]);
      await run(['connection', 'delete', 'id', SETUP_PROFILE]);
    }
  }

  // A setup network left behind by a run that was cut short is removed. The network
  // the box is on gets its power saving turned off, from the next time it connects:
  // with it on, the box is slow to answer a phone that has been quiet.
  async tidy() {
    if (!this.real) return;
    await run(['connection', 'delete', 'id', SETUP_PROFILE]);
    const on = await this.active();
    if (on) await run(['connection', 'modify', 'id', on, '802-11-wireless.powersave', '2']);
  }

  // where a phone on the setup network finds the box
  setupAddress() { return this.real ? SETUP_ADDRESS : (lanAddresses()[0] || '127.0.0.1'); }
}

module.exports = { Wifi };
