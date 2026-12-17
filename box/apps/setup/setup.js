// The setup menu. The parts are listed down the left; the rows of the chosen part
// are on the right. Up and down move, OK or right goes in and changes things,
// left or Back comes out again. The pointer works too.

const parts = document.getElementById('parts');
const rows = document.getElementById('rows');
const picker = document.getElementById('picker');
const options = document.getElementById('options');

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const size = (bytes) => (bytes >= 1e12 ? (bytes / 1e12).toFixed(1) + ' TB' : bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + ' GB' : Math.round(bytes / 1e6) + ' MB');
const span = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? d + ' d ' + h + ' h' : h ? h + ' h ' + m + ' min' : m + ' min'; };
const title = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

let info = null;      // what the box last told us
let open = 0;         // which part is showing
let sure = null;      // the row waiting for a second OK

async function ask(change) {
  try {
    const res = change
      ? await fetch('/api/setup/do', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) })
      : await fetch('/api/setup');
    if (res.ok) info = await res.json();
  } catch (e) { /* the box is restarting; keep what is on the screen */ }
  return info;
}
const change = async (what) => { await ask(what); draw(); };

// ---------------------------------------------------------------- the kinds of row

const fact = (name, value) => ({ kind: 'fact', name, value });
const words = (text, warn) => ({ kind: 'words', text, warn });
const bar = (name, used, total, value) => ({ kind: 'bar', name, used, total, value });
const flip = (name, on, act) => ({ kind: 'switch', name, on, act });
const pick = (name, value, choices, act) => ({ kind: 'pick', name, value, choices, act });   // choices: [value, text]
const type = (name, value, hint, act) => ({ kind: 'type', name, value, hint, act });
const act = (name, value, go, careful) => ({ kind: 'act', name, value, go, careful });

// ---------------------------------------------------------------- the parts

const ICON = {
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  box: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h.01M11 12h6"/>',
  disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  net: '<path d="M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="0.6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
};

