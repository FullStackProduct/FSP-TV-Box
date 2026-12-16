// A quick check that the service works end to end. Start it first (npm run sim),
// then run: npm test
//
// It acts as a phone: connects, opens the game, goes home, then moves the pointer
// onto the last tile and clicks it.

const PORT = process.env.TVBOX_PORT || 4500;
const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let state = null, welcome = null, pong = 0;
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
