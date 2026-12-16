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
  window.__tvboxPress = (down) => {
    if (!dot) return;
    const d = down ? 18 : 26;
    dot.style.width = dot.style.height = d + 'px';
    dot.style.margin = -d / 2 + 'px 0 0 ' + -d / 2 + 'px';
  };
})();
