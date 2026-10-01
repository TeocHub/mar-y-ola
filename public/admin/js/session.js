// public/admin/js/session.js
// -----------------------------------------------------------------------------
// Se incluye en todas las páginas del admin. Verifica que la sesión siga
// activa (por si expiró) y agrega un enlace "Cerrar sesión" a la barra de
// navegación. El servidor ya bloquea el HTML si no hay sesión (ver
// server.js), esto es sólo una comprobación extra + la UI de logout.
// -----------------------------------------------------------------------------
(function () {
  const PAGINAS_SOLO_ADMIN = ['dashboard.html', 'clientes.html', 'descuentos.html', 'reportes.html', 'usuarios.html'];

  async function verificarSesion() {
    try {
      const res = await fetch('/api/auth/admin/sesion');
      const data = await res.json();
      if (!data.admin) { window.location.href = 'login.html'; return; }
      aplicarPermisosPorRol(data.admin.rol);
    } catch (err) { /* si falla la red, no forzamos nada */ }
  }

  // Un vendedor sólo debería ver lo que puede usar: POS y Productos. El
  // servidor ya bloquea el acceso real (ver server.js); esto es sólo para
  // que la interfaz no le muestre botones/enlaces a páginas que igual no
  // podría abrir.
  function aplicarPermisosPorRol(rol) {
    if (rol === 'admin') return;
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href').split('#')[0];
      if (PAGINAS_SOLO_ADMIN.includes(href)) a.remove();
    });
    document.querySelectorAll('button[id^="ir"]').forEach((btn) => {
      const destino = { irDashboard: 'dashboard.html', irClientes: 'clientes.html', irDescuentos: 'descuentos.html', irReportes: 'reportes.html' }[btn.id];
      if (destino) btn.remove();
    });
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
