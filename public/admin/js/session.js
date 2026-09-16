// public/admin/js/session.js
// -----------------------------------------------------------------------------
// Se incluye en todas las páginas del admin. Verifica que la sesión siga
// activa (por si expiró) y agrega un enlace "Cerrar sesión" a la barra de
// navegación. El servidor ya bloquea el HTML si no hay sesión (ver
// server.js), esto es sólo una comprobación extra + la UI de logout.
// -----------------------------------------------------------------------------
(function () {
  async function verificarSesion() {
    try {
      const res = await fetch('/api/auth/admin/sesion');
      const data = await res.json();
      if (!data.admin) window.location.href = 'login.html';
    } catch (err) { /* si falla la red, no forzamos nada */ }
  }

  function agregarBotonSalir() {
    const nav = document.querySelector('.pos-header__nav');
    const contenedor = nav || document.querySelector('.gate__box');
    if (!contenedor) return;

    const a = document.createElement('a');
    a.href = '#';
    a.textContent = 'Cerrar sesión';
    if (!nav) a.className = 'link-salir-gate';
    a.addEventListener('click', async (e) => {
      e.preventDefault();
      await fetch('/api/auth/admin/logout', { method: 'POST' });
      window.location.href = 'login.html';
    });
    contenedor.appendChild(a);
  }

  document.addEventListener('DOMContentLoaded', () => {
    agregarBotonSalir();
    verificarSesion();
  });
})();
