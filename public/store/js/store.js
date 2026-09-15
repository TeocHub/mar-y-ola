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
// Checkout simulado (Mercado Pago / Webpay)
// ---------------------------------------------------------------------------
const payModal = document.getElementById('payModal');
const payTotal = document.getElementById('payTotal');
const payLoading = document.getElementById('payLoading');
const payResult = document.getElementById('payResult');
const payConfirm = document.getElementById('payConfirm');
const payCancel = document.getElementById('payCancel');

checkoutBtn.addEventListener('click', () => {
  const total = [...carrito.values()].reduce((acc, it) => acc + it.producto.precio * it.cantidad, 0);
  payTotal.textContent = `$${total.toLocaleString('es-CL')}`;
  payResult.hidden = true;
  payLoading.hidden = true;
  payConfirm.hidden = false;
  payConfirm.disabled = false;
  payModal.hidden = false;
});

payCancel.addEventListener('click', () => { payModal.hidden = true; });

payConfirm.addEventListener('click', async () => {
  const metodo_pago = document.querySelector('input[name="metodo_pago"]:checked').value;
  const items = [...carrito.values()].map((it) => ({ producto_id: it.producto.id, cantidad: it.cantidad }));

  payConfirm.disabled = true;
  payLoading.hidden = false;

  // Simulación de tiempo de respuesta de la pasarela de pago.
  await new Promise((r) => setTimeout(r, 1400));

  try {
    const res = await fetch('/api/store/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, metodo_pago }),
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
    payResult.textContent = `¡Pago aprobado! Pedido #${data.venta.id} confirmado.`;
    carrito.clear();
    renderCarrito();
    setTimeout(() => { payModal.hidden = true; cerrarCarrito(); }, 1800);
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
