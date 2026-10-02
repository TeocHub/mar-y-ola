// public/admin/js/pos.js
// -----------------------------------------------------------------------------
// Punto de Venta físico. Cada sesión de POS pertenece a UN punto de venta
// (Decoarte o Candelería, elegido en index.html), así que sólo muestra el
// catálogo de ese departamento y cada venta queda etiquetada automáticamente
// — eso es lo que permite que el cuadre de caja de uno no se mezcle con el
// del otro. El flujo de cobro NO descuenta stock hasta que el vendedor
// confirma "Pago recibido"; recién ahí se llama a POST /api/admin/pos/venta.
//
// El carrito usa una llave compuesta "productoId" o "productoId:varianteId"
// — así un producto con variantes (aroma/gramaje/metraje) permite vender dos
// presentaciones distintas como líneas separadas, cada una con su stock y
// precio (incluido el precio al por mayor) propios.
// -----------------------------------------------------------------------------

const socket = io();
const urlParams = new URLSearchParams(location.search);
const vendedorId = urlParams.get('vendedor_id') || localStorage.getItem('mo_vendedor_id') || null;
const departamento = urlParams.get('departamento') || localStorage.getItem('mo_departamento') || 'decoarte';
// Guarda lo que vino por URL como "última selección" — así si alguien entra
// directo a pos.html sin pasar por la pantalla de selección, al menos usa lo
// último que se eligió EN ESTE dispositivo, no un valor de otra pestaña.
if (urlParams.get('departamento')) localStorage.setItem('mo_departamento', departamento);
if (urlParams.get('vendedor_id')) localStorage.setItem('mo_vendedor_id', vendedorId);
const NOMBRE_DEPTO = { decoarte: 'Decoarte — Tienda (La Bota)', candeleria: 'Candelería — Atelier' };
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;

document.getElementById('vendedorLabel').textContent = vendedorId
  ? `Vendedor: ${{1:'Mariola Ramírez',2:'Carla Ramírez',3:'Vendedor Atelier'}[vendedorId] || vendedorId}`
  : 'Vendedor: —';
document.getElementById('deptoLabel').textContent = NOMBRE_DEPTO[departamento] || departamento;

let agrupados = {};           // { categoria: [productos] } — sólo del departamento activo, con .variantes si corresponde
let productosPorId = new Map();
const carrito = new Map();    // clave ("id" o "id:varianteId") -> { producto, variante, cantidad, descuento_unitario, descuento_motivo }

const categoriaGrid = document.getElementById('categoriaGrid');
const catModal = document.getElementById('catModal');
const catModalTitulo = document.getElementById('catModalTitulo');
const catModalGrid = document.getElementById('catModalGrid');

const PALETA_CELDAS = ['cat--a', 'cat--b', 'cat--c', 'cat--d', 'cat--e', 'cat--f'];

function claveCarrito(productoId, varianteId) {
  return varianteId ? `${productoId}:${varianteId}` : `${productoId}`;
}

// Resuelve precio/stock/mayorista según haya o no variante elegida.
function contextoItem(producto, variante) {
  const base = variante || producto;
  return { precio: base.precio, precioMayorista: base.precio_mayorista, cantidadMayorista: base.cantidad_mayorista, stock: base.stock };
}

function precioResuelto(producto, variante, cantidad) {
  const ctx = contextoItem(producto, variante);
  if (ctx.precioMayorista && ctx.cantidadMayorista && cantidad >= ctx.cantidadMayorista) return ctx.precioMayorista;
  return ctx.precio;
}

async function cargarCatalogo() {
  const res = await fetch(`/api/productos/agrupados?departamento=${departamento}`);
  agrupados = await res.json();
  productosPorId = new Map(Object.values(agrupados).flat().map((p) => [p.id, p]));
  renderCategorias();
}

function renderCategorias() {
  const categorias = Object.keys(agrupados);
  categoriaGrid.innerHTML = categorias.length ? categorias.map((cat, i) => `
    <button class="cat-cell ${PALETA_CELDAS[i % PALETA_CELDAS.length]}" data-cat="${cat}">
      <span class="cat-cell__nombre">${cat}</span>
      <span class="cat-cell__cantidad">${agrupados[cat].length} productos</span>
    </button>
  `).join('') : '<p class="pos-loading">No hay productos activos en este departamento todavía. Agrégalos desde "Productos".</p>';

  categoriaGrid.querySelectorAll('.cat-cell').forEach((btn) => {
    btn.addEventListener('click', () => abrirCategoria(btn.dataset.cat));
  });
}

