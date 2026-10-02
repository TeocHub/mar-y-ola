// public/store/js/checkout.js
const socket = io();
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;

// Datos de contacto para el flujo de transferencia — reemplázalos por los
// reales del negocio en cuanto los tengan (también se muestran en el HTML).
const WHATSAPP_NUMERO = '56900000000'; // sin '+' ni espacios, formato wa.me

let items = [];
let clienteActual = null;
let direccionesGuardadas = [];
let codigoAplicado = null; // { codigo, monto }
let entrega = { metodo_entrega: 'retiro', nombre_contacto: '', telefono_contacto: '', direccion_entrega: '', comuna_entrega: '' };

// Misma regla que lib/precios.js: si la cantidad alcanza el mínimo
// configurado (del producto o de la variante elegida), se cobra el precio
// al por mayor. Se recalcula solo en el cliente para MOSTRAR el total antes
// de pagar — el servidor vuelve a calcularlo igual al confirmar, así que no
// hay forma de "engañar" el precio final.
function precioUnitarioItem(it) {
  const base = it.variante || it.producto;
  if (base.precio_mayorista && base.cantidad_mayorista && it.cantidad >= base.cantidad_mayorista) {
    return base.precio_mayorista;
  }
  return base.precio;
}

// ---------------------------------------------------------------------------
// Navegación entre pasos
// ---------------------------------------------------------------------------
function mostrarPaso(n) {
  document.querySelectorAll('.paso').forEach((el) => { el.hidden = true; });
  document.getElementById(`paso${n}`).hidden = false;
  document.querySelectorAll('.paso-pill').forEach((p) => p.classList.toggle('is-activo', Number(p.dataset.paso) === n));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// PASO 1 — Productos
// ---------------------------------------------------------------------------
async function cargarPaso1() {
  items = await carritoConProductos();
  renderPaso1();
}

function renderPaso1() {
  const cont = document.getElementById('carritoItems');
  cont.innerHTML = items.length ? items.map((it) => {
    const precioUnit = precioUnitarioItem(it);
    const esMayorista = precioUnit !== (it.variante || it.producto).precio;
    const nombreCompleto = it.variante ? `${it.producto.nombre} — ${it.variante.nombre}` : it.producto.nombre;
    return `
    <div class="cart-item" data-item="${it.clave}">
      <span class="cart-item__name">${nombreCompleto}${esMayorista ? ' <span class="chip-material">precio mayorista</span>' : ''}</span>
      <div class="cart-item__qty">
        <button data-dec="${it.clave}">−</button>
        <span>${it.cantidad}</span>
        <button data-inc="${it.clave}">+</button>
      </div>
      <span class="cart-item__price">${clp(precioUnit * it.cantidad)}</span>
      <button class="quitar-item" data-quitar="${it.clave}" title="Quitar">✕</button>
    </div>`;
  }).join('') : '<p class="cart-empty">Tu carrito está vacío. <a href="index.html">Ir a la tienda</a></p>';

  const subtotal = items.reduce((acc, it) => acc + precioUnitarioItem(it) * it.cantidad, 0);
  document.getElementById('subtotalLabel').textContent = clp(subtotal);
  document.getElementById('paso1Siguiente').disabled = items.length === 0;

  cont.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(b.dataset.inc, 1)));
  cont.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(b.dataset.dec, -1)));
  cont.querySelectorAll('[data-quitar]').forEach((b) => b.addEventListener('click', () => { carritoQuitar(b.dataset.quitar); cargarPaso1(); }));
}

function cambiarCantidad(clave, delta) {
  const it = items.find((x) => x.clave === clave);
  if (!it) return;
  const stockDisponible = it.variante ? it.variante.stock : it.producto.stock;
  const nueva = it.cantidad + delta;
  carritoSetCantidad(clave, Math.min(nueva, stockDisponible));
  cargarPaso1();
}

document.getElementById('paso1Siguiente').addEventListener('click', () => { prepararPaso2(); mostrarPaso(2); });

// ---------------------------------------------------------------------------
// PASO 2 — Entrega
// ---------------------------------------------------------------------------
async function prepararPaso2() {
  if (clienteActual) {
    document.getElementById('retiroNombre').value ||= clienteActual.nombre || '';
    document.getElementById('despachoNombre').value ||= clienteActual.nombre || '';
    document.getElementById('retiroTelefono').value ||= clienteActual.telefono || '';
    document.getElementById('despachoTelefono').value ||= clienteActual.telefono || '';
    await cargarDireccionesGuardadas();
  }
}

