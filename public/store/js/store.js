// public/store/js/store.js — página principal de la tienda
const socket = io();
const todosPorId = new Map();

function registrarProductos(lista) { for (const p of lista) todosPorId.set(p.id, p); }

function tarjetaHTML(p) {
  const tieneVariantes = p.tiene_variantes;
  const agotado = tieneVariantes ? (p.variantes || []).every((v) => v.stock <= 0) : p.stock <= 0;
  const stockBajo = !tieneVariantes && !agotado && p.stock <= 4;
  const precioLabel = tieneVariantes
    ? `Desde $${(p.precio_desde ?? p.precio).toLocaleString('es-CL')}`
    : `$${p.precio.toLocaleString('es-CL')}`;

  return `
    <article class="product-card ${agotado ? 'is-agotado' : ''}" data-producto="${p.id}">
      <a href="producto.html?id=${p.id}" class="product-card__link">
        <div class="product-card__img">${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
          <h3 class="product-card__name">${p.nombre}</h3>
          <span class="product-card__stock ${stockBajo ? 'is-low' : ''}">
            ${agotado ? 'Agotado' : tieneVariantes ? `${p.variantes.length} opciones` : stockBajo ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}
          </span>
          <span class="product-card__price">${precioLabel}</span>
          ${!tieneVariantes && p.descuento_frasco > 0 ? `<span class="product-card__frasco">Trae tu frasco y paga $${(p.precio - p.descuento_frasco).toLocaleString('es-CL')} en tienda</span>` : ''}
        </div>
      </a>
      ${tieneVariantes
        ? `<a href="producto.html?id=${p.id}" class="product-card__addbtn" style="text-align:center; text-decoration:none; display:block;">${agotado ? 'Agotado' : 'Ver opciones'}</a>`
        : `<button class="product-card__addbtn" data-add="${p.id}" ${agotado ? 'disabled' : ''}>${agotado ? 'Agotado' : 'Agregar al carrito'}</button>`}
    </article>`;
}

function agregarAlCarrito(id) {
  const producto = todosPorId.get(id);
  if (!producto || producto.stock <= 0) return;
  carritoAgregar(id, 1);
  mostrarAvisoCarrito(`"${producto.nombre}" agregado al carrito.`);
}

// ---------------------------------------------------------------------------
// Categorías de cera (material) y Categorías (colección) — accesos grandes.
// Esta es, a propósito, la ÚNICA forma de navegar el catálogo desde la
// portada — para ver todo sin filtrar existe "Búsqueda avanzada" en el header.
// ---------------------------------------------------------------------------
async function cargarEtiquetas() {
  const res = await fetch('/api/etiquetas');
  const etiquetas = await res.json();
  const materiales = etiquetas.filter((e) => e.tipo === 'material');
  const colecciones = etiquetas.filter((e) => e.tipo === 'coleccion');

  document.getElementById('materialesGrid').innerHTML = materiales.map((e) => `
    <a class="material-box" href="buscar.html?etiquetas=${encodeURIComponent(e.nombre)}">${e.nombre}</a>
  `).join('') || '<p class="cart-empty">Sin categorías de cera creadas todavía.</p>';

  document.getElementById('categoriasGrid').innerHTML = colecciones.map((e) => `
    <a class="categoria-box" href="buscar.html?etiquetas=${encodeURIComponent(e.nombre)}">${e.nombre}</a>
  `).join('') || '<p class="cart-empty">Sin categorías creadas todavía.</p>';
}

// ---------------------------------------------------------------------------
// Productos destacados (carrusel) — ranking por ventas totales, ver
// GET /api/productos/destacados en routes/api.routes.js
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
// Tiempo real: sólo actualiza el stock de lo que está en pantalla (destacados)
// ---------------------------------------------------------------------------
socket.on('productos:actualizados', (cambios) => {
  let huboCambios = false;
  for (const { id, stock } of cambios) {
    const p = todosPorId.get(id);
    if (p) { p.stock = stock; huboCambios = true; }
  }
  if (huboCambios) cargarDestacados();
});
socket.on('catalogo:actualizado', () => { cargarEtiquetas(); cargarDestacados(); });

cargarEtiquetas();
cargarDestacados();
actualizarEnlaceCuenta();
