// Setting the box up over Bluetooth. A box with no network can be found by a
// phone nearby; the phone asks which Wi-Fi networks the box sees and tells it
// which one to join, without leaving its own network.
//
// The Bluetooth work is done by box/linux/bluetooth.py, started from here. This
// file does the rest: every message is a line of JSON, the same messages the
// remote sends over Wi-Fi (docs/protocol.md), encrypted with a key made from the
// setup key in the code on the TV. Only a phone that has scanned that code can
// read or send anything.
//
// One message does not fit in one Bluetooth packet, so it is sent in pieces.
// Each piece starts with one byte: 2 for the first piece, 1 for the last, 3 for
// a message of one piece, 0 for the ones between.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const SERVICE = '8f7e0001-3c5a-4d10-9b6e-5f53502d5456';
const TO_BOX = '8f7e0002-3c5a-4d10-9b6e-5f53502d5456';
const TO_PHONE = '8f7e0003-3c5a-4d10-9b6e-5f53502d5456';
const HELPER = path.join(__dirname, 'linux', 'bluetooth.py');
const FIRST = 2, LAST = 1;

const keyFrom = (setupKey) => crypto.createHash('sha256').update('fsp-tv-box setup ' + setupKey).digest();

// 12 random bytes, the encrypted text, 16 bytes that prove it was not changed.
// The side that sent it ("box" or "phone") is mixed in, so a message cannot be
// played back to the one who sent it.
function seal(key, from, text) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(from));
  return Buffer.concat([nonce, cipher.update(text, 'utf8'), cipher.final(), cipher.getAuthTag()]);
}

function open(key, from, data) {
  if (data.length < 29) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(from));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]).toString('utf8');
  } catch (e) { return null; }
}

class BluetoothSetup {
  constructor({ real }) {
    this.real = !!real && fs.existsSync('/usr/bin/python3') && fs.existsSync('/usr/bin/bluetoothctl');
    this.helper = null;
    this.on = false;          // a phone can find the box
    this.used = 0;            // when a phone last said something
    this.key = null;
    this.mtu = 23;
    this.parts = [];
    this.gaveUp = false;      // it could not start: not tried again until the box restarts
  }

  // Starts being findable. handle(message, reply) is called for every message a phone sends.
  start(setupKey, handle) {
    if (!this.real || this.gaveUp) return;
    this.key = keyFrom(setupKey);
    this.handle = handle;
    if (this.helper) return;
    const helper = spawn('python3', [HELPER, SERVICE, TO_BOX, TO_PHONE], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.helper = helper;
    let rest = '';
    helper.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) this.heard(line.trim());
    });
    helper.on('error', () => {});
    helper.on('exit', (code) => {
      if (this.helper !== helper) return;
      this.helper = null;
      if (!this.on) this.gaveUp = true;   // it never got going
      else console.error('Bluetooth setup stopped (' + code + ')');
      this.on = false;
    });
  }

  stop() {
    const helper = this.helper;
    this.helper = null;
    this.on = false;
    this.parts = [];
    if (helper) { helper.stdin.end(); setTimeout(() => helper.kill(), 500).unref(); }
  }

  heard(line) {
    const [word, ...rest] = line.split(' ');
    if (word === 'ready') { this.on = true; console.log('Bluetooth setup is on'); }
    else if (word === 'error') { console.error('Bluetooth setup could not start: ' + rest.join(' ')); this.gaveUp = true; this.stop(); }
    else if (word === 'rx') {
      this.mtu = Math.max(23, Math.min(517, Number(rest[0]) || 23));
      this.piece(Buffer.from(rest[1] || '', 'hex'));
    }
  }

  piece(data) {
    if (!data.length) return;
    if (data[0] & FIRST) this.parts = [];
    this.parts.push(data.subarray(1));
    if (this.parts.reduce((n, p) => n + p.length, 0) > 4096) { this.parts = []; return; }
    if (!(data[0] & LAST)) return;
    const text = open(this.key, 'phone', Buffer.concat(this.parts));
    this.parts = [];
    if (text === null) return;   // not from a phone that has scanned the code
    let message;
    try { message = JSON.parse(text); } catch (e) { return; }
    if (!message || typeof message.t !== 'string') return;
    this.used = Date.now();
    Promise.resolve(this.handle(message, (answer) => this.say(answer))).catch(() => {});
  }

  say(message) {
    if (!this.helper) return;
    const data = seal(this.key, 'box', JSON.stringify(message));
    const room = this.mtu - 4;   // 3 bytes go to Bluetooth, 1 to the piece's first byte
    for (let at = 0; at < data.length; at += room) {
      const mark = (at === 0 ? FIRST : 0) | (at + room >= data.length ? LAST : 0);
      this.helper.stdin.write('tx ' + Buffer.concat([Buffer.from([mark]), data.subarray(at, at + room)]).toString('hex') + '\n');
    }
    this.used = Date.now();
  }
}

module.exports = { BluetoothSetup, seal, open, keyFrom };
