// public/store/js/store.js — página principal de la tienda
const socket = io();

let productos = [];
const todosPorId = new Map();
let departamentoActivo = '';

const grid = document.getElementById('productGrid');
const statusBanner = document.getElementById('storeStatus');

function registrarProductos(lista) { for (const p of lista) todosPorId.set(p.id, p); }

async function cargarProductos() {
  const res = await fetch('/api/productos');
  productos = await res.json();
  registrarProductos(productos);
  renderGrid(filtrarPorDepartamento(productos));
}

function filtrarPorDepartamento(lista) {
  return departamentoActivo ? lista.filter((p) => p.departamento === departamentoActivo) : lista;
}

function renderGrid(lista) {
  grid.innerHTML = lista.map((p) => tarjetaHTML(p)).join('') ||
    '<p class="cart-empty">No hay productos en esta categoría por ahora.</p>';
  grid.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.preventDefault(); agregarAlCarrito(Number(btn.dataset.add)); });
  });
}

function tarjetaHTML(p) {
  const agotado = p.stock <= 0;
  const stockBajo = !agotado && p.stock <= 4;
  return `
    <article class="product-card ${agotado ? 'is-agotado' : ''}" data-producto="${p.id}">
      <a href="producto.html?id=${p.id}" class="product-card__link">
        <div class="product-card__img">${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
          <h3 class="product-card__name">${p.nombre}</h3>
          <span class="product-card__stock ${stockBajo ? 'is-low' : ''}">
            ${agotado ? 'Agotado' : stockBajo ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}
          </span>
          <span class="product-card__price">$${p.precio.toLocaleString('es-CL')}</span>
          ${p.descuento_frasco > 0 ? `<span class="product-card__frasco">Trae tu frasco y paga $${(p.precio - p.descuento_frasco).toLocaleString('es-CL')} en tienda</span>` : ''}
        </div>
      </a>
      <button class="product-card__addbtn" data-add="${p.id}" ${agotado ? 'disabled' : ''}>
        ${agotado ? 'Agotado' : 'Agregar al carrito'}
      </button>
    </article>`;
}

function agregarAlCarrito(id) {
  const producto = todosPorId.get(id);
  if (!producto || producto.stock <= 0) return;
  carritoAgregar(id, 1);
  mostrarAvisoCarrito(`"${producto.nombre}" agregado al carrito.`);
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
  renderGrid(filtrarPorDepartamento(productos));
});

// ---------------------------------------------------------------------------
// Categorías de cera (material) y Categorías (colección) — etiquetas grandes
// ---------------------------------------------------------------------------
async function cargarEtiquetas() {
  const res = await fetch('/api/etiquetas');
  const etiquetas = await res.json();
  const materiales = etiquetas.filter((e) => e.tipo === 'material');
  const colecciones = etiquetas.filter((e) => e.tipo === 'coleccion');

  document.getElementById('materialesGrid').innerHTML = materiales.map((e) => `
    <a class="material-box" href="buscar.html?etiqueta=${encodeURIComponent(e.nombre)}">${e.nombre}</a>
  `).join('') || '<p class="cart-empty">Sin categorías de cera creadas todavía.</p>';

  document.getElementById('categoriasGrid').innerHTML = colecciones.map((e) => `
    <a class="categoria-box" href="buscar.html?etiqueta=${encodeURIComponent(e.nombre)}">${e.nombre}</a>
  `).join('') || '<p class="cart-empty">Sin categorías creadas todavía.</p>';
}

// ---------------------------------------------------------------------------
// Productos destacados (carrusel)
// ---------------------------------------------------------------------------
async function cargarDestacados() {
  const res = await fetch('/api/productos/destacados');
  const lista = await res.json();
  registrarProductos(lista);
  const track = document.getElementById('destacadosTrack');
  track.innerHTML = lista.map((p) => tarjetaHTML(p)).join('') || '<p class="cart-empty">Todavía no hay productos destacados.</p>';
  track.querySelectorAll('[data-add]').forEach((btn) => {
    btn.addEventListener('click', (e) => { e.preventDefault(); agregarAlCarrito(Number(btn.dataset.add)); });
  });
}

document.getElementById('destacadosPrev').addEventListener('click', () => {
  document.getElementById('destacadosTrack').scrollBy({ left: -220, behavior: 'smooth' });
});
document.getElementById('destacadosNext').addEventListener('click', () => {
  document.getElementById('destacadosTrack').scrollBy({ left: 220, behavior: 'smooth' });
});

// ---------------------------------------------------------------------------
// Cuenta: el enlace "Mi cuenta" lleva a cuenta.html si ya inició sesión, o a
// login.html si no.
// ---------------------------------------------------------------------------
async function actualizarEnlaceCuenta() {
  const res = await fetch('/api/auth/cliente/sesion');
  const data = await res.json();
  const link = document.getElementById('cuentaLink');
  if (data.cliente) {
    link.href = 'cuenta.html';
    link.textContent = data.cliente.nombre.split(' ')[0];
  } else {
    link.href = 'login.html';
    link.textContent = 'Iniciar sesión';
  }
}

document.getElementById('anioFooter').textContent = new Date().getFullYear();

// ---------------------------------------------------------------------------
// Tiempo real
// ---------------------------------------------------------------------------
socket.on('productos:actualizados', (cambios) => {
  let huboCambios = false;
  for (const { id, stock } of cambios) {
    const p = todosPorId.get(id);
    if (p) { p.stock = stock; huboCambios = true; }
  }
  if (huboCambios) {
    renderGrid(filtrarPorDepartamento(productos));
    statusBanner.hidden = false;
    clearTimeout(statusBanner._t);
    statusBanner._t = setTimeout(() => { statusBanner.hidden = true; }, 2500);
  }
});
socket.on('catalogo:actualizado', () => { cargarProductos(); cargarEtiquetas(); cargarDestacados(); });

cargarProductos();
cargarEtiquetas();
cargarDestacados();
actualizarEnlaceCuenta();
