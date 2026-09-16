// public/store/js/store.js
// -----------------------------------------------------------------------------
// Tienda online: pinta el catálogo desde /api/productos, escucha
// 'productos:actualizados' por Socket.io para reflejar cambios de stock que
// ocurren en el POS físico (admin.maryola.cl) SIN recargar la página, y
// gestiona un carrito simple con checkout simulado.
// -----------------------------------------------------------------------------

const socket = io();

let productos = [];           // catálogo completo en memoria
let departamentoActivo = '';  // '' = todos
const carrito = new Map();    // producto_id -> { producto, cantidad }

const grid = document.getElementById('productGrid');
const statusBanner = document.getElementById('storeStatus');

// ---------------------------------------------------------------------------
// Carga inicial del catálogo
// ---------------------------------------------------------------------------
async function cargarProductos() {
  const res = await fetch('/api/productos');
  productos = await res.json();
  renderGrid();
}

function renderGrid() {
  const lista = departamentoActivo
    ? productos.filter((p) => p.departamento === departamentoActivo)
    : productos;

  grid.innerHTML = lista.map((p) => tarjetaHTML(p)).join('') ||
    '<p class="cart-empty">No hay productos en esta categoría por ahora.</p>';

  grid.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', () => agregarAlCarrito(Number(btn.dataset.add)));
  });
}

function tarjetaHTML(p) {
  const agotado = p.stock <= 0;
  const stockBajo = !agotado && p.stock <= 4;
  return `
    <article class="product-card ${agotado ? 'is-agotado' : ''}" data-producto="${p.id}">
      <div class="product-card__img">${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : 'Foto próximamente'}</div>
      <div class="product-card__body">
        <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
        <h3 class="product-card__name">${p.nombre}</h3>
        <span class="product-card__stock ${stockBajo ? 'is-low' : ''}">
          ${agotado ? 'Agotado' : stockBajo ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}
        </span>
        <span class="product-card__price">$${p.precio.toLocaleString('es-CL')}</span>
        ${p.descuento_frasco > 0 ? `<span class="product-card__frasco">Trae tu frasco y paga $${(p.precio - p.descuento_frasco).toLocaleString('es-CL')} en tienda</span>` : ''}
        <button class="product-card__addbtn" data-add="${p.id}" ${agotado ? 'disabled' : ''}>
          ${agotado ? 'Agotado' : 'Agregar al carrito'}
        </button>
      </div>
    </article>`;
}

// ---------------------------------------------------------------------------
// Tabs de departamento
// ---------------------------------------------------------------------------
document.getElementById('tabsDepartamento').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('is-active'));
  tab.classList.add('is-active');
  departamentoActivo = tab.dataset.departamento;
  renderGrid();
});

// ---------------------------------------------------------------------------
// Carrito
// ---------------------------------------------------------------------------
const cartDrawer = document.getElementById('cartDrawer');
const cartOverlay = document.getElementById('cartOverlay');
const cartItemsEl = document.getElementById('cartItems');
const cartTotalEl = document.getElementById('cartTotal');
const cartCountEl = document.getElementById('cartCount');
const checkoutBtn = document.getElementById('checkoutBtn');

function agregarAlCarrito(id) {
  const producto = productos.find((p) => p.id === id);
  if (!producto || producto.stock <= 0) return;
  const actual = carrito.get(id) || { producto, cantidad: 0 };
  if (actual.cantidad >= producto.stock) return; // no exceder stock disponible
  actual.cantidad += 1;
  carrito.set(id, actual);
  renderCarrito();
  abrirCarrito();
}

function cambiarCantidad(id, delta) {
  const item = carrito.get(id);
  if (!item) return;
  item.cantidad += delta;
  if (item.cantidad <= 0) carrito.delete(id);
  else if (item.cantidad > item.producto.stock) item.cantidad = item.producto.stock; // valida contra stock real
  renderCarrito();
}

function renderCarrito() {
  const items = [...carrito.values()];
  cartItemsEl.innerHTML = items.length
    ? items.map((it) => `
        <div class="cart-item" data-item="${it.producto.id}">
          <span class="cart-item__name">${it.producto.nombre}</span>
          <div class="cart-item__qty">
            <button data-dec="${it.producto.id}">−</button>
            <span>${it.cantidad}</span>
            <button data-inc="${it.producto.id}">+</button>
          </div>
          <span class="cart-item__price">$${(it.producto.precio * it.cantidad).toLocaleString('es-CL')}</span>
        </div>`).join('')
    : '<p class="cart-empty">Tu carrito está vacío.</p>';

  const total = items.reduce((acc, it) => acc + it.producto.precio * it.cantidad, 0);
  const cantidadTotal = items.reduce((acc, it) => acc + it.cantidad, 0);
  cartTotalEl.textContent = `$${total.toLocaleString('es-CL')}`;
  cartCountEl.textContent = cantidadTotal;
  checkoutBtn.disabled = items.length === 0;

  cartItemsEl.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(Number(b.dataset.inc), 1)));
  cartItemsEl.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(Number(b.dataset.dec), -1)));
}

