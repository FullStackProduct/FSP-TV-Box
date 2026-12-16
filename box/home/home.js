// Home screen: a row of tiles. Works with the pointer and with the arrow keys.
// Until a phone is paired, a waiting screen with the pairing code covers it.

const tiles = document.getElementById('tiles');

async function load() {
  const apps = await (await fetch('/api/apps')).json();
  document.getElementById('count').textContent = 'Apps / ' + String(apps.length).padStart(2, '0');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  tiles.replaceChildren(...apps.map((app, i) => {
    const b = el('button', 'tile');
    b.style.setProperty('--c', app.colour);
    const top = el('div', 'top');
    const icon = el('img', 'icon'); icon.src = 'icons/' + app.icon; icon.alt = '';
    top.append(app.icon ? icon : el('span'), el('span', 'label', String(i + 1).padStart(2, '0')));
    b.append(top, el('b', '', app.name), el('span', 'note', app.note || ''), el('span', 'how label', app.input === 'arrows' ? 'Arrows' : 'Pointer'));
    b.addEventListener('click', () => fetch('/api/open?app=' + encodeURIComponent(app.id)));
    b.addEventListener('mouseenter', () => b.focus());   // one selection, whether it came from the pointer or the arrows
    return b;
  }));
  if (tiles.firstChild) tiles.firstChild.focus();
}

// the guide: opened with the ? in the corner, closed by pressing anything
const help = document.getElementById('help');
const guide = document.getElementById('guide');
const showGuide = (on) => { guide.hidden = !on; if (!on) help.focus(); };
help.addEventListener('mouseenter', () => help.focus());
help.addEventListener('click', (e) => { e.stopPropagation(); showGuide(true); });
guide.addEventListener('click', () => showGuide(false));

// arrow keys move between tiles, Enter opens. Down from the tiles goes to the ? in the corner.
let lastTile = null;
document.addEventListener('keydown', (e) => {
  if (!guide.hidden) { e.preventDefault(); showGuide(false); return; }
  const all = [...tiles.children];
  const i = all.indexOf(document.activeElement);
  if (document.activeElement === help) {
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); (lastTile || all[all.length - 1]).focus(); }
    return;
  }
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
  if (!step) return;
  e.preventDefault();
  const to = (i < 0 ? 0 : i) + step;
  if (to >= all.length && e.key === 'ArrowDown') { lastTile = all[i]; help.focus(); return; }
  const next = all[Math.max(0, Math.min(all.length - 1, to))];
  if (next) next.focus();
});

function clock() {
  const now = new Date();
  document.getElementById('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  document.getElementById('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

async function info() {
  try {
    const i = await (await fetch('/api/info')).json();
    document.getElementById('name').textContent = i.name;
    // No phone yet: the waiting screen with the code to scan covers the home screen.
    // The code is asked for again when the address or the code changes.
    const waiting = !i.remotes && i.lan && i.addresses.length > 0;
    const key = waiting ? i.addresses[0] + i.code : '';
    const qr = document.getElementById('qr');
    if (waiting && qr.dataset.key !== key) { qr.dataset.key = key; qr.src = '/api/pair.svg?' + Date.now(); }
    const byHand = document.getElementById('byhand');
    if (waiting) {
      const code = document.createElement('em'); code.textContent = i.code;
      byHand.replaceChildren('No camera? Open https://' + i.addresses[0] + ':' + i.port + ' on the phone and type ', code);
    }
    const wait = document.getElementById('wait');
    if (wait.hidden !== !waiting) {
      wait.hidden = !waiting;
      if (!waiting && tiles.firstChild) tiles.firstChild.focus();
    }
    const el = document.getElementById('remote');
    const dot = document.createElement('span'); dot.className = 'dot' + (i.remotes ? ' on' : '');
    el.replaceChildren(dot, i.remotes ? (i.remotes === 1 ? 'Phone connected' : i.remotes + ' phones connected') : 'No phone connected');
  } catch (e) { /* service is restarting */ }
}

load();
clock(); setInterval(clock, 10000);
info(); setInterval(info, 1500);
