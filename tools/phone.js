// Opens the remote on an Android phone that is plugged in with a USB cable.
//
//   npm run phone
//
// The phone reaches the service through the cable, as if it were running on the
// phone itself. Nothing is opened to the network, and the phone's browser allows
// the motion sensors because the address is "localhost".
// Needs USB debugging switched on in the phone's developer options.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PORT = process.env.TVBOX_PORT || 4500;
const places = [
  process.env.ADB,
  process.env.ANDROID_HOME && path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
  process.env.HOME && path.join(process.env.HOME, 'Android', 'Sdk', 'platform-tools', 'adb'),
  process.env.HOME && path.join(process.env.HOME, 'Library', 'Android', 'sdk', 'platform-tools', 'adb'),
].filter(Boolean);
const adb = places.find((p) => fs.existsSync(p)) || 'adb';
const run = (...args) => execFileSync(adb, args, { encoding: 'utf8' });

let devices;
try { devices = run('devices').split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((d) => d[0]); }
catch (e) { console.error('Could not run adb. Install the Android platform tools, or set ADB to the program.'); process.exit(1); }

if (!devices.length) { console.error('No phone found. Plug it in and switch on USB debugging.'); process.exit(1); }
if (devices[0][1] === 'unauthorized') { console.error('The phone is asking "Allow USB debugging?". Tap Allow on the phone, then run this again.'); process.exit(1); }
if (devices[0][1] !== 'device') { console.error('The phone is not ready: ' + devices[0][1]); process.exit(1); }

run('reverse', 'tcp:' + PORT, 'tcp:' + PORT);
// Chrome hands the motion sensors to a page without asking; some other browsers block them.
// Set TVBOX_PHONE_BROWSER to another package name to use that browser instead.
const wanted = process.env.TVBOX_PHONE_BROWSER || 'com.android.chrome';
const has = run('shell', 'pm', 'list', 'packages', wanted).includes('package:' + wanted);
run('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', ...(has ? ['-p', wanted] : []), '-d', 'http://localhost:' + PORT + '/remote/');
console.log('Remote opened on the phone: http://localhost:' + PORT + '/remote/');
