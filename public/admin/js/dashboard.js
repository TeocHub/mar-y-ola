// public/admin/js/dashboard.js
// -----------------------------------------------------------------------------
// Panel del dueño. Combina una vista general (todos los canales) con dos
// tarjetas de cuadre de caja INDEPENDIENTES — Decoarte y Candelería — cada
// una con su propio botón "Cerrar caja" que sólo afecta sus propias ventas
// físicas sin cerrar. Se refresca en vivo con 'venta:nueva', 'caja:cerrada'
// y 'productos:actualizados' por Socket.io.
// -----------------------------------------------------------------------------

const socket = io();
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
const vendedorId = localStorage.getItem('mo_vendedor_id') || null;

async function cargarTodo() {
  await Promise.all([
    cargarResumenGeneral(),
    cargarCaja('decoarte'),
    cargarCaja('candeleria'),
  ]);
}

// ---------------------------------------------------------------------------
// KPIs generales
// ---------------------------------------------------------------------------
async function cargarResumenGeneral() {
  const res = await fetch('/api/admin/dashboard/resumen');
  const data = await res.json();

  document.getElementById('kpiTotalDia').textContent = clp(data.total_dia);
  document.getElementById('kpiCantidadVentas').textContent = `${data.cantidad_ventas} ventas`;

  const online = data.ventasOnlineVsFisica.find((v) => v.tipo === 'online');
  const fisica = data.ventasOnlineVsFisica.find((v) => v.tipo === 'fisica');
  document.getElementById('kpiOnline').textContent = clp(online ? online.total : 0);
  document.getElementById('kpiFisica').textContent = clp(fisica ? fisica.total : 0);

  pintarStock(data.stockBajo);
  pintarVentas(data.ultimasVentas);
}

function pintarStock(stockBajo) {
  const body = document.getElementById('stockBody');
  body.innerHTML = stockBajo.length
    ? stockBajo.map((p) => `
        <tr class="${p.stock === 0 ? 'row--sin-stock' : 'row--stock-bajo'}">
          <td>${p.nombre}</td>
          <td>${p.departamento === 'decoarte' ? 'Decoarte' : 'Candelería'}</td>
          <td>${p.categoria}</td>
          <td><strong>${p.stock}</strong></td>
        </tr>`).join('')
    : '<tr><td colspan="4">Todo el inventario está sobre el mínimo. ✅</td></tr>';
}

function pintarVentas(ventas) {
  const body = document.getElementById('ventasBody');
  body.innerHTML = ventas.length
    ? ventas.map((v) => `
        <tr>
          <td>#${v.id}</td>
          <td>${new Date(v.fecha).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}</td>
          <td>${v.canal === 'store' ? 'Tienda online' : 'POS físico'}</td>
          <td>${v.departamento ? (v.departamento === 'decoarte' ? 'Decoarte' : 'Candelería') : '—'}</td>
          <td>${v.metodo_pago === 'mercadopago' ? 'Mercado Pago' : 'Efectivo/Transf.'}</td>
          <td>${clp(v.total)}</td>
        </tr>`).join('')
    : '<tr><td colspan="6">Todavía no hay ventas hoy.</td></tr>';
}

// ---------------------------------------------------------------------------
// Cuadre de caja por departamento
// ---------------------------------------------------------------------------
async function cargarCaja(departamento) {
  const res = await fetch(`/api/admin/caja/resumen?departamento=${departamento}`);
  const data = await res.json();

  document.getElementById(`${departamento}Total`).textContent = clp(data.total);
  document.getElementById(`${departamento}MP`).textContent = clp(data.total_mercadopago);
  document.getElementById(`${departamento}EF`).textContent = clp(data.total_efectivo_transferencia);
  document.getElementById(`${departamento}Cantidad`).textContent = `${data.cantidad_ventas} venta${data.cantidad_ventas === 1 ? '' : 's'} sin cerrar`;

  const btnCerrar = document.getElementById(`${departamento}Cerrar`);
  btnCerrar.disabled = data.cantidad_ventas === 0;

  await cargarHistorial(departamento);
}

async function cargarHistorial(departamento) {
  const res = await fetch(`/api/admin/caja/historial?departamento=${departamento}&limite=10`);
  const historial = await res.json();
  const cont = document.getElementById(`${departamento}Historial`);
  cont.innerHTML = historial.length
    ? historial.map((c) => `
        <div class="historial-item">
          <span>${new Date(c.fecha).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
          <span>${c.cantidad_ventas} ventas</span>
          <strong>${clp(c.total)}</strong>
        </div>`).join('')
    : '<p class="cart-empty">Todavía no hay cierres registrados.</p>';
}

function configurarCierre(departamento) {
  document.getElementById(`${departamento}Cerrar`).addEventListener('click', async () => {
    const nombre = departamento === 'decoarte' ? 'Decoarte (Tienda / La Bota)' : 'Candelería (Atelier)';
    const confirmado = window.confirm(
      `¿Cerrar la caja de ${nombre} ahora?\n\nEsto suma todas las ventas físicas pendientes de este departamento y las deja marcadas como cerradas. Las ventas de ${departamento === 'decoarte' ? 'Candelería' : 'Decoarte'} NO se ven afectadas.`
    );
    if (!confirmado) return;

    const msgEl = document.getElementById(`${departamento}Msg`);
    msgEl.textContent = 'Cerrando…';
    msgEl.className = 'caja-card__nota';

    try {
      const res = await fetch('/api/admin/caja/cerrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ departamento, cerrado_por: vendedorId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        msgEl.textContent = data.error || 'No se pudo cerrar la caja.';
        msgEl.className = 'caja-card__nota caja-card__nota--error';
        return;
      }
      msgEl.textContent = `Caja cerrada: ${clp(data.cierre.total)} en ${data.cierre.cantidad_ventas} ventas.`;
      msgEl.className = 'caja-card__nota caja-card__nota--ok';
      await cargarCaja(departamento);
    } catch (err) {
      msgEl.textContent = 'Error de conexión con el servidor.';
      msgEl.className = 'caja-card__nota caja-card__nota--error';
    }
  });
}

configurarCierre('decoarte');
configurarCierre('candeleria');

// ---------------------------------------------------------------------------
// Tiempo real
// ---------------------------------------------------------------------------
socket.on('venta:nueva', cargarTodo);
socket.on('caja:cerrada', cargarTodo);
socket.on('productos:actualizados', cargarResumenGeneral);
socket.on('catalogo:actualizado', cargarResumenGeneral);

cargarTodo();
