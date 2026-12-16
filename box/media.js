// Films, music and photos from USB sticks and drives plugged into the box.
//
// The home for these is wherever Linux mounts them. Other folders can be named
// in TVBOX_MEDIA or with --media, separated the way PATH is. Pages never see
// real paths: a file is known as /<number of the drive>/<path inside it>.

const fs = require('fs');
const path = require('path');

const KINDS = {
  video: ['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi'],
  audio: ['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wav'],
  image: ['.jpg', '.jpeg', '.png', '.webp', '.gif'],
};
const TYPES = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
};
const kindOf = (name) => Object.keys(KINDS).find((k) => KINDS[k].includes(path.extname(name).toLowerCase()));
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const folders = (dir) => {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)); } catch (e) { return []; }
};

class Media {
  constructor({ extra = '', fallback = '' } = {}) {
    this.extra = extra.split(path.delimiter).map((s) => s.trim()).filter(Boolean);
    this.fallback = fallback;
  }

  // The drives that are plugged in right now. Looked up each time, so a stick shows up without a restart.
  roots() {
    let found = [...this.extra];
    if (process.platform === 'linux') {
      // /media/<stick> on a system without a desktop, /media/<user>/<stick> and /run/media/<user>/<stick> with one
      for (const dir of folders('/media')) found.push(dir, ...folders(dir));
      for (const dir of folders('/run/media')) found.push(...folders(dir));
      found.push(...folders('/mnt'));
    }
    if (!found.length && this.fallback) found.push(this.fallback);
    const seen = new Set();
    const roots = [];
    for (const dir of found) {
      let real;
      try { real = fs.realpathSync(dir); if (!fs.statSync(real).isDirectory()) continue; } catch (e) { continue; }
      if (seen.has(real)) continue;
      seen.add(real);
      roots.push({ name: path.basename(real) || real, dir: real });
    }
    // a folder that only holds other drives, like /media/<user>, is not a drive itself
    return roots.filter((r) => !roots.some((o) => o !== r && path.dirname(o.dir) === r.dir));
  }

  // from /<number>/<path> to a real path, or null when it would leave the drive
  resolve(virtual) {
    const parts = String(virtual || '').split('/').filter(Boolean);
    const root = this.roots()[+parts[0]];
    if (!root || !/^\d+$/.test(parts[0])) return null;
    let real;
    try { real = fs.realpathSync(path.join(root.dir, ...parts.slice(1))); } catch (e) { return null; }
    return real === root.dir || real.startsWith(root.dir + path.sep) ? real : null;
  }

  list(virtual) {
    const roots = this.roots();
    const parts = String(virtual || '').split('/').filter(Boolean);
    if (!parts.length) {
      if (roots.length !== 1) return { path: '/', name: '', entries: roots.map((r, i) => ({ name: r.name, kind: 'drive', path: '/' + i })) };
      parts.push('0');   // one drive: show what is on it straight away
    }
    const here = '/' + parts.join('/');
    const dir = this.resolve(here);
    if (!dir) return null;
    let found;
    try { found = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
    const entries = [];
    for (const e of found) {
      if (e.name.startsWith('.') || e.name.startsWith('$') || e.name === 'System Volume Information') continue;
      if (e.isDirectory()) entries.push({ name: e.name, kind: 'folder', path: here + '/' + e.name });
      else if (e.isFile() && kindOf(e.name)) {
        let size = 0;
        try { size = fs.statSync(path.join(dir, e.name)).size; } catch (err) { /* gone already */ }
        entries.push({ name: e.name, kind: kindOf(e.name), path: here + '/' + e.name, size });
      }
    }
    entries.sort((a, b) => (a.kind === 'folder') === (b.kind === 'folder') ? byName(a.name, b.name) : a.kind === 'folder' ? -1 : 1);
    const top = parts.length === 1;
    return { path: here, name: top ? roots[+parts[0]].name : parts[parts.length - 1], up: top ? (roots.length === 1 ? null : '/') : '/' + parts.slice(0, -1).join('/'), entries };
  }

  // Pictures for the screensaver: what is in a folder called Photos or Pictures at the top of a drive.
  photos(limit = 300) {
    const out = [];
    const walk = (virtual, depth) => {
      const l = this.list(virtual);
      if (!l) return;
      for (const e of l.entries) {
        if (out.length >= limit) return;
        if (e.kind === 'image') out.push(e.path);
        else if (e.kind === 'folder' && depth < 2) walk(e.path, depth + 1);
      }
    };
    this.roots().forEach((r, i) => {
      for (const dir of folders(r.dir)) if (/^(photos|pictures)$/i.test(path.basename(dir))) walk('/' + i + '/' + path.basename(dir), 0);
    });
    return out;
  }

  // Sends a file, or the part of it the player asked for, which is how seeking works.
  serve(req, res, virtual) {
    const file = this.resolve(virtual);
    let stat;
    try { stat = file && fs.statSync(file); } catch (e) { stat = null; }
    if (!stat || !stat.isFile() || !kindOf(file)) { res.writeHead(404); return res.end('Not found'); }
    const head = { 'Content-Type': TYPES[path.extname(file).toLowerCase()], 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (!range || (range[1] === '' && range[2] === '')) {
      res.writeHead(200, { ...head, 'Content-Length': stat.size });
      return fs.createReadStream(file).pipe(res);
    }
    let start = range[1] === '' ? Math.max(0, stat.size - +range[2]) : +range[1];
    let end = range[1] === '' || range[2] === '' ? stat.size - 1 : Math.min(+range[2], stat.size - 1);
    if (start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }); return res.end(); }
    res.writeHead(206, { ...head, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${stat.size}` });
    fs.createReadStream(file, { start, end }).pipe(res);
  }
}

module.exports = { Media };