function abrirCategoria(categoria) {
  catModalTitulo.textContent = categoria;

  // Un producto con variantes muestra UN BOTÓN POR VARIANTE (cada una con su
  // propio precio/stock); un producto simple muestra un solo botón como antes.
  const botones = [];
  for (const p of (agrupados[categoria] || [])) {
    if (p.variantes && p.variantes.length) {
      for (const v of p.variantes) {
        botones.push(`
          <button class="prod-btn ${v.stock <= 0 ? 'is-agotado' : ''}" data-prod="${p.id}" data-variante="${v.id}" ${v.stock <= 0 ? 'disabled' : ''}>
            <span class="prod-btn__nombre">${p.nombre} — ${v.nombre}</span>
            <span class="prod-btn__precio">${clp(v.precio)}</span>
            <span class="prod-btn__stock">${v.stock <= 0 ? 'Agotado' : `Stock: ${v.stock}`}</span>
          </button>`);
      }
    } else {
      botones.push(`
        <button class="prod-btn ${p.stock <= 0 ? 'is-agotado' : ''}" data-prod="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>
          <span class="prod-btn__nombre">${p.nombre}${p.aroma ? ` · ${p.aroma}` : ''}</span>
          <span class="prod-btn__precio">${clp(p.precio)}</span>
          <span class="prod-btn__stock">${p.stock <= 0 ? 'Agotado' : `Stock: ${p.stock}`}</span>
        </button>`);
    }
  }
  catModalGrid.innerHTML = botones.join('');

  catModalGrid.querySelectorAll('[data-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      agregar(Number(btn.dataset.prod), btn.dataset.variante ? Number(btn.dataset.variante) : null);
      catModal.hidden = true;
    });
  });

  catModal.hidden = false;
}
document.getElementById('catModalClose').addEventListener('click', () => { catModal.hidden = true; });

// ---------------------------------------------------------------------------
// Carrito de la caja física (con descuentos por línea)
// ---------------------------------------------------------------------------
const posCartItems = document.getElementById('posCartItems');
const posTotal = document.getElementById('posTotal');
const cobrarBtn = document.getElementById('cobrarBtn');

function agregar(id, varianteId = null) {
  const producto = productosPorId.get(id);
  if (!producto) return;
  const variante = varianteId ? (producto.variantes || []).find((v) => v.id === varianteId) : null;
  const ctx = contextoItem(producto, variante);
  if (ctx.stock <= 0) return;

  const clave = claveCarrito(id, varianteId);
  const actual = carrito.get(clave) || { producto, variante, cantidad: 0, descuento_unitario: 0, descuento_motivo: '' };
  if (actual.cantidad >= ctx.stock) return;
  actual.cantidad += 1;
  carrito.set(clave, actual);
  renderCarrito();
}

function cambiarCantidad(clave, delta) {
  const item = carrito.get(clave);
  if (!item) return;
  const ctx = contextoItem(item.producto, item.variante);
  item.cantidad += delta;
  if (item.cantidad <= 0) carrito.delete(clave);
  else if (item.cantidad > ctx.stock) item.cantidad = ctx.stock;
  renderCarrito();
}

function aplicarDescuentoFrasco(clave) {
  const item = carrito.get(clave);
  if (!item || item.variante) return; // el descuento "trae su frasco" es sólo de producto simple
  const yaAplicado = item.descuento_unitario === item.producto.descuento_frasco && item.descuento_unitario > 0;
  item.descuento_unitario = yaAplicado ? 0 : item.producto.descuento_frasco;
  item.descuento_motivo = yaAplicado ? '' : 'Trae su frasco';
  renderCarrito();
}

function cambiarDescuentoManual(clave, valor) {
  const item = carrito.get(clave);
  if (!item) return;
  const ctx = contextoItem(item.producto, item.variante);
  const monto = Math.max(0, Math.min(Number(valor) || 0, ctx.precio));
  item.descuento_unitario = monto;
  item.descuento_motivo = monto > 0 ? (item.descuento_motivo || 'Descuento manual') : '';
  renderCarrito();
}

