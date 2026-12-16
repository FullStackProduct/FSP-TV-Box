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

class System {
  constructor({ root, real }) {
    this.root = root;
    this.real = real;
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
}

module.exports = { System };
