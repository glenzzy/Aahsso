/* Privacy Policy and Terms: English / French switch (?lang=fr, the saved choice, or the browser's language) */
(function () {
  const q = new URLSearchParams(location.search).get('lang');
  let saved = ''; try { saved = localStorage.getItem('aahsso-lang') || ''; } catch (e) { /* private mode */ }
  const pick = (l) => (l === 'fr' || l === 'en' ? l : '');
  const lang = pick(q) || pick(saved) || (/^fr\b/i.test(navigator.language || '') ? 'fr' : 'en');
  const set = (l) => {
    document.documentElement.dataset.lang = l; document.documentElement.lang = l;
    document.querySelectorAll('[data-setlang]').forEach((b) => b.classList.toggle('on', b.dataset.setlang === l));
    const t = document.querySelector('[lang-title="' + l + '"]'); if (t) document.title = t.textContent;
    try { localStorage.setItem('aahsso-lang', l); } catch (e) { /* private mode */ }
  };
  set(lang);
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-setlang]'); if (b) set(b.dataset.setlang); });
})();