const PARTS = [
  { name: 'Box', icon: 'box', rows: (i) => {
    const s = i.system;
    return [
      type('Name', i.name, 'TV box', (name) => change({ what: 'name', name })),
      fact('Board', s.board),
      fact('System', s.system),
      fact('Processor', s.chip),
      s.heat === null ? null : fact('Temperature', s.heat.toFixed(1) + ' °C'),
      s.load === null ? null : bar('Processor in use', Math.min(s.load, 100), 100, Math.min(s.load, 100) + ' %'),
      bar('Memory', s.memory.total - s.memory.free, s.memory.total, size(s.memory.total - s.memory.free) + ' of ' + size(s.memory.total)),
      fact('Running for', span(s.upFor)),
      act('Restart the box', '', () => power('restart'), true),
      act('Shut the box down', '', () => power('off'), true),
      s.real ? null : words('This is a computer running the simulation, so restarting and shutting down only pretend.'),
    ];
  } },
  { name: 'Storage', icon: 'disk', rows: (i) => {
    const s = i.system, list = [];
    if (s.storage) list.push(bar('The box', s.storage.total - s.storage.free, s.storage.total, size(s.storage.free) + ' free of ' + size(s.storage.total)));
    for (const d of s.drives) list.push(bar(d.name, d.total - d.free, d.total, d.total ? size(d.free) + ' free of ' + size(d.total) : 'Not readable'));
    if (!s.drives.length) list.push(words('No USB stick or drive is plugged in.'));
    else list.push(words('Films, music and photos on these drives are in the Media app.'));
    return list;
  } },
  { name: 'Network', icon: 'net', rows: (i) => [
    fact('Connected to', ((w) => (w.joining ? 'Joining ' + w.joining : w.setup ? 'Nothing yet. Waiting for a phone to set up Wi-Fi' : !w.on ? 'Nothing' : w.ssid ? w.ssid + (w.real ? ', signal ' + w.signal + ' %' : '') : 'Cable'))(i.network.wifi)),
    fact('Address', i.network.addresses.join(', ') || 'Not connected'),
    fact('Phones can connect', i.network.lan ? 'Yes, on port ' + i.network.port : 'No, only by USB cable'),
    fact('VPN', i.vpn.on ? 'On' + (i.vpn.place ? ', ' + i.vpn.place : '') : 'Off'),
    i.network.lan ? null : words('The box was started without --lan, so it only listens to itself.'),
    words('To change Wi-Fi, open the menu in the phone app and choose Wi-Fi.'),
    i.network.wifi.setup ? null : act('Set up Wi-Fi again', 'Leaves this network and shows a code to scan', () => change({ what: 'wifi-setup' }), true),
    i.network.wifi.wired ? null : act('Forget Wi-Fi', 'Forgets every network the box remembers and shows a code to scan', () => change({ what: 'wifi-forget' }), true),
    i.network.wifi.real ? null : words('This is the simulation, so the network of this computer is not touched.'),
  ] },
  { name: 'VPN', icon: 'shield', rows: (i) => {
    const v = i.vpn, nord = v.provider === 'nordvpn', list = [];
    list.push(fact('Now', v.busy ? 'Working…' : v.on ? 'Connected' + (v.place ? ', ' + v.place : '') + (v.ip ? ' (' + v.ip + ')' : '') : 'Not connected'));
    if (v.error) list.push(words(v.error, true));
    list.push(pick('Service', v.provider, v.providers.map((p) => [p.id, p.name]), (provider) => change({ what: 'vpn-provider', provider })));
    if (nord && !v.signedIn) {
      list.push(type('Access token', '', 'Paste or type the token', (token) => change({ what: 'vpn-sign-in', token })));
      list.push(words('Make an access token in your Nord account, under NordVPN, and send it from the phone’s keyboard. The box hands it to NordVPN’s own program and does not keep it.'));
    } else {
      const places = nord ? [['', 'Fastest'], ...v.places.map((p) => [p, p])] : v.places.map((p) => [p, p]);
      if (places.length) list.push(pick(nord ? 'Country' : 'File', nord ? (v.on && !places.some((p) => p[0] === v.place) ? '' : v.place) : v.place || places[0][0], places, (place) => change({ what: 'vpn-place', place })));
      if (places.length) list.push(flip('VPN', v.on, () => change({ what: 'vpn', on: !v.on })));
      if (nord) list.push(act('Sign out of NordVPN', '', () => change({ what: 'vpn-sign-out' }), true));
      else list.push(words(places.length ? 'Files are read from ' + v.folder : 'Put a WireGuard .conf file from your provider in ' + v.folder));
    }
    list.push(words(v.real ? 'The home network stays open, so the phone keeps working while the VPN is on.' : 'Neither NordVPN nor WireGuard is installed on this computer, so this only pretends. Nothing on the network is changed.'));
    return list;
  } },
  { name: 'Shortcuts', icon: 'link', rows: (i) => [
    words('Web addresses of your own. They sit under the apps on the home screen and in the phone app, and open in the browser.'),
    i.linksFull ? words('That is as many as fit. Remove one to add another.') : type('Add a web address', '', 'abc.net.au/news', async (url) => { const was = await ask({ what: 'link-add', url }); draw(); if (was && was.refused) note('That does not look like a web address.'); }),
    ...i.links.map((l) => act('Remove ' + l.name, l.note, () => change({ what: 'link-remove', id: l.id }), true)),
    i.hidden ? act('Show hidden apps and games', i.hidden + ' hidden from the phone', () => change({ what: 'show-all' })) : null,
    i.links.length ? null : words('None yet. Type one here with the phone’s keyboard, or add it in the phone app under Apps and games.'),
  ] },
  { name: 'Phones', icon: 'phone', rows: (i) => {
    const p = i.phones;
    return [
      fact('Paired', p.paired === 1 ? '1 phone' : p.paired + ' phones'),
      fact('Connected now', String(p.here)),
      p.lan ? { kind: 'pair', code: p.code } : words('Phones can only pair when the box is started with --lan.'),
      flip('Back to pairing', i.settings.pairing, () => change({ what: 'set', key: 'pairing', value: !i.settings.pairing })),
      words('With no phone connected for a minute the box returns to the pairing screen. A film or music that is playing is left alone.'),
      act('Forget every phone', '', () => change({ what: 'forget' }), true),
      words('After that each phone has to scan the code again.'),
    ];
  } },
  { name: 'Screen', icon: 'screen', rows: (i) => {
    const s = i.settings, set = (key) => (value) => change({ what: 'set', key, value });
    return [
      pick('Layout', s.layout, i.choices.layout.map((v) => [v, title(v)]), set('layout')),
      pick('Background', s.background, i.choices.background.map((v) => [v, title(v)]), set('background')),
      pick('Screensaver', s.screensaver, i.choices.screensaver.map((v) => [v, v ? 'After ' + v + ' min' : 'Never']), set('screensaver')),
      flip('Branding', s.branding, () => set('branding')(!s.branding)),
      flip('Clock', s.clock, () => set('clock')(!s.clock)),
      flip('Weather', s.weather, () => set('weather')(!s.weather)),
      flip('TV power', i.tv.power === 'on', () => change({ what: 'tv', power: 'toggle' })),
      fact('TV control over HDMI', i.tv.real ? 'Working' + (i.tv.address ? ', input ' + i.tv.address : '') : 'No adapter found, simulated'),
    ];
  } },
  { name: 'About', icon: 'about', rows: (i) => [
    fact('Software', 'TV box ' + i.system.version),
    fact('Node.js', i.system.node),
    fact('Licence', 'MIT'),
    words('An open source TV box by Full Stack Products. The source and the build videos are on GitHub and YouTube. The YouTube, Tubi and Brave logos belong to their owners and only show which service a tile opens.'),
  ] },
];

