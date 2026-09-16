// public/admin/js/clientes.js
const socket = io();
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
let clientes = [];

async function cargarPedidos() {
  const res = await fetch('/api/admin/pedidos');
  const pedidos = await res.json();
  const body = document.getElementById('pedidosBody');
  body.innerHTML = pedidos.length
    ? pedidos.map((p) => `
        <tr>
          <td>#${p.id}</td>
          <td>${new Date(p.fecha).toLocaleDateString('es-CL')}</td>
          <td>${p.cliente_nombre || 'Invitado'}${p.cliente_email ? `<br><span class="celda-secundaria">${p.cliente_email}</span>` : ''}</td>
          <td>${p.metodo_entrega === 'despacho' ? 'Despacho' : p.metodo_entrega === 'retiro' ? 'Retiro en tienda' : '—'}</td>
          <td>${p.direccion_entrega ? `${p.direccion_entrega}${p.comuna_entrega ? `, ${p.comuna_entrega}` : ''}` : '—'}</td>
          <td>${p.telefono_contacto || '—'}</td>
          <td>${clp(p.total)}</td>
        </tr>`).join('')
    : '<tr><td colspan="7">Todavía no hay pedidos de la tienda online.</td></tr>';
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

cargarPedidos();
cargarClientes();