function abrirCarrito() { cartDrawer.classList.add('is-open'); cartOverlay.classList.add('is-open'); }
function cerrarCarrito() { cartDrawer.classList.remove('is-open'); cartOverlay.classList.remove('is-open'); }

document.getElementById('cartToggle').addEventListener('click', abrirCarrito);
document.getElementById('cartClose').addEventListener('click', cerrarCarrito);
cartOverlay.addEventListener('click', cerrarCarrito);

// ---------------------------------------------------------------------------
// Cuenta de cliente (login/registro) — para el sistema de puntos
// ---------------------------------------------------------------------------
let clienteActual = null;

const accountModal = document.getElementById('accountModal');
const accountToggle = document.getElementById('accountToggle');
const accountLoggedOut = document.getElementById('accountLoggedOut');
const accountLoggedIn = document.getElementById('accountLoggedIn');

async function verificarSesionCliente() {
  const res = await fetch('/api/auth/cliente/sesion');
  const data = await res.json();
  clienteActual = data.cliente;
  actualizarUICuenta();
}

function actualizarUICuenta() {
  if (clienteActual) {
    accountToggle.textContent = `${clienteActual.nombre.split(' ')[0]} · ${clienteActual.puntos} pts`;
    accountLoggedOut.hidden = true;
    accountLoggedIn.hidden = false;
    document.getElementById('clienteNombreLabel').textContent = clienteActual.nombre;
    document.getElementById('clientePuntosLabel').textContent = clienteActual.puntos;
  } else {
    accountToggle.textContent = 'Mi cuenta';
    accountLoggedOut.hidden = false;
    accountLoggedIn.hidden = true;
  }
}

accountToggle.addEventListener('click', () => { accountModal.hidden = false; });
document.getElementById('accountClose').addEventListener('click', () => { accountModal.hidden = true; });

document.querySelectorAll('.account-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.account-tab').forEach((t) => t.classList.remove('is-active'));
    tab.classList.add('is-active');
    document.getElementById('loginClienteForm').hidden = tab.dataset.tab !== 'login';
    document.getElementById('registroClienteForm').hidden = tab.dataset.tab !== 'registro';
  });
});

document.getElementById('loginClienteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('loginMsg');
  const res = await fetch('/api/auth/cliente/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: document.getElementById('loginEmail').value, password: document.getElementById('loginPassword').value }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) { msg.textContent = data.error || 'No se pudo iniciar sesión.'; msg.className = 'pos-extra-msg error'; return; }
  await verificarSesionCliente();
  accountModal.hidden = true;
});

document.getElementById('registroClienteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('regMsg');
  const res = await fetch('/api/auth/cliente/registro', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      nombre: document.getElementById('regNombre').value,
      email: document.getElementById('regEmail').value,
      password: document.getElementById('regPassword').value,
      rut: document.getElementById('regRut').value,
      telefono: document.getElementById('regTelefono').value,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) { msg.textContent = data.error || 'No se pudo crear la cuenta.'; msg.className = 'pos-extra-msg error'; return; }
  await verificarSesionCliente();
  accountModal.hidden = true;
});

document.getElementById('logoutClienteBtn').addEventListener('click', async () => {
  await fetch('/api/auth/cliente/logout', { method: 'POST' });
  clienteActual = null;
  actualizarUICuenta();
  accountModal.hidden = true;
});

// ---------------------------------------------------------------------------
// Checkout: paso 1 (entrega) -> paso 2 (código + método de pago + confirmar)
// ---------------------------------------------------------------------------
const payModal = document.getElementById('payModal');
const pasoEntrega = document.getElementById('pasoEntrega');
const pasoPago = document.getElementById('pasoPago');
const camposDespacho = document.getElementById('camposDespacho');
const payTotal = document.getElementById('payTotal');
const payLoading = document.getElementById('payLoading');
const payResult = document.getElementById('payResult');
const payConfirm = document.getElementById('payConfirm');

let codigoAplicado = null; // { codigo, monto }

function subtotalCarrito() {
  return [...carrito.values()].reduce((acc, it) => acc + it.producto.precio * it.cantidad, 0);
}

checkoutBtn.addEventListener('click', () => {
  pasoEntrega.hidden = false;
  pasoPago.hidden = true;
  document.querySelector('input[name="metodo_entrega"][value="retiro"]').checked = true;
  camposDespacho.hidden = true;
  codigoAplicado = null;
  document.getElementById('storeCodigo').value = '';
  document.getElementById('storeCodigoMsg').textContent = '';
  payModal.hidden = false;
});

document.querySelectorAll('input[name="metodo_entrega"]').forEach((r) => {
  r.addEventListener('change', () => {
    camposDespacho.hidden = document.querySelector('input[name="metodo_entrega"]:checked').value !== 'despacho';
  });
});

document.getElementById('entregaCancelar').addEventListener('click', () => { payModal.hidden = true; });

