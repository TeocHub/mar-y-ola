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
  }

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
