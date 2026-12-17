// A quick check that the service works end to end. Start it first (npm run sim),
// then run: npm test
//
// It acts as a phone: connects, opens the game, goes home, then moves the pointer
// onto the last tile and clicks it.

const PORT = process.env.TVBOX_PORT || 4500;
const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let state = null, welcome = null, pong = 0, shortcuts = null;
const send = (m) => ws.send(JSON.stringify(m));
const until = async (what, test, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (test()) return console.log('ok    ' + what); await sleep(50); }
  console.log('FAIL  ' + what); process.exitCode = 1;
};

ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.t === 'welcome') welcome = m;
  if (m.t === 'state') state = m;
  if (m.t === 'shortcuts') shortcuts = m;
  if (m.t === 'pong') pong = performance.now() - m.n;
});
ws.addEventListener('error', () => { console.log('FAIL  could not connect. Is the service running?'); process.exit(1); });
ws.addEventListener('open', async () => {
  send({ t: 'hello' });
  await until('connects and gets the list of apps', () => welcome && welcome.apps.length > 0);
  await until('home screen is showing', () => state && state.app === null && /\/home\//.test(state.url));

  send({ t: 'ping', n: performance.now() });
  await until('answers a ping', () => pong > 0);

  send({ t: 'open', app: 'games' });
  await until('opens an app when asked', () => state.app === 'games' && /games/.test(state.url));

  send({ t: 'shortcuts' });
  await until('lists its apps and games with pictures', () => shortcuts && shortcuts.apps.length > 0 && shortcuts.games.length > 0 && shortcuts.games.every((g) => g.name && /^<svg/.test(g.svg)));
  send({ t: 'open', app: 'games', page: shortcuts.games[0].page });
  await until('opens one game straight away', () => state.url.endsWith('/apps/games/' + shortcuts.games[0].page));
  send({ t: 'open', app: 'games', page: '../../home/index.html' });
  await sleep(500);
  await until('ignores a page that is not a game', () => /\/apps\/games\/(index\.html)?$/.test(state.url));

  // a web address of the user's own: saved, listed, opened, removed
  const had = shortcuts.links.length;
  send({ t: 'link-add', name: 'Check', url: 'example.com/check' });
  await until('saves a web address', () => shortcuts.links.length === had + 1 && shortcuts.links.some((l) => l.name === 'Check' && l.url === 'https://example.com/check'));
  const made = shortcuts.links.find((l) => l.name === 'Check');
  send({ t: 'open', app: 'link', page: made.id });
  await until('opens it in the browser', () => state.app === 'link' && /example\.com/.test(state.url));
  send({ t: 'link-add', url: 'javascript:alert(1)' });
  send({ t: 'link-remove', id: made.id });
  await until('removes it again, and took nothing that is not a web page', () => shortcuts.links.length === had);

  // a new order for the apps, and back
  const first = shortcuts.apps.map((a) => a.id);
  send({ t: 'order', what: 'apps', ids: [...first].reverse() });
  await until('puts the apps in a new order', () => shortcuts.apps[0].id === first[first.length - 1]);
  const laid = await (await fetch('http://127.0.0.1:' + PORT + '/api/apps')).json();
  await until('the home screen follows it', () => laid[0].id === first[first.length - 1]);
  send({ t: 'order', what: 'apps', ids: first });
  await until('and back again', () => shortcuts.apps[0].id === first[0]);

  // hiding a game and an app, and showing them again
  const game = shortcuts.games[0].page, app = shortcuts.apps[0].id;
  send({ t: 'hide', app: 'games', page: game, hidden: true });
  send({ t: 'hide', app, hidden: true });
  await until('hides an app and a game', () => shortcuts.games[0].hidden && shortcuts.apps[0].hidden);
  const info = await (await fetch('http://127.0.0.1:' + PORT + '/api/info')).json();
  const tiles = await (await fetch('http://127.0.0.1:' + PORT + '/api/apps')).json();
  await until('the home screen leaves them out', () => info.hidden.includes('games/' + game) && !tiles.some((t) => t.id === app));
  send({ t: 'hide', app: 'games', page: game, hidden: false });
  send({ t: 'hide', app, hidden: false });
  await until('shows them again', () => !shortcuts.games[0].hidden && !shortcuts.apps[0].hidden);

  send({ t: 'home' });
  await until('home button goes home', () => state.app === null && /\/home\//.test(state.url));
  await sleep(600);

  // the middle of the last tile: the row has a 5% margin each side and 1.2% gaps, a little below the middle
  // apps with the same name share a tile
  const names = (await (await fetch('http://127.0.0.1:' + PORT + '/api/apps')).json()).map((a) => a.name);
  const count = names.filter((n, i) => n !== names[i - 1]).length;
  const across = Math.min(Math.max(count, 4), 6);
  const tile = (90 - 1.2 * (across - 1)) / across;
  const last = (5 + (count - 1) * (tile + 1.2) + tile / 2) / 100;
  const { w, h } = state.screen;
  send({ t: 'move', dx: -4000, dy: -4000 });
  await sleep(100);
  send({ t: 'move', dx: last * 1920, dy: (h / 2 + 0.03 * w) * (1920 / w) });
  await sleep(300);
  send({ t: 'click' });
  await until('pointer moves onto a tile and the click opens it', () => state.app === 'games');

  send({ t: 'home' });
  await until('back on the home screen', () => state.app === null);
  console.log('ping round trip ' + pong.toFixed(1) + ' ms');
  ws.close();
});
