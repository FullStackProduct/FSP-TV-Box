// Turning the TV on and off over the HDMI cable (HDMI-CEC), with cec-ctl from
// v4l-utils. On a machine without it, such as a PC running the simulation, the
// state is only kept here and the home screen goes dark to stand in for the TV.

const { execFile } = require('child_process');

class Tv {
  constructor(device = process.env.TVBOX_CEC || '') {
    // a board with two HDMI sockets has an adapter for each; the one with a TV on it is used
    this.devices = device ? [device] : ['/dev/cec0', '/dev/cec1'];
    this.device = this.devices[0];
    this.real = false;       // true when there is a CEC adapter to talk to
    this.power = 'on';
    this.address = '';       // where the box sits on the TV's inputs, like 1.0.0.0
    this.ready = this.find();
  }

  run(...args) {
    return new Promise((resolve, reject) => {
      execFile('cec-ctl', ['-d', this.device, ...args], { timeout: 5000 }, (err, out) => (err ? reject(err) : resolve(String(out))));
    });
  }

  // announce the box to the TV as a playback device, and see what the TV is doing
  async find() {
    for (const device of this.devices) {
      this.device = device;
      try {
        const out = await this.run('--playback');
        const address = (/Physical Address\s*:\s*([0-9a-f.]+)/i.exec(out) || [])[1] || '';
        // f.f.f.f means nothing is plugged into that socket
        if (!address || address === 'f.f.f.f') continue;
        this.real = true;
        this.address = address;
        await this.check();
        return;
      } catch (e) { /* no such adapter; try the next */ }
    }
    this.real = false;
  }

  async check() {
    if (!this.real) return this.power;
    try {
      const out = await this.run('--to', '0', '--give-device-power-status');
      if (/pwr-state:\s*(on|to-on)/i.test(out)) this.power = 'on';
      else if (/pwr-state:\s*(standby|to-standby)/i.test(out)) this.power = 'off';
    } catch (e) { /* the TV did not answer; keep what we had */ }
    return this.power;
  }

  // want is 'on', 'off' or 'toggle'
  async set(want) {
    await this.ready;
    if (want === 'toggle') want = (await this.check()) === 'off' ? 'on' : 'off';
    if (want !== 'on' && want !== 'off') return this.power;
    if (this.real) {
      try {
        if (want === 'on') {
          await this.run('--to', '0', '--image-view-on');
          // also ask the TV to switch to the box's input
          if (this.address) await this.run('--active-source', 'phys-addr=' + this.address).catch(() => {});
        } else {
          await this.run('--to', '0', '--standby');
        }
      } catch (e) {
        return this.power;
      }
    }
    this.power = want;
    return this.power;
  }
}

module.exports = { Tv };