function renderCarrito() {
  const items = [...carrito.entries()];
  posCartItems.innerHTML = items.length
    ? items.map(([clave, it]) => {
        const ctx = contextoItem(it.producto, it.variante);
        const precioBase = precioResuelto(it.producto, it.variante, it.cantidad);
        const precioFinal = precioBase - it.descuento_unitario;
        const esMayorista = precioBase !== ctx.precio;
        const tieneFrasco = !it.variante && it.producto.descuento_frasco > 0;
        const nombre = it.variante ? `${it.producto.nombre} — ${it.variante.nombre}` : `${it.producto.nombre}${it.producto.aroma ? ` · ${it.producto.aroma}` : ''}`;
        return `
        <div class="pos-cart-item pos-cart-item--full">
          <div class="pos-cart-item__linea">
            <span class="pos-cart-item__nombre">${nombre}${esMayorista ? ' <span class="chip-desc is-active" style="pointer-events:none;">mayorista</span>' : ''}</span>
            <div class="cart-item__qty">
              <button data-dec="${clave}">−</button>
              <span>${it.cantidad}</span>
              <button data-inc="${clave}">+</button>
            </div>
            <span class="pos-cart-item__precio">${clp(precioFinal * it.cantidad)}</span>
          </div>
          <div class="pos-cart-item__descuento">
            ${tieneFrasco ? `<button class="chip-desc ${it.descuento_unitario === it.producto.descuento_frasco ? 'is-active' : ''}" data-frasco="${clave}">Trae su frasco (−${clp(it.producto.descuento_frasco)})</button>` : ''}
            <label class="desc-manual">Descuento por unidad
              <input type="number" min="0" max="${ctx.precio}" step="10" value="${it.descuento_unitario}" data-desc="${clave}">
            </label>
          </div>
        </div>`;
      }).join('')
    : '<p class="cart-empty">Toca una categoría y luego un producto para comenzar.</p>';

  const total = items.reduce((acc, [, it]) => acc + (precioResuelto(it.producto, it.variante, it.cantidad) - it.descuento_unitario) * it.cantidad, 0);
  posTotal.textContent = clp(total);
  cobrarBtn.disabled = items.length === 0;

  posCartItems.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(b.dataset.inc, 1)));
  posCartItems.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => cambiarCantidad(b.dataset.dec, -1)));
  posCartItems.querySelectorAll('[data-frasco]').forEach((b) => b.addEventListener('click', () => aplicarDescuentoFrasco(b.dataset.frasco)));
  posCartItems.querySelectorAll('[data-desc]').forEach((inp) => inp.addEventListener('change', () => cambiarDescuentoManual(inp.dataset.desc, inp.value)));
}

// ---------------------------------------------------------------------------
// Cobro
// ---------------------------------------------------------------------------
const cobrarModal = document.getElementById('cobrarModal');
const montoExacto = document.getElementById('montoExacto');
const cobrarConfirmar = document.getElementById('cobrarConfirmar');
const cobrarResult = document.getElementById('cobrarResult');
const posRutMsg = document.getElementById('posRutMsg');
const posCodigoMsg = document.getElementById('posCodigoMsg');

let socioEncontrado = null;   // { id, nombre, puntos }
let codigoAplicado = null;    // { codigo, monto }

function subtotalCarrito() {
  return [...carrito.values()].reduce((acc, it) => acc + (precioResuelto(it.producto, it.variante, it.cantidad) - it.descuento_unitario) * it.cantidad, 0);
}

function actualizarMontoExacto() {
  const subtotal = subtotalCarrito();
  const total = Math.max(0, subtotal - (codigoAplicado ? codigoAplicado.monto : 0));
  montoExacto.textContent = clp(total);
}

cobrarBtn.addEventListener('click', () => {
  socioEncontrado = null;
  codigoAplicado = null;
  document.getElementById('posRut').value = '';
  document.getElementById('posCodigo').value = '';
  posRutMsg.textContent = '';
  posCodigoMsg.textContent = '';
  actualizarMontoExacto();
  cobrarResult.hidden = true;
  cobrarConfirmar.disabled = false;
  cobrarModal.hidden = false;
});
document.getElementById('cobrarCancelar').addEventListener('click', () => { cobrarModal.hidden = true; });

