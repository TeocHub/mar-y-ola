// public/store/js/carrito.js
// -----------------------------------------------------------------------------
// Carrito compartido entre TODAS las páginas de la tienda. Antes vivía sólo
// en memoria (una variable JS), lo que lo borraba cada vez que el cliente
// cambiaba de página — ahora vive en localStorage, así que agregar algo en
// la página de un producto y luego ir a pagar funciona como se espera.
//
// Guarda sólo { producto_id: cantidad } — nunca precios ni datos del
// producto, para que el precio mostrado siempre sea el real y actual (se
// pide a /api/productos/lote cada vez que hace falta mostrar el carrito).
// -----------------------------------------------------------------------------

const CARRITO_KEY = 'mo_carrito_v1';

function leerCarrito() {
  try { return JSON.parse(localStorage.getItem(CARRITO_KEY)) || {}; }
  catch { return {}; }
}

function guardarCarritoRaw(obj) {
  localStorage.setItem(CARRITO_KEY, JSON.stringify(obj));
  document.dispatchEvent(new CustomEvent('carrito:cambio'));
}

function carritoAgregar(id, cantidad = 1) {
  const obj = leerCarrito();
  obj[id] = (obj[id] || 0) + cantidad;
  guardarCarritoRaw(obj);
}

function carritoQuitar(id) {
  const obj = leerCarrito();
  delete obj[id];
  guardarCarritoRaw(obj);
}

function carritoSetCantidad(id, cantidad) {
  const obj = leerCarrito();
  if (cantidad <= 0) delete obj[id];
  else obj[id] = cantidad;
  guardarCarritoRaw(obj);
}

function carritoVaciar() {
  localStorage.removeItem(CARRITO_KEY);
  document.dispatchEvent(new CustomEvent('carrito:cambio'));
}

function carritoCantidadTotal() {
  return Object.values(leerCarrito()).reduce((a, b) => a + b, 0);
}

// Trae los productos reales (precio y stock ACTUALES, no los que tenía el
// carrito cuando se agregaron) para cada id guardado en el carrito.
async function carritoConProductos() {
  const obj = leerCarrito();
  const ids = Object.keys(obj);
  if (ids.length === 0) return [];
  const res = await fetch(`/api/productos/lote?ids=${ids.join(',')}`);
  const productos = await res.json();
  return productos
    .map((producto) => ({ producto, cantidad: Math.min(obj[producto.id], producto.stock) }))
    .filter((it) => it.cantidad > 0);
}

function actualizarBadgeCarrito() {
  const total = carritoCantidadTotal();
  document.querySelectorAll('[data-cart-count]').forEach((el) => { el.textContent = total; });
}

// Pequeño aviso no intrusivo ("Agregado al carrito") — evita que agregar un
// producto se sienta como que no pasó nada, sin ser un popup de verdad.
function mostrarAvisoCarrito(texto) {
  let aviso = document.getElementById('avisoCarrito');
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.id = 'avisoCarrito';
    aviso.className = 'aviso-carrito';
    document.body.appendChild(aviso);
  }
  aviso.textContent = texto;
  aviso.classList.add('is-visible');
  clearTimeout(aviso._t);
  aviso._t = setTimeout(() => aviso.classList.remove('is-visible'), 1800);
}

document.addEventListener('carrito:cambio', actualizarBadgeCarrito);
document.addEventListener('DOMContentLoaded', actualizarBadgeCarrito);
