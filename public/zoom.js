/* A photo, whole and as big as the screen allows (the online shop and the menu page): arrows, swipe, keys, tap outside or ✕ to close.
 * window.zoomPhotos(urls, at, alt) */
(function () {
  const css = '.zm{position:fixed;inset:0;z-index:100;background:rgba(10,14,20,.92);display:flex;align-items:center;justify-content:center;animation:zm-in .15s ease}' +
    '@keyframes zm-in{from{opacity:0}}' +
    '.zm img{max-width:calc(100vw - 32px);max-height:calc(100vh - 96px);object-fit:contain;display:block;border-radius:6px;background:#fff;box-shadow:0 10px 40px rgba(0,0,0,.4)}' +
    '.zm button{position:absolute;border:0;border-radius:50%;width:44px;height:44px;background:rgba(255,255,255,.92);color:#14202e;font:400 26px/1 system-ui,sans-serif;cursor:pointer;display:grid;place-items:center}' +
    '.zm button:hover{background:#fff}.zm .zm-x{top:14px;right:14px;font-size:22px}.zm .zm-l{left:14px;top:50%;transform:translateY(-50%)}.zm .zm-r{right:14px;top:50%;transform:translateY(-50%)}' +
    '.zm .zm-n{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);background:rgba(255,255,255,.15);color:#fff;border-radius:999px;padding:3px 12px;font:600 13px system-ui,sans-serif}';
  let st = null;
  function close() { if (!st) return; st.ov.remove(); document.removeEventListener('keydown', st.key, true); document.body.style.overflow = st.ovf; const f = st.back; st = null; if (f && f.focus) f.focus(); }
  window.zoomPhotos = function (urls, at, alt) {
    const L = (urls || []).filter(Boolean); if (!L.length) return; close();
    if (!document.getElementById('zmCss')) { const s = document.createElement('style'); s.id = 'zmCss'; s.textContent = css; document.head.appendChild(s); }
    let i = Math.max(0, Math.min(L.length - 1, at || 0));
    const ov = document.createElement('div'); ov.className = 'zm'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', alt || 'Photo');
    const draw = () => {
      ov.innerHTML = '<img alt="">' + '<button type="button" class="zm-x" aria-label="Close">✕</button>' +
        (L.length > 1 ? '<button type="button" class="zm-l" aria-label="Previous photo">‹</button><button type="button" class="zm-r" aria-label="Next photo">›</button><span class="zm-n">' + (i + 1) + ' / ' + L.length + '</span>' : '');
      const im = ov.querySelector('img'); im.src = L[i]; im.alt = alt || '';
      ov.querySelector('.zm-x').focus();
    };
    const go = (d) => { if (L.length < 2) return; i = (i + d + L.length) % L.length; draw(); };
    ov.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { e.stopPropagation(); if (b.classList.contains('zm-x')) close(); else go(b.classList.contains('zm-l') ? -1 : 1); return; } if (e.target === ov) close(); });
    let x0 = null;
    ov.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    ov.addEventListener('touchend', (e) => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(d) > 40) go(d < 0 ? 1 : -1); });
    // first in line for the keys: Esc closes only this, not the page under it
    const key = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); close(); } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.stopImmediatePropagation(); go(e.key === 'ArrowRight' ? 1 : -1); } };
    st = { ov, key, ovf: document.body.style.overflow, back: document.activeElement };
    document.addEventListener('keydown', key, true); document.body.style.overflow = 'hidden';
    document.body.appendChild(ov); draw();
  };
})();
