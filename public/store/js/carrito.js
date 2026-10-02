// public/store/js/carrito.js
// -----------------------------------------------------------------------------
// Carrito compartido entre TODAS las páginas de la tienda, en localStorage
// (sobrevive al cambiar de página). Guarda sólo cantidades — nunca precios
// ni datos del producto, así el precio mostrado siempre es el real y actual
// (se pide a /api/productos/lote cada vez que hace falta mostrar el carrito).
//
// Soporta variantes (aroma/gramaje/metraje...): la llave de cada línea es
// "productoId" si no tiene variante, o "productoId:varianteId" si la tiene
// — así el mismo producto en dos presentaciones distintas son líneas
// separadas del carrito, cada una con su propio precio y stock.
// -----------------------------------------------------------------------------

const CARRITO_KEY = 'mo_carrito_v2';

function claveCarrito(productoId, varianteId) {
  return varianteId ? `${productoId}:${varianteId}` : `${productoId}`;
}

function leerCarrito() {
  try { return JSON.parse(localStorage.getItem(CARRITO_KEY)) || {}; }
  catch { return {}; }
}

function guardarCarritoRaw(obj) {
  localStorage.setItem(CARRITO_KEY, JSON.stringify(obj));
  document.dispatchEvent(new CustomEvent('carrito:cambio'));
}

function carritoAgregar(productoId, cantidad = 1, varianteId = null) {
  const obj = leerCarrito();
  const clave = claveCarrito(productoId, varianteId);
  obj[clave] = (obj[clave] || 0) + cantidad;
  guardarCarritoRaw(obj);
}

function carritoQuitar(clave) {
  const obj = leerCarrito();
  delete obj[clave];
  guardarCarritoRaw(obj);
}

function carritoSetCantidad(clave, cantidad) {
  const obj = leerCarrito();
  if (cantidad <= 0) delete obj[clave];
  else obj[clave] = cantidad;
  guardarCarritoRaw(obj);
}

function carritoVaciar() {
  localStorage.removeItem(CARRITO_KEY);
  document.dispatchEvent(new CustomEvent('carrito:cambio'));
}

function carritoCantidadTotal() {
  return Object.values(leerCarrito()).reduce((a, b) => a + b, 0);
}

// Trae los productos reales (precio y stock ACTUALES) para cada línea
// guardada en el carrito, resolviendo también la variante si corresponde.
// Cada resultado trae: { clave, producto, variante (o null), cantidad }
async function carritoConProductos() {
  const obj = leerCarrito();
  const claves = Object.keys(obj);
  if (claves.length === 0) return [];

  const productoIds = [...new Set(claves.map((c) => c.split(':')[0]))];
  const res = await fetch(`/api/productos/lote?ids=${productoIds.join(',')}`);
  const productos = await res.json();
  const porId = new Map(productos.map((p) => [String(p.id), p]));

  const items = [];
  for (const clave of claves) {
    const [productoId, varianteId] = clave.split(':');
    const producto = porId.get(productoId);
    if (!producto) continue;

    if (varianteId) {
      const variante = (producto.variantes || []).find((v) => String(v.id) === varianteId);
      if (!variante) continue; // la variante ya no existe/está inactiva
      const cantidad = Math.min(obj[clave], variante.stock);
      if (cantidad > 0) items.push({ clave, producto, variante, cantidad });
    } else {
      const cantidad = Math.min(obj[clave], producto.stock);
      if (cantidad > 0) items.push({ clave, producto, variante: null, cantidad });
    }
  }
  return items;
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