async function power(how) {
  const was = await ask({ what: 'power', how });
  draw();
  if (was && was.done && was.done.pretend) note(how === 'restart' ? 'Pretended to restart.' : 'Pretended to shut down.');
}
let noteText = '';
function note(text) { noteText = text; draw(); setTimeout(() => { noteText = ''; draw(); }, 4000); }

// ---------------------------------------------------------------- drawing

function drawParts() {
  parts.replaceChildren(...PARTS.map((p, n) => {
    const b = el('button', 'part' + (n === open ? ' open' : ''));
    b.innerHTML = '<svg viewBox="0 0 24 24">' + ICON[p.icon] + '</svg>';
    b.append(el('span', '', p.name));
    b.addEventListener('focus', () => { if (open !== n) { open = n; sure = null; parts.querySelectorAll('.part').forEach((x, k) => x.classList.toggle('open', k === n)); draw(); } });
    b.addEventListener('mousemove', () => b.focus());
    b.addEventListener('click', () => { const first = rows.querySelector('button'); if (first) first.focus(); });
    return b;
  }));
}

function makeRow(r, n) {
  if (r.kind === 'words') return el('p', 'words' + (r.warn ? ' warn' : ''), r.text);
  if (r.kind === 'pair') {
    const box = el('div', 'pair'), img = el('img'), text = el('div');
    img.src = '/api/pair.svg'; img.alt = '';
    text.append(el('span', 'label', 'Scan with the FSP TV Box app, or type this code'), el('b', '', r.code));
    box.append(img, text);
    return box;
  }
  const live = r.kind !== 'fact' && r.kind !== 'bar';
  const row = el(live ? 'button' : 'div', 'row ' + r.kind + (r.careful ? ' danger' : ''));
  row.append(el('span', 'name', r.name));
  if (r.kind === 'bar') {
    const part = r.total ? r.used / r.total : 0;
    const meter = el('div', 'meter' + (part > 0.9 ? ' full' : part > 0.75 ? ' high' : ''));
    const fill = el('i'); fill.style.width = Math.round(part * 100) + '%';
    meter.append(fill);
    row.append(meter, el('span', 'value', r.value));
  } else if (r.kind === 'switch') {
    row.append(el('span', 'knob' + (r.on ? ' on' : '')));
  } else if (r.kind === 'pick') {
    row.append(el('span', 'value', (r.choices.find((c) => c[0] === r.value) || ['', '—'])[1]));
  } else if (r.kind === 'act') {
    if (sure === n) row.classList.add('sure');
    row.append(el('span', 'value', sure === n ? 'Press OK again to do it' : r.value));
  } else {
    row.append(el('span', 'value', r.value || (r.kind === 'type' ? r.hint : '')));
  }
  if (!live) return row;
  row.dataset.n = n;
  row.addEventListener('mousemove', () => { if (!typing()) row.focus(); });
  row.addEventListener('click', () => press(r, n, row));
  return row;
}

