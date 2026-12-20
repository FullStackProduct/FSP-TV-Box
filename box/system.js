// What the setup menu shows about the box itself: the board, how warm and how
// full it is, and the drives plugged in. Restarting and shutting down are only
// done for real on a box (Linux, started with --kiosk); anywhere else they are
// reported as done without touching the machine.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const read = (file) => { try { return fs.readFileSync(file, 'utf8').replace(/\0/g, '').trim(); } catch (e) { return ''; } };
function space(dir) {
  try {
    const s = fs.statfsSync(dir);
    return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch (e) { return null; }
}

// the file a small helper on the box watches: the service may not set the Wi-Fi country itself
const COUNTRY_FILE = '/run/tvbox/country';

class System {
  constructor({ root, real }) {
    this.root = root;
    this.real = real;
    this.country = (/cfg80211\.ieee80211_regdom=([A-Z]{2})/.exec(read('/proc/cmdline')) || [])[1] || '';
    this.version = JSON.parse(read(path.join(root, 'package.json')) || '{}').version || '';
  }

  info(drives = []) {
    const heat = +read('/sys/class/thermal/thermal_zone0/temp');
    return {
      real: this.real,
      version: this.version,
      board: read('/proc/device-tree/model') || os.hostname(),
      system: (/PRETTY_NAME="?([^"\n]+)/.exec(read('/etc/os-release')) || [])[1] || os.type() + ' ' + os.release(),
      chip: os.arch() + ', ' + os.cpus().length + ' cores',
      node: process.version,
      upFor: os.uptime(),
      heat: heat ? Math.round(heat / 100) / 10 : null,   // degrees C
      load: process.platform === 'win32' ? null : Math.round(os.loadavg()[0] / os.cpus().length * 100),   // percent
      memory: { total: os.totalmem(), free: os.freemem() },
      storage: space(this.root),
      drives: drives.map((dir) => ({ name: path.basename(dir) || dir, ...(space(dir) || { total: 0, free: 0 }) })),
    };
  }

  // Where the box is, as a phone tells it: the time zone for the clock, and the
  // country, which decides the Wi-Fi channels the box may use. Both are only
  // changed on a box, and only when they differ from what it has.
  async region({ zone, country }) {
    const done = { zone: false, country: false };
    if (!this.real) return done;
    if (typeof zone === 'string' && /^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) && zone.length < 64 && fs.existsSync('/usr/share/zoneinfo/' + zone)) {
      let now = '';
      try { now = fs.readlinkSync('/etc/localtime').split('zoneinfo/')[1] || ''; } catch (e) { /* not a link */ }
      if (now !== zone) done.zone = await new Promise((resolve) => execFile('timedatectl', ['set-timezone', zone], { timeout: 8000 }, (err) => resolve(!err)));
    }
    country = typeof country === 'string' ? country.toUpperCase() : '';
    if (/^[A-Z]{2}$/.test(country) && country !== this.country) {
      try {
        fs.writeFileSync(COUNTRY_FILE, country + '\n');
        this.country = country;
        done.country = true;
        // the helper needs a moment before the radio follows the new country
        await new Promise((r) => setTimeout(r, 2000));
      } catch (e) { /* no helper on this machine */ }
    }
    return done;
  }

  // what is 'restart' or 'off'
  power(what) {
    if (what !== 'restart' && what !== 'off') return Promise.resolve({ ok: false });
    if (!this.real) return Promise.resolve({ ok: true, pretend: true });
    return new Promise((resolve) => {
      execFile('systemctl', [what === 'restart' ? 'reboot' : 'poweroff'], { timeout: 10000 }, (err) => resolve({ ok: !err }));
    });
  }

  // The picture going to the TV, switched off while the box sleeps and back on when
  // it wakes. A Raspberry Pi cannot be suspended and still hear the phone, so
  // sleeping means: no picture, nothing running in the browser, the service listening.
  screen(on) {
    if (!this.real) return Promise.resolve(false);
    // The display is put into power saving, not removed: taking an output away
    // from the desktop altogether cannot always be undone without restarting it.
    return new Promise((resolve) => execFile('wlopm', [on ? '--on' : '--off', '*'], { timeout: 8000 }, (err) => resolve(!err)));
  }

  // How loud the box is, 0 to 100, through PipeWire (wpctl). The TV has a volume
  // of its own on top of this. Anywhere but on a box the number is only kept.
  volume() {
    if (!this.real) return Promise.resolve(this.loud || (this.loud = { level: 100, muted: false }));
    return new Promise((resolve) => execFile('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@'], { timeout: 4000 }, (err, out) => {
      const m = /Volume:\s*([0-9.]+)/.exec(String(out || ''));
      resolve(m ? { level: Math.round(Number(m[1]) * 100), muted: /MUTED/.test(out) } : null);
    }));
  }

  // change is { level: 0..100 } and/or { muted: true | false }
  setVolume(change) {
    const level = typeof change.level === 'number' ? Math.max(0, Math.min(100, Math.round(change.level))) : null;
    const muted = typeof change.muted === 'boolean' ? change.muted : null;
    if (!this.real) {
      this.loud = { level: level ?? (this.loud || { level: 100 }).level, muted: muted ?? (level !== null ? false : !!(this.loud || {}).muted) };
      return Promise.resolve(this.loud);
    }
    const run = (args) => new Promise((resolve) => execFile('wpctl', args, { timeout: 4000 }, () => resolve()));
    return (async () => {
      if (level !== null) await run(['set-volume', '@DEFAULT_AUDIO_SINK@', (level / 100).toFixed(2)]);
      // turning the volume up or down also ends a mute
      if (muted !== null || level !== null) await run(['set-mute', '@DEFAULT_AUDIO_SINK@', muted ? '1' : '0']);
      return this.volume();
    })();
  }
}

module.exports = { System };
