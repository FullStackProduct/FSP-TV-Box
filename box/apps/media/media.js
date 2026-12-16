// The media app. A list to walk through with the arrows or the pointer, and a player.
//
// In the list:    up and down move, OK opens, back goes up a folder and then home.
// In the player:  OK pauses, left and right skip ten seconds (or change photo), back closes.

const $ = (id) => document.getElementById(id);
const list = $('list');
const player = $('player');
const video = $('video');
const photo = $('photo');

const ICONS = {
  drive: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h.01M11 12h6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.300h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'.replace('2.300', '2.3'),
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.500v5l4.500-2.500z"/>'.replace('9.500', '9.5').replace('4.500', '4.5').replace('2.500', '2.5'),
  audio: '<path d="M9 17V6l10-2v11"/><circle cx="6.500" cy="17" r="2.500"/><circle cx="16.500" cy="15" r="2.500"/>'.replace(/\.500/g, '.5'),
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.500" cy="10" r="1.500"/><path d="M21 16l-5-5-8 8"/>'.replace(/\.500/g, '.5'),
};
const COLOURS = { drive: 'var(--paper)', folder: 'var(--spark)', video: 'var(--mech)', audio: 'var(--elec)', image: 'var(--code)' };

let here = null;          // the folder being shown
let playing = null;       // the entry being played
const remembered = {};    // which line was selected in each folder, for the way back

const size = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' kB');
const clock = (s) => {
  if (!Number.isFinite(s)) return '0:00';
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + sec : m + ':' + sec;
};
const fileUrl = (entry) => '/media/file?path=' + encodeURIComponent(entry.path);

async function show(path) {
  let l;
  try { l = await (await fetch('/api/media/list?path=' + encodeURIComponent(path || '/'))).json(); } catch (e) { l = null; }
  if (!l || !l.entries) { if (path && path !== '/') return show('/'); l = { path: '/', name: '', entries: [] }; }
  here = l;
  $('title').textContent = l.name || 'Media';
  $('where').textContent = l.path === '/' ? 'USB' : 'USB ' + l.path.split('/').slice(2, -1).map((p) => '/ ' + p).join(' ');
  $('count').textContent = l.entries.length ? l.entries.length + (l.entries.length === 1 ? ' item' : ' items') : '';
  const nothingIn = l.path === '/' && !l.entries.length;
  $('empty').hidden = l.entries.length > 0;
  $('empty-title').textContent = nothingIn ? 'Nothing plugged in' : 'Nothing to play here';
  $('empty-text').textContent = nothingIn ? "Put a USB stick or drive with films, music or photos in the box's USB port." : 'This folder has no films, music or photos in it.';
  list.replaceChildren(...l.entries.map((entry) => {
    const b = document.createElement('button');
    b.className = 'item';
    b.style.setProperty('--c', COLOURS[entry.kind]);
    b.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[entry.kind]}</svg><b></b><span class="label"></span>`;
    b.querySelector('b').textContent = entry.kind === 'folder' || entry.kind === 'drive' ? entry.name : entry.name.replace(/\.[^.]+$/, '');
    b.querySelector('span').textContent = entry.size ? size(entry.size) : '';
    b.addEventListener('click', () => open(entry));
    b.addEventListener('mouseenter', () => b.focus());
    b.addEventListener('focus', () => { remembered[l.path] = entry.path; b.scrollIntoView({ block: 'nearest' }); });
    b.entry = entry;
    return b;
  }));
  const back = [...list.children].find((b) => b.entry.path === remembered[l.path]);
  (back || list.firstChild)?.focus();
}

function open(entry) {
  if (entry.kind === 'folder' || entry.kind === 'drive') return show(entry.path);
  play(entry);
}

// ---- the player

let hideBar = 0;
function wake() {
  $('bar').classList.remove('away');
  clearTimeout(hideBar);
  if (playing && playing.kind === 'video') hideBar = setTimeout(() => { if (!video.paused) $('bar').classList.add('away'); }, 3500);
}

function play(entry) {
  playing = entry;
  player.hidden = false;
  $('note').hidden = true;
  $('name').textContent = entry.name.replace(/\.[^.]+$/, '');
  const isPhoto = entry.kind === 'image';
  photo.hidden = !isPhoto;
  video.hidden = entry.kind !== 'video';
  $('sound').hidden = entry.kind !== 'audio';
  document.querySelector('.row').hidden = isPhoto;
  if (isPhoto) {
    video.removeAttribute('src'); video.load();
    photo.src = fileUrl(entry);
  } else {
    photo.removeAttribute('src');
    video.src = fileUrl(entry);
    video.play().catch(() => {});
  }
  wake();
}

function close() {
  playing = null;
  video.pause();
  video.removeAttribute('src'); video.load();
  photo.removeAttribute('src');
  player.hidden = true;
  [...list.children].find((b) => b.entry.path === remembered[here.path])?.focus();
}

// the next or the one before of the same kind in this folder
function step(by) {
  const same = here.entries.filter((e) => e.kind === playing.kind);
  const next = same[same.findIndex((e) => e.path === playing.path) + by];
  if (next) { remembered[here.path] = next.path; play(next); }
  return !!next;
}

video.addEventListener('timeupdate', () => {
  $('now').textContent = clock(video.currentTime);
  $('total').textContent = clock(video.duration);
  $('done').style.transform = 'scaleX(' + (video.duration ? video.currentTime / video.duration : 0) + ')';
});
video.addEventListener('ended', () => { if (!step(1)) close(); });
video.addEventListener('error', () => {
  if (!playing || playing.kind === 'image') return;
  $('note').textContent = 'This file cannot be played. The browser does not know its format.';
  $('note').hidden = false;
});
video.addEventListener('pause', wake);
player.addEventListener('mousemove', wake);
player.addEventListener('click', () => { if (playing && playing.kind !== 'image') toggle(); });
const toggle = () => (video.paused ? video.play().catch(() => {}) : video.pause());
const skip = (s) => { if (Number.isFinite(video.duration)) video.currentTime = Math.max(0, Math.min(video.duration - 1, video.currentTime + s)); };

document.addEventListener('keydown', (e) => {
  if (playing) {
    wake();
    const photoUp = playing.kind === 'image';
    if (e.key === 'Escape' || e.key === 'Backspace') close();
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'MediaPlayPause') { if (!photoUp) toggle(); }
    else if (e.key === 'ArrowRight') photoUp ? step(1) : skip(10);
    else if (e.key === 'ArrowLeft') photoUp ? step(-1) : skip(-10);
    else if (e.key === 'ArrowUp') { if (!photoUp) skip(60); }
    else if (e.key === 'ArrowDown') { if (!photoUp) skip(-60); }
    else return;
    return e.preventDefault();
  }
  const all = [...list.children];
  const i = all.indexOf(document.activeElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, (i < 0 ? 0 : i) + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  } else if (e.key === 'ArrowRight' && i >= 0) {
    e.preventDefault(); open(all[i].entry);
  } else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'ArrowLeft') {
    e.preventDefault();
    if (here && here.up) show(here.up); else if (e.key !== 'ArrowLeft') fetch('/api/home');
  }
});

show('/');
// a stick that is plugged in or pulled out while the list of drives is showing
setInterval(() => { if (!playing && here && here.path === '/') show('/'); }, 4000);
