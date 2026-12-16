// Home screen: a row of tiles. Works with the pointer and with the arrow keys.

const tiles = document.getElementById('tiles');

async function load() {
  const apps = await (await fetch('/api/apps')).json();
  tiles.replaceChildren(...apps.map((app) => {
    const b = document.createElement('button');
    b.className = 'tile';
    b.style.setProperty('--c', app.colour);
    const name = document.createElement('b'); name.textContent = app.name;
    const note = document.createElement('span'); note.textContent = app.note || '';
    b.append(name, note);
    b.addEventListener('click', () => fetch('/api/open?app=' + encodeURIComponent(app.id)));
    return b;
  }));
  if (tiles.firstChild) tiles.firstChild.focus();
}

// arrow keys move between tiles, Enter opens
document.addEventListener('keydown', (e) => {
  const all = [...tiles.children];
  const i = all.indexOf(document.activeElement);
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
  if (!step) return;
  e.preventDefault();
  const next = all[Math.max(0, Math.min(all.length - 1, (i < 0 ? 0 : i) + step))];
  if (next) next.focus();
});

function clock() {
  const now = new Date();
  document.getElementById('time').textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  document.getElementById('date').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

async function info() {
  try {
    const i = await (await fetch('/api/info')).json();
    document.getElementById('name').textContent = i.name;
    const el = document.getElementById('remote');
    // no phone: show the code to scan. It is asked for again when the address or code changes.
    const pairing = !i.remotes && i.lan && i.addresses.length > 0;
    const key = pairing ? i.addresses[0] + i.code : '';
    const qr = document.getElementById('qr');
    if (pairing && qr.dataset.key !== key) { qr.dataset.key = key; qr.src = '/api/pair.svg?' + Date.now(); }
    document.getElementById('pair').hidden = !pairing;
    document.getElementById('byhand').textContent = pairing ? i.addresses[0] + '   code ' + i.code : '';
    el.hidden = pairing;
    const dot = document.createElement('span'); dot.className = 'dot' + (i.remotes ? ' on' : '');
    const parts = [dot];
    if (i.remotes) parts.push(i.remotes === 1 ? 'Phone connected' : i.remotes + ' phones connected');
    else if (i.lan && i.addresses.length) {
      const where = document.createElement('b'); where.textContent = 'https://' + i.addresses[0] + ':' + i.port;
      const code = document.createElement('span'); code.className = 'code'; code.textContent = i.code;
      parts.push('Open ', where, ' on your phone. Code', code);
    } else parts.push('No phone connected');
    el.replaceChildren(...parts);
  } catch (e) { /* service is restarting */ }
}

load();
clock(); setInterval(clock, 10000);
info(); setInterval(info, 3000);
