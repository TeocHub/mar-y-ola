// js/app.js — piezas comunes: barra superior, sesión, llamadas a la API y avisos.
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
  const clpDec = (n) => { n = Number(n) || 0; return '$' + n.toLocaleString('es-CL', { maximumFractionDigits: n < 10 ? 2 : n < 100 ? 1 : 0 }); };
  const num = (v) => { if (typeof v === 'number') return v; const n = parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };

  async function api(url, opt = {}) {
    const r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' }, opt));
    if (r.status === 401) { location.href = '/login.html'; throw new Error('Tu sesión terminó.'); }
    const d = await r.json().catch(() => ({ ok: false, error: 'Respuesta inválida del servidor.' }));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'Error ' + r.status);
    return d;
  }

  let tt;
  function toast(text) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800);
  }

  const LINKS = [['/', 'Inicio'], ['/cotizador.html', 'Cotizaciones'], ['/costeo.html', 'Costeo y precios'], ['/cuentas.html', 'Cuentas']];
  function nav() {
    const here = location.pathname === '/index.html' ? '/' : location.pathname;
    const el = document.createElement('nav');
    el.className = 'nav';
    el.innerHTML = `<a class="mark" href="/"><img src="/img/logo.jpg" alt=""><b>Mar y Ola</b></a>
      <div class="links">${LINKS.map(([h, t]) => `<a href="${h}"${h === here ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</div>
      <div class="me"><span id="yo"></span><button class="ghost" id="salir">Salir</button></div>`;
    document.body.prepend(el);
    el.querySelector('#salir').addEventListener('click', async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); } catch (e) { /* igual salimos */ }
      location.href = '/login.html';
    });
  }

  const sesion = fetch('/api/auth/sesion', { credentials: 'same-origin' }).then((r) => r.json()).then((d) => {
    if (!d.usuario) { location.href = '/login.html'; return null; }
    const yo = document.getElementById('yo'); if (yo) yo.textContent = d.usuario.nombre;
    return d.usuario;
  }).catch(() => null);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nav); else nav();

  window.MYO = { esc, clp, clpDec, num, api, toast, sesion };
})();
