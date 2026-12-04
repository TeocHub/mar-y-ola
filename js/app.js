// js/app.js — piezas comunes: barra superior, sesión, llamadas a la API y avisos.
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
  const clpDec = (n) => { n = Number(n) || 0; return '$' + n.toLocaleString('es-CL', { maximumFractionDigits: n < 10 ? 2 : n < 100 ? 1 : 0 }); };
  const num = (v) => { if (typeof v === 'number') return v; const n = parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

  // Sin servidor: todo se resuelve en este dispositivo (js/store.js).
  async function api(url, opt = {}) { return window.STORE.api(url, opt); }

  let tt;
  function toast(text) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800);
  }

  const LINKS = [['index.html', 'Inicio'], ['cotizador.html', 'Cotizaciones'], ['costeo.html', 'Costeo y precios'], ['datos.html', 'Respaldo']];
  function nav() {
    let here = location.pathname.split('/').pop() || 'index.html';
    const el = document.createElement('nav');
    el.className = 'nav';
    el.innerHTML = `<a class="mark" href="index.html"><img src="img/logo.jpg" alt=""><b>Mar y Ola</b></a>
      <div class="links">${LINKS.map(([h, t]) => `<a href="${h}"${h === here ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</div>`;
    document.body.prepend(el);
    const b = document.createElement('button');
    b.className = 'tema'; b.type = 'button';
    el.appendChild(b);
    pintarTema(b);
    const act = el.querySelector('[aria-current]');
    if (act) { const l = el.querySelector('.links'); l.scrollLeft = act.offsetLeft - (l.clientWidth - act.offsetWidth) / 2; }
    b.addEventListener('click', () => {
      const orden = ['auto', 'light', 'dark'];
      const sig = orden[(orden.indexOf(temaActual()) + 1) % orden.length];
      try { if (sig === 'auto') localStorage.removeItem('myo_tema'); else localStorage.setItem('myo_tema', sig); } catch (e) { /* sin almacenamiento */ }
      aplicarTema(); pintarTema(b);
      toast(sig === 'auto' ? 'Tema automático: sigue al dispositivo' : sig === 'light' ? 'Tema claro' : 'Tema oscuro');
    });
  }

  // Tema: automático (según el dispositivo), claro u oscuro.
  const ICONOS = {
    auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
    dark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  };
  const NOMBRE = { auto: 'automático', light: 'claro', dark: 'oscuro' };
  function temaActual() { try { return localStorage.getItem('myo_tema') || 'auto'; } catch (e) { return 'auto'; } }
  function aplicarTema() {
    const t = temaActual();
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    const oscuro = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.removeAttribute('media'); m.content = oscuro ? '#1d1b18' : '#faf8f4'; });
  }
  function pintarTema(b) {
    const t = temaActual();
    b.innerHTML = ICONOS[t];
    b.title = 'Tema ' + NOMBRE[t] + ' (toca para cambiar)';
    b.setAttribute('aria-label', 'Cambiar tema. Ahora: ' + NOMBRE[t]);
  }
  aplicarTema();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarTema);

  // Nombre de quien usa este dispositivo (opcional, se pone en «Respaldo»).
  let nombre = '';
  try { nombre = localStorage.getItem('myo_nombre') || ''; } catch (e) { /* sin almacenamiento */ }
  const sesion = Promise.resolve({ nombre });

  // Funciona sin conexión y se puede instalar en la pantalla de inicio.
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nav); else nav();

  window.MYO = { esc, clp, clpDec, num, api, toast, sesion };
})();
