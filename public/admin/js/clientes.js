// public/admin/js/clientes.js
const socket = io();
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
let clientes = [];

const ESTADO_PAGO_LABEL = {
  confirmado: '✅ Confirmado',
  pendiente_transferencia: '⏳ Pendiente',
  rechazado: '✕ Rechazado',
};

async function cargarPendientes() {
  const res = await fetch('/api/admin/pedidos/pendientes');
  const pendientes = await res.json();
  const panel = document.getElementById('pendientesPanel');
  const body = document.getElementById('pendientesBody');

  panel.hidden = pendientes.length === 0;
  body.innerHTML = pendientes.map((p) => `
    <tr>
      <td>#${p.id}</td>
      <td>${new Date(p.fecha).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
      <td>${p.cliente_nombre || p.nombre_contacto || 'Invitado'}</td>
      <td>${p.telefono_contacto || p.cliente_telefono || '—'}</td>
      <td>${clp(p.total)}</td>
      <td>
        <button data-confirmar="${p.id}" class="btn-reactivar">Confirmar pago</button>
        <button data-rechazar="${p.id}" class="btn-baja">Rechazar</button>
      </td>
    </tr>`).join('');

  body.querySelectorAll('[data-confirmar]').forEach((b) => b.addEventListener('click', () => confirmarPago(Number(b.dataset.confirmar))));
  body.querySelectorAll('[data-rechazar]').forEach((b) => b.addEventListener('click', () => rechazarPago(Number(b.dataset.rechazar))));
}

async function confirmarPago(id) {
  if (!confirm(`¿Confirmar que llegó el pago del pedido #${id}? Esto suma los puntos al socio (si tiene cuenta) y prepara el envío.`)) return;
  await fetch(`/api/admin/pedidos/${id}/confirmar-pago`, { method: 'POST' });
  cargarPendientes();
  cargarPedidos();
}

async function rechazarPago(id) {
  if (!confirm(`¿Rechazar el pedido #${id}? Esto repone el stock reservado y anula la venta — hazlo sólo si el comprobante nunca llegó o no corresponde.`)) return;
  await fetch(`/api/admin/pedidos/${id}/rechazar-pago`, { method: 'POST' });
  cargarPendientes();
  cargarPedidos();
}

async function cargarPedidos() {
  const res = await fetch('/api/admin/pedidos');
  const pedidos = await res.json();
  const body = document.getElementById('pedidosBody');
  body.innerHTML = pedidos.length
    ? pedidos.map((p) => `
        <tr>
          <td>#${p.id}</td>
          <td>${new Date(p.fecha).toLocaleDateString('es-CL')}</td>
          <td>${p.cliente_nombre || p.nombre_contacto || 'Invitado'}${p.cliente_email ? `<br><span class="celda-secundaria">${p.cliente_email}</span>` : ''}</td>
          <td>${p.metodo_entrega === 'despacho' ? 'Despacho' : p.metodo_entrega === 'retiro' ? 'Retiro en tienda' : '—'}</td>
          <td>${p.direccion_entrega ? `${p.direccion_entrega}${p.comuna_entrega ? `, ${p.comuna_entrega}` : ''}` : '—'}</td>
          <td>${p.telefono_contacto || '—'}</td>
          <td>${clp(p.total)}</td>
          <td>${ESTADO_PAGO_LABEL[p.estado_pago] || p.estado_pago}</td>
        </tr>`).join('')
    : '<tr><td colspan="8">Todavía no hay pedidos de la tienda online.</td></tr>';
}

async function cargarClientes() {
  const res = await fetch('/api/admin/clientes');
  clientes = await res.json();
  renderClientes();
}

function renderClientes() {
  const texto = document.getElementById('buscadorClientes').value.trim().toLowerCase();
  const filtrados = texto
    ? clientes.filter((c) => `${c.nombre} ${c.email} ${c.rut || ''}`.toLowerCase().includes(texto))
    : clientes;

  const body = document.getElementById('clientesBody');
  body.innerHTML = filtrados.length
    ? filtrados.map((c) => `
        <tr>
          <td>${c.nombre}</td>
          <td>${c.email}</td>
          <td>${c.rut || '—'}</td>
          <td>${c.telefono || '—'}</td>
          <td>${c.comuna || '—'}</td>
          <td><strong>${c.puntos}</strong></td>
          <td>${new Date(c.creado_en).toLocaleDateString('es-CL')}</td>
        </tr>`).join('')
    : '<tr><td colspan="7">Sin resultados.</td></tr>';
}

document.getElementById('buscadorClientes').addEventListener('input', renderClientes);

socket.on('venta:nueva', cargarPedidos);
socket.on('venta:nueva', cargarClientes);
socket.on('venta:nueva', cargarPendientes);

cargarPendientes();
cargarPedidos();
cargarClientes();