document.getElementById('posBuscarRut').addEventListener('click', async () => {
  const rut = document.getElementById('posRut').value.trim();
  posRutMsg.className = 'pos-extra-msg';
  if (!rut) { posRutMsg.textContent = ''; socioEncontrado = null; return; }
  try {
    const res = await fetch(`/api/admin/clientes/rut/${encodeURIComponent(rut)}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      socioEncontrado = null;
      posRutMsg.textContent = data.error || 'No se encontró ese RUT.';
      posRutMsg.className = 'pos-extra-msg error';
      return;
    }
    socioEncontrado = data.cliente;
    posRutMsg.textContent = `${data.cliente.nombre} — ${data.cliente.puntos} puntos acumulados`;
    posRutMsg.className = 'pos-extra-msg ok';
  } catch {
    posRutMsg.textContent = 'Error de conexión.';
    posRutMsg.className = 'pos-extra-msg error';
  }
});

document.getElementById('posAplicarCodigo').addEventListener('click', async () => {
  const codigo = document.getElementById('posCodigo').value.trim();
  posCodigoMsg.className = 'pos-extra-msg';
  if (!codigo) { posCodigoMsg.textContent = ''; codigoAplicado = null; actualizarMontoExacto(); return; }
  try {
    const res = await fetch(`/api/codigos/validar?codigo=${encodeURIComponent(codigo)}&subtotal=${subtotalCarrito()}`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      codigoAplicado = null;
      posCodigoMsg.textContent = data.error || 'Código inválido.';
      posCodigoMsg.className = 'pos-extra-msg error';
      actualizarMontoExacto();
      return;
    }
    codigoAplicado = { codigo: data.codigo, monto: data.monto };
    posCodigoMsg.textContent = `Descuento aplicado: −${clp(data.monto)}`;
    posCodigoMsg.className = 'pos-extra-msg ok';
    actualizarMontoExacto();
  } catch {
    posCodigoMsg.textContent = 'Error de conexión.';
    posCodigoMsg.className = 'pos-extra-msg error';
  }
});

cobrarConfirmar.addEventListener('click', async () => {
  const metodo_pago = document.querySelector('input[name="metodo_pago_pos"]:checked').value;
  const items = [...carrito.values()].map((it) => ({
    producto_id: it.producto.id,
    variante_id: it.variante ? it.variante.id : null,
    cantidad: it.cantidad,
    descuento_unitario: it.descuento_unitario,
    descuento_motivo: it.descuento_motivo,
  }));

  cobrarConfirmar.disabled = true;
  try {
    const res = await fetch('/api/admin/pos/venta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items, metodo_pago, vendedor_id: vendedorId, departamento,
        cliente_rut: socioEncontrado ? document.getElementById('posRut').value.trim() : null,
        codigo_descuento: codigoAplicado ? codigoAplicado.codigo : null,
      }),
    });
    const data = await res.json();

    if (!res.ok || !data.ok) {
      cobrarResult.hidden = false;
      cobrarResult.className = 'pay-result error';
      cobrarResult.textContent = data.error || 'No se pudo registrar la venta.';
      cobrarConfirmar.disabled = false;
      return;
    }

    cobrarResult.hidden = false;
    cobrarResult.className = 'pay-result ok';
    cobrarResult.textContent = `Venta #${data.venta.id} registrada correctamente.`
      + (data.venta.puntos_ganados ? ` (+${data.venta.puntos_ganados} puntos para el socio)` : '');
    carrito.clear();
    renderCarrito();
    setTimeout(() => { cobrarModal.hidden = true; }, 1200);
  } catch (err) {
    cobrarResult.hidden = false;
    cobrarResult.className = 'pay-result error';
    cobrarResult.textContent = 'Error de conexión con el servidor.';
    cobrarConfirmar.disabled = false;
  }
});

// ---------------------------------------------------------------------------
// Lector de código de barras (ver js/scanner.js) — puede resolver un
// producto simple o una variante específica.
// ---------------------------------------------------------------------------
window.onCodigoEscaneado = async function (codigo) {
  try {
    const res = await fetch(`/api/productos/codigo/${encodeURIComponent(codigo)}`);
    if (!res.ok) return;
    const producto = await res.json();
    if (producto.departamento !== departamento) return; // fuera del punto de venta activo
    productosPorId.set(producto.id, producto);
    agregar(producto.id, producto.variante ? producto.variante.id : null);
  } catch (err) {
    console.warn('No se pudo resolver el código escaneado:', err);
  }
};

// ---------------------------------------------------------------------------
// Tiempo real
// ---------------------------------------------------------------------------
socket.on('productos:actualizados', (cambios) => {
  for (const { id, stock } of cambios) {
    const p = productosPorId.get(id);
    if (p) p.stock = stock;
    for (const cat of Object.keys(agrupados)) {
      const prod = agrupados[cat].find((x) => x.id === id);
      if (prod) prod.stock = stock;
    }
  }
  if (!catModal.hidden) abrirCategoria(catModalTitulo.textContent);
});

socket.on('variantes:actualizadas', (cambios) => {
  for (const { id, stock } of cambios) {
    for (const p of productosPorId.values()) {
      const v = (p.variantes || []).find((x) => x.id === id);
      if (v) v.stock = stock;
    }
  }
  if (!catModal.hidden) abrirCategoria(catModalTitulo.textContent);
});

// Un producto nuevo/editado/eliminado desde "Productos" -> recarga catálogo completo
socket.on('catalogo:actualizado', cargarCatalogo);

cargarCatalogo();