async function cargarDireccionesGuardadas() {
  const res = await fetch('/api/auth/cliente/direcciones');
  if (!res.ok) return;
  direccionesGuardadas = await res.json();
  const box = document.getElementById('direccionesGuardadasBox');
  if (direccionesGuardadas.length === 0) { box.innerHTML = ''; return; }

  box.innerHTML = `
    <p class="prod-form__row" style="margin-bottom:10px;">Elige una dirección guardada, o completa una nueva abajo</p>
    ${direccionesGuardadas.map((d) => `
      <label class="pay-method" style="margin-bottom:8px;">
        <input type="radio" name="direccion_guardada" value="${d.id}">
        <strong>${d.etiqueta || 'Dirección'}</strong> — ${d.direccion}${d.comuna ? `, ${d.comuna}` : ''}
      </label>`).join('')}
    <label class="pay-method" style="margin-bottom:14px;">
      <input type="radio" name="direccion_guardada" value="" checked> Escribir una dirección nueva
    </label>
  `;
  box.querySelectorAll('input[name="direccion_guardada"]').forEach((r) => r.addEventListener('change', () => {
    const d = direccionesGuardadas.find((x) => x.id === Number(r.value));
    if (d) {
      document.getElementById('despachoDireccion').value = d.direccion;
      document.getElementById('despachoComuna').value = d.comuna || '';
      if (d.telefono_contacto) document.getElementById('despachoTelefono').value = d.telefono_contacto;
    }
  }));
}

document.querySelectorAll('input[name="metodo_entrega"]').forEach((r) => {
  r.addEventListener('change', () => {
    const esDespacho = document.querySelector('input[name="metodo_entrega"]:checked').value === 'despacho';
    document.getElementById('bloqueRetiro').hidden = esDespacho;
    document.getElementById('bloqueDespacho').hidden = !esDespacho;
  });
});

document.getElementById('paso2Atras').addEventListener('click', () => mostrarPaso(1));

document.getElementById('paso2Siguiente').addEventListener('click', () => {
  const msg = document.getElementById('entregaMsg');
  msg.textContent = '';
  const metodo = document.querySelector('input[name="metodo_entrega"]:checked').value;

  if (metodo === 'retiro') {
    const nombre = document.getElementById('retiroNombre').value.trim();
    const telefono = document.getElementById('retiroTelefono').value.trim();
    if (!nombre || !telefono) { msg.textContent = 'Completa nombre y teléfono para el retiro.'; return; }
    entrega = { metodo_entrega: 'retiro', nombre_contacto: nombre, telefono_contacto: telefono, direccion_entrega: '', comuna_entrega: '' };
  } else {
    const nombre = document.getElementById('despachoNombre').value.trim();
    const telefono = document.getElementById('despachoTelefono').value.trim();
    const direccion = document.getElementById('despachoDireccion').value.trim();
    const comuna = document.getElementById('despachoComuna').value.trim();
    if (!nombre || !telefono || !direccion) { msg.textContent = 'Completa nombre, teléfono y dirección para el despacho.'; return; }
    entrega = { metodo_entrega: 'despacho', nombre_contacto: nombre, telefono_contacto: telefono, direccion_entrega: direccion, comuna_entrega: comuna };
  }

  prepararPaso3();
  mostrarPaso(3);
});

// ---------------------------------------------------------------------------
// PASO 3 — Pago
// ---------------------------------------------------------------------------
function subtotalActual() {
  return items.reduce((acc, it) => acc + precioUnitarioItem(it) * it.cantidad, 0);
}

function prepararPaso3() {
  const cuentaBox = document.getElementById('cuentaBox');
  if (clienteActual) {
    const puntosEstimados = Math.floor(subtotalActual() / 1000);
    cuentaBox.innerHTML = `<p class="pos-extra-msg ok">Comprando como <strong>${clienteActual.nombre}</strong> — ganarás ~${puntosEstimados} puntos con esta compra.</p>`;
  } else {
    cuentaBox.innerHTML = `<p class="pos-extra-msg">¿Ya tienes cuenta? <a href="login.html?volver=checkout.html">Inicia sesión</a> antes de pagar para sumar puntos con esta compra. También puedes seguir como invitado.</p>`;
  }
  actualizarTotal();
}

document.getElementById('paso3Atras').addEventListener('click', () => mostrarPaso(2));

document.querySelectorAll('input[name="metodo_pago"]').forEach((r) => {
  r.addEventListener('change', () => {
    document.getElementById('datosTransferencia').hidden = r.value !== 'efectivo_transferencia';
  });
});

function actualizarTotal() {
  const total = Math.max(0, subtotalActual() - (codigoAplicado ? codigoAplicado.monto : 0));
  document.getElementById('totalLabel').textContent = clp(total);
}