document.getElementById('entregaSiguiente').addEventListener('click', () => {
  const metodoEntrega = document.querySelector('input[name="metodo_entrega"]:checked').value;
  if (metodoEntrega === 'despacho' && !document.getElementById('direccionEntrega').value.trim()) {
    alert('Ingresa una dirección de despacho.');
    return;
  }
  pasoEntrega.hidden = true;
  pasoPago.hidden = false;
  payResult.hidden = true;
  payLoading.hidden = true;
  payConfirm.disabled = false;
  actualizarTotalPago();
  payPuntosHint();
});

document.getElementById('pagoAtras').addEventListener('click', () => {
  pasoPago.hidden = true;
  pasoEntrega.hidden = false;
});

function actualizarTotalPago() {
  const total = Math.max(0, subtotalCarrito() - (codigoAplicado ? codigoAplicado.monto : 0));
  payTotal.textContent = `$${total.toLocaleString('es-CL')}`;
}

function payPuntosHint() {
  const hint = document.getElementById('payPuntosHint');
  hint.textContent = clienteActual
    ? 'Como socio registrado, esta compra te sumará puntos.'
    : 'Inicia sesión antes de pagar para acumular puntos con esta compra.';
}

document.getElementById('storeAplicarCodigo').addEventListener('click', async () => {
  const codigo = document.getElementById('storeCodigo').value.trim();
  const msg = document.getElementById('storeCodigoMsg');
  if (!codigo) { codigoAplicado = null; msg.textContent = ''; actualizarTotalPago(); return; }
  try {
    const res = await fetch(`/api/codigos/validar?codigo=${encodeURIComponent(codigo)}&subtotal=${subtotalCarrito()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      codigoAplicado = null;
      msg.textContent = data.error || 'Código inválido.';
      msg.className = 'pos-extra-msg error';
      actualizarTotalPago();
      return;
    }
    codigoAplicado = { codigo: data.codigo, monto: data.monto };
    msg.textContent = `Descuento aplicado: −$${data.monto.toLocaleString('es-CL')}`;
    msg.className = 'pos-extra-msg ok';
    actualizarTotalPago();
  } catch {
    msg.textContent = 'Error de conexión.';
    msg.className = 'pos-extra-msg error';
  }
});

payConfirm.addEventListener('click', async () => {
  const metodo_pago = document.querySelector('input[name="metodo_pago"]:checked').value;
  const metodo_entrega = document.querySelector('input[name="metodo_entrega"]:checked').value;
  const items = [...carrito.values()].map((it) => ({ producto_id: it.producto.id, cantidad: it.cantidad }));

  payConfirm.disabled = true;
  payLoading.hidden = false;

  // Simulación de tiempo de respuesta de la pasarela de pago.
  await new Promise((r) => setTimeout(r, 1400));

  try {
    const res = await fetch('/api/store/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items, metodo_pago, metodo_entrega,
        direccion_entrega: document.getElementById('direccionEntrega').value.trim(),
        comuna_entrega: document.getElementById('comunaEntrega').value.trim(),
        telefono_contacto: document.getElementById('telefonoContacto').value.trim(),
        codigo_descuento: codigoAplicado ? codigoAplicado.codigo : null,
      }),
    });
    const data = await res.json();
    payLoading.hidden = true;

    if (!res.ok || !data.ok) {
      payResult.hidden = false;
      payResult.className = 'pay-result error';
      payResult.textContent = data.error || 'No se pudo procesar el pago. Intenta nuevamente.';
      payConfirm.disabled = false;
      return;
    }

    payResult.hidden = false;
    payResult.className = 'pay-result ok';
    payResult.textContent = `¡Pago aprobado! Pedido #${data.venta.id} confirmado.`
      + (data.venta.puntos_ganados ? ` Ganaste ${data.venta.puntos_ganados} puntos.` : '');
    if (clienteActual) clienteActual.puntos = (clienteActual.puntos || 0) + (data.venta.puntos_ganados || 0);
    actualizarUICuenta();
    carrito.clear();
    renderCarrito();
    setTimeout(() => { payModal.hidden = true; cerrarCarrito(); }, 2000);
  } catch (err) {
    payLoading.hidden = true;
    payResult.hidden = false;
    payResult.className = 'pay-result error';
    payResult.textContent = 'Error de conexión con la pasarela de pago.';
    payConfirm.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Tiempo real: refleja ventas ocurridas en el POS físico o en otra pestaña
// ---------------------------------------------------------------------------
socket.on('productos:actualizados', (cambios) => {
  let huboCambios = false;
  for (const { id, stock } of cambios) {
    const p = productos.find((prod) => prod.id === id);
    if (p) { p.stock = stock; huboCambios = true; }
  }
  if (huboCambios) {
    renderGrid();
    statusBanner.hidden = false;
    clearTimeout(statusBanner._t);
    statusBanner._t = setTimeout(() => { statusBanner.hidden = true; }, 2500);
  }
});

socket.on('catalogo:actualizado', cargarProductos);

cargarProductos();
verificarSesionCliente();
