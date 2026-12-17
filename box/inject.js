// Runs inside every page the box shows. Two jobs:
//  - draw the pointer, because the browser is steered without a real mouse
//  - tell the service when a text field is selected, so the phone can show its keyboard
//
// It is added by the service through the browser's control channel, so it also
// runs on pages that do not allow other scripts.

(() => {
  if (window.__tvboxReady) return;
  window.__tvboxReady = true;

  const report = (data) => { try { window.__tvbox(JSON.stringify(data)); } catch (e) { /* service not listening */ } };

  // text fields
  const TEXT = ['text', 'search', 'url', 'email', 'password', 'number', 'tel', ''];
  const typing = (el) => !!el && (
    (el.tagName === 'INPUT' && TEXT.includes((el.getAttribute('type') || '').toLowerCase()) && !el.readOnly) ||
    (el.tagName === 'TEXTAREA' && !el.readOnly) || el.isContentEditable);
  let last = null;
  const check = () => {
    const now = typing(document.activeElement);
    if (now !== last) { last = now; report({ typing: now }); }
  };
  document.addEventListener('focusin', check, true);
  document.addEventListener('focusout', () => setTimeout(check, 0), true);

  if (window.top !== window) return;

  // YouTube's TV layout picks thumbnails made for a small tile and stretches them, which
  // looks grainy on a large screen. Each one is swapped for the 720p picture of the same
  // video once that has loaded. Videos without one keep what they had.
  if (location.hostname === 'www.youtube.com' && location.pathname.startsWith('/tv')) {
    const SMALL = /i\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\/(?:hq|mq|sd)default(_[a-z0-9_]+)?\.(?:jpg|webp)/;
    const better = new Map();    // small address -> large address, or '' when there is none
    const waiting = new Map();   // small address -> tiles showing it while the large one loads
    const sharpen = (el) => {
      const now = el.style && el.style.backgroundImage;
      if (!now || now.indexOf('ytimg.com/vi') < 0) return;
      const known = better.get(now);
      if (known !== undefined) { if (known) el.style.backgroundImage = known; return; }
      if (waiting.has(now)) { waiting.get(now).push(el); return; }
      const m = now.match(SMALL);
      if (!m) return;
      waiting.set(now, [el]);
      const large = 'url("https://i.ytimg.com/vi/' + m[1] + '/hq720' + (m[2] || '') + '.jpg")';
      const img = new Image();
      const done = (ok) => {
        better.set(now, ok ? large : '');
        for (const tile of waiting.get(now)) if (ok && tile.style.backgroundImage === now) tile.style.backgroundImage = large;
        waiting.delete(now);
      };
      img.onload = () => done(img.naturalWidth >= 640);
      img.onerror = () => done(false);
      img.src = large.slice(5, -2);
    };
    new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === 'attributes') sharpen(c.target);
        else for (const n of c.addedNodes) {
          if (n.nodeType !== 1) continue;
          sharpen(n);
          for (const el of n.querySelectorAll('[style*="ytimg"]')) sharpen(el);
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  }

  // films: when a large video starts, tell the service. For apps that ask for it, the
  // service answers by calling __tvboxFill, which makes the player cover the whole page,
  // so the site's menus are not left around the picture. The player around the video is
  // what grows, so its own controls come along. A style does it, because a page is not
  // always allowed to go full screen by itself.
  let film = null, filled = null, watch = 0;
  document.addEventListener('playing', (e) => {
    const v = e.target;
    if (!v || v.tagName !== 'VIDEO' || filled || document.fullscreenElement) return;
    if (v.getBoundingClientRect().width < window.innerWidth * 0.5) return;
    film = v;
    report({ film: true });
  }, true);
  const unfill = () => {
    clearInterval(watch);
    if (filled) filled.classList.remove('__tvbox_fill');
    document.documentElement.classList.remove('__tvbox_filled');
    filled = null;
  };
  window.__tvboxFill = () => {
    if (!film || !film.isConnected || filled) return;
    if (!document.getElementById('__tvbox_style')) {
      const style = document.createElement('style');
      style.id = '__tvbox_style';
      style.textContent = '.__tvbox_fill{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;' +
        'max-width:none!important;max-height:none!important;margin:0!important;z-index:2147483646!important;background:#000!important}' +
        'html.__tvbox_filled{overflow:hidden!important}';
      document.head.appendChild(style);
    }
    const size = film.getBoundingClientRect();
    filled = film;
    for (let up = film.parentElement; up && up !== document.body; up = up.parentElement) {
      const r = up.getBoundingClientRect();
      if (r.width > size.width * 1.1 || r.height > size.height * 1.1) break;
      filled = up;
    }
    filled.classList.add('__tvbox_fill');
    document.documentElement.classList.add('__tvbox_filled');
    // sites change page without loading a new one, so watch for the film going away
    const page = location.pathname;
    watch = setInterval(() => { if (!film.isConnected || location.pathname !== page) unfill(); }, 500);
  };

  // the pointer, only in the top page
  let dot = null, hide = 0;
  const make = () => {
    dot = document.createElement('div');
    dot.setAttribute('aria-hidden', 'true');
    const s = dot.style;
    s.position = 'fixed'; s.left = '0'; s.top = '0'; s.width = '26px'; s.height = '26px';
    s.margin = '-13px 0 0 -13px'; s.borderRadius = '50%'; s.boxSizing = 'border-box';
    s.background = 'rgba(255,255,255,0.92)'; s.border = '3px solid #0E1220';
    s.boxShadow = '0 0 0 2px rgba(255,255,255,0.55), 0 4px 14px rgba(0,0,0,0.45)';
    s.zIndex = '2147483647'; s.pointerEvents = 'none'; s.opacity = '0';
    s.transition = 'opacity 0.25s, width 0.08s, height 0.08s, margin 0.08s';
    s.willChange = 'transform';
  };
  const home = () => document.fullscreenElement && document.fullscreenElement.tagName !== 'VIDEO' ? document.fullscreenElement : document.documentElement;
  const place = () => { if (dot && dot.parentNode !== home()) home().appendChild(dot); };
  document.addEventListener('fullscreenchange', place);

  window.__tvboxMove = (x, y) => {
    if (!document.documentElement) return;
    if (!dot) make();
    place();
    dot.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    // a page can ask for the pointer not to be drawn, as the games do while a round is on
    if (window.__tvboxNoPointer) { dot.style.opacity = '0'; return; }
    dot.style.opacity = '1';
    clearTimeout(hide);
    hide = setTimeout(() => { dot.style.opacity = '0'; }, 4000);
  };
  window.__tvboxRest = () => { clearTimeout(hide); if (dot) dot.style.opacity = '0'; };

  // Where a film is, shown for a moment while the phone winds it back or forward.
  let wind = null, windFill = null, windText = null, windHide = 0;
  const clock = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  window.__tvboxSeek = (at, of) => {
    if (!document.documentElement) return;
    if (!wind) {
      wind = document.createElement('div');
      wind.style.cssText = 'position:fixed;left:50%;bottom:6vh;z-index:2147483646;transform:translateX(-50%);display:flex;align-items:center;gap:1.1vw;' +
        'padding:0.9vw 1.5vw;border-radius:5vw;background:rgba(14,18,32,0.88);border:0.1vw solid #2A3350;box-shadow:0 1vw 2.4vw rgba(0,0,0,0.5);' +
        'color:#F5F1E8;font:600 1.2vw/1 Inter,system-ui,sans-serif;pointer-events:none;opacity:0;transition:opacity 0.25s';
      const track = document.createElement('div');
      track.style.cssText = 'width:30vw;height:0.5vw;border-radius:1vw;background:#2A3350;overflow:hidden';
      windFill = document.createElement('div');
      windFill.style.cssText = 'height:100%;border-radius:1vw;background:#FFC533';
      track.appendChild(windFill);
      windText = document.createElement('span');
      windText.style.cssText = 'min-width:9vw;text-align:right;font-variant-numeric:tabular-nums';
      wind.append(track, windText);
    }
    if (wind.parentNode !== home()) home().appendChild(wind);
    windFill.style.width = (of > 0 ? Math.min(100, at / of * 100) : 0) + '%';
    windText.textContent = clock(at) + ' / ' + clock(of);
    wind.style.opacity = '1';
    clearTimeout(windHide);
    windHide = setTimeout(() => { wind.style.opacity = '0'; }, 1800);
  };

  // The volume, shown for a moment at the bottom of the screen when the phone changes it.
  let loud = null, loudFill = null, loudText = null, loudHide = 0;
  window.__tvboxVolume = (level, muted) => {
    if (!document.documentElement) return;
    if (!loud) {
      loud = document.createElement('div');
      loud.style.cssText = 'position:fixed;left:50%;bottom:6vh;z-index:2147483646;transform:translateX(-50%);display:flex;align-items:center;gap:1.1vw;' +
        'padding:0.9vw 1.5vw;border-radius:5vw;background:rgba(14,18,32,0.88);border:0.1vw solid #2A3350;box-shadow:0 1vw 2.4vw rgba(0,0,0,0.5);' +
        'color:#F5F1E8;font:600 1.2vw/1 Inter,system-ui,sans-serif;pointer-events:none;opacity:0;transition:opacity 0.25s';
      const track = document.createElement('div');
      track.style.cssText = 'width:16vw;height:0.5vw;border-radius:1vw;background:#2A3350;overflow:hidden';
      loudFill = document.createElement('div');
      loudFill.style.cssText = 'height:100%;border-radius:1vw;background:#14C8A0;transition:width 0.12s';
      track.appendChild(loudFill);
      loudText = document.createElement('span');
      loudText.style.cssText = 'min-width:3.2vw;text-align:right;font-variant-numeric:tabular-nums';
      loud.append(track, loudText);
    }
    if (loud.parentNode !== home()) home().appendChild(loud);
    loudFill.style.width = (muted ? 0 : level) + '%';
    loudText.textContent = muted ? 'Muted' : level;
    loud.style.opacity = '1';
    clearTimeout(loudHide);
    loudHide = setTimeout(() => { loud.style.opacity = '0'; }, 1800);
  };
  window.__tvboxPress = (down) => {
    if (!dot) return;
    const d = down ? 18 : 26;
    dot.style.width = dot.style.height = d + 'px';
    dot.style.margin = -d / 2 + 'px 0 0 ' + -d / 2 + 'px';
  };
})();