document.getElementById('aplicarCodigoBtn').addEventListener('click', async () => {
  const codigo = document.getElementById('codigoInput').value.trim();
  const msg = document.getElementById('codigoMsg');
  if (!codigo) { codigoAplicado = null; msg.textContent = ''; actualizarTotal(); return; }
  try {
    const res = await fetch(`/api/codigos/validar?codigo=${encodeURIComponent(codigo)}&subtotal=${subtotalActual()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      codigoAplicado = null; msg.textContent = data.error || 'Código inválido.'; msg.className = 'pos-extra-msg error'; actualizarTotal(); return;
    }
    codigoAplicado = { codigo: data.codigo, monto: data.monto };
    msg.textContent = `Descuento aplicado: −${clp(data.monto)}`; msg.className = 'pos-extra-msg ok';
    actualizarTotal();
  } catch { msg.textContent = 'Error de conexión.'; msg.className = 'pos-extra-msg error'; }
});

document.getElementById('confirmarPedidoBtn').addEventListener('click', async () => {
  const metodo_pago = document.querySelector('input[name="metodo_pago"]:checked').value;
  const btn = document.getElementById('confirmarPedidoBtn');
  const pagoMsg = document.getElementById('pagoMsg');
  pagoMsg.textContent = '';
  btn.disabled = true;
  document.getElementById('pagoLoading').hidden = false;

  // Si es tarjeta, simulamos el tiempo de respuesta de la pasarela. Una
  // transferencia no tiene "pasarela" que esperar — se confirma después,
  // manualmente, cuando llega el comprobante.
  if (metodo_pago === 'mercadopago') await new Promise((r) => setTimeout(r, 1200));

  try {
    const res = await fetch('/api/store/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: items.map((it) => ({ producto_id: it.producto.id, variante_id: it.variante ? it.variante.id : null, cantidad: it.cantidad })),
        metodo_pago,
        codigo_descuento: codigoAplicado ? codigoAplicado.codigo : null,
        ...entrega,
      }),
    });
    const data = await res.json();
    document.getElementById('pagoLoading').hidden = true;

    if (!res.ok || !data.ok) {
      pagoMsg.textContent = data.error || 'No se pudo procesar el pedido.';
      btn.disabled = false;
      return;
    }

    mostrarConfirmacion(data.venta);
    carritoVaciar();
  } catch (err) {
    document.getElementById('pagoLoading').hidden = true;
    pagoMsg.textContent = 'Error de conexión con el servidor.';
    btn.disabled = false;
  }
});

function mostrarConfirmacion(venta) {
  document.querySelectorAll('.paso').forEach((el) => { el.hidden = true; });
  document.querySelector('.pasos-indicador').hidden = true;
  const box = document.getElementById('pasoConfirmacion');
  box.hidden = false;

  if (venta.estado_pago === 'pendiente_transferencia') {
    const mensaje = encodeURIComponent(`Hola! Les envío el comprobante de mi pedido #${venta.id} por ${clp(venta.total)}.`);
    box.innerHTML = `
      <h1 style="font-size:1.3rem;">Pedido #${venta.id} recibido</h1>
      <p class="pos-extra-msg ok">Dejamos tu pedido reservado. Envíanos el comprobante de la transferencia por WhatsApp para confirmarlo — recién ahí preparamos el envío/retiro.</p>
      <p style="font-family:var(--font-display); font-size:1.4rem; color:var(--ocean-900);">Total: ${clp(venta.total)}</p>
      <a class="btn btn--primary" href="https://wa.me/${WHATSAPP_NUMERO}?text=${mensaje}" target="_blank" rel="noopener">Enviar comprobante por WhatsApp</a>
      <p style="margin-top:18px;"><a href="index.html">Volver a la tienda</a></p>
    `;
  } else {
    box.innerHTML = `
      <h1 style="font-size:1.3rem;">¡Pago aprobado!</h1>
      <p class="pos-extra-msg ok">Pedido #${venta.id} confirmado por ${clp(venta.total)}.${venta.puntos_ganados ? ` Ganaste ${venta.puntos_ganados} puntos.` : ''}</p>
      <p style="margin-top:18px;"><a href="index.html">Volver a la tienda</a></p>
    `;
  }
}

// ---------------------------------------------------------------------------
// Inicio
// ---------------------------------------------------------------------------
async function verificarSesionCliente() {
  const res = await fetch('/api/auth/cliente/sesion');
  const data = await res.json();
  clienteActual = data.cliente;
}

(async function inicializar() {
  await verificarSesionCliente();
  await cargarPaso1();
})();

socket.on('productos:actualizados', () => cargarPaso1());
