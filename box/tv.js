// Turning the TV on and off over the HDMI cable (HDMI-CEC), with cec-ctl from
// v4l-utils. On a machine without it, such as a PC running the simulation, the
// state is only kept here and the home screen goes dark to stand in for the TV.

const { execFile } = require('child_process');

class Tv {
  constructor(device = process.env.TVBOX_CEC || '/dev/cec0') {
    this.device = device;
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
    try {
      const out = await this.run('--playback');
      this.real = true;
      this.address = (/Physical Address\s*:\s*([0-9a-f.]+)/i.exec(out) || [])[1] || '';
      await this.check();
    } catch (e) {
      this.real = false;
    }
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