let shown = [];
function draw() {
  if (!info || typing() || !picker.hidden) return;
  document.getElementById('box').textContent = info.name;
  const at = rows.contains(document.activeElement) ? document.activeElement.dataset.n : null;
  shown = PARTS[open].rows(info).filter(Boolean);
  if (noteText) shown.push(words(noteText, true));
  rows.replaceChildren(...shown.map(makeRow));
  if (at !== null) { const again = rows.querySelector('button[data-n="' + at + '"]') || rows.querySelector('button'); if (again) again.focus(); else parts.children[open].focus(); }
}

const typing = () => document.activeElement && document.activeElement.tagName === 'INPUT';

function press(r, n, row) {
  if (r.kind === 'switch') return r.act();
  if (r.kind === 'act') {
    if (!r.careful || sure === n) { sure = null; return r.go(); }
    sure = n; draw();
    setTimeout(() => { if (sure === n) { sure = null; draw(); } }, 5000);
    return;
  }
  if (r.kind === 'pick') {
    // a few choices: step to the next one. Many: a list to choose from.
    if (r.choices.length <= 4) return r.act(r.choices[(r.choices.findIndex((c) => c[0] === r.value) + 1) % r.choices.length][0]);
    return choose(r, row);
  }
  if (r.kind === 'type') {
    const input = el('input');
    input.value = r.value; input.placeholder = r.hint; input.spellcheck = false; input.autocomplete = 'off';
    row.querySelector('.value').replaceWith(input);
    row.classList.add('typing');
    input.focus();
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      const text = input.value.trim();
      row.focus();
      if (e.key === 'Enter' && text && text !== r.value) r.act(text); else draw();
    });
  }
}

function choose(r, row) {
  document.getElementById('picker-title').textContent = r.name;
  options.replaceChildren(...r.choices.map(([value, text]) => {
    const b = el('button', 'option' + (value === r.value ? ' now' : ''), text);
    b.addEventListener('mousemove', () => b.focus());
    b.addEventListener('focus', () => b.scrollIntoView({ block: 'nearest' }));
    b.addEventListener('click', (e) => { e.stopPropagation(); closePicker(); row.focus(); r.act(value); });
    return b;
  }));
  picker.hidden = false;
  picker.back = row;
  (options.querySelector('.now') || options.firstChild).focus();
}
function closePicker() { picker.hidden = true; if (picker.back) picker.back.focus(); }
picker.addEventListener('click', closePicker);

// ---------------------------------------------------------------- keys

const step = (list, by) => { const i = list.indexOf(document.activeElement); const to = list[Math.max(0, Math.min(list.length - 1, i + by))]; if (to) { to.focus(); to.scrollIntoView({ block: 'nearest' }); } };

document.addEventListener('keydown', (e) => {
  const back = e.key === 'Escape' || e.key === 'Backspace';
  if (!picker.hidden) {
    e.preventDefault();
    if (e.key === 'ArrowDown') step([...options.children], 1);
    else if (e.key === 'ArrowUp') step([...options.children], -1);
    else if (e.key === 'Enter') document.activeElement.click();
    else if (back || e.key === 'ArrowLeft') closePicker();
    return;
  }
  const inRows = rows.contains(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    step(inRows ? [...rows.querySelectorAll('button')] : [...parts.children], e.key === 'ArrowDown' ? 1 : -1);
  } else if (inRows && (back || e.key === 'ArrowLeft')) {
    e.preventDefault(); sure = null; parts.children[open].focus(); draw();
  } else if (!inRows && (e.key === 'ArrowRight' || e.key === 'Enter')) {
    e.preventDefault();
    const first = rows.querySelector('button');
    if (first) first.focus();
  } else if (!inRows && back) {
    e.preventDefault(); fetch('/api/home');
  } else if (inRows && e.key === 'ArrowRight') {
    e.preventDefault(); document.activeElement.click();
  }
});

ask().then(() => { drawParts(); draw(); parts.children[0].focus(); });
setInterval(() => ask().then(draw), 3000);
