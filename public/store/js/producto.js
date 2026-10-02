// public/store/js/producto.js
const socket = io();
const main = document.getElementById('productoMain');
const id = new URLSearchParams(location.search).get('id');
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;

let productoActual = null;
let varianteSeleccionadaId = null; // null = el producto no tiene variantes (o todavía no se eligió)

async function cargarProducto() {
  if (!id) { main.innerHTML = '<p class="cart-empty">No se indicó qué producto mostrar.</p>'; return; }
  const res = await fetch(`/api/productos/${id}`);
  if (!res.ok) {
    main.innerHTML = '<p class="cart-empty">Este producto no existe o ya no está disponible. <a href="index.html">Volver a la tienda</a></p>';
    return;
  }
  productoActual = await res.json();
  if (productoActual.variantes && productoActual.variantes.length) {
    const primeraConStock = productoActual.variantes.find((v) => v.stock > 0);
    varianteSeleccionadaId = (primeraConStock || productoActual.variantes[0]).id;
  }
  render();
}

// Devuelve { precio, precioMayorista, cantidadMayorista, stock, etiquetaStock }
// según si hay una variante elegida o el producto es simple.
function contextoActual() {
  const p = productoActual;
  if (p.variantes && p.variantes.length) {
    const v = p.variantes.find((x) => x.id === varianteSeleccionadaId) || p.variantes[0];
    return { precio: v.precio, precioMayorista: v.precio_mayorista, cantidadMayorista: v.cantidad_mayorista, stock: v.stock, variante: v };
  }
  return { precio: p.precio, precioMayorista: p.precio_mayorista, cantidadMayorista: p.cantidad_mayorista, stock: p.stock, variante: null };
}

function render() {
  const p = productoActual;
  const ctx = contextoActual();
  const agotado = ctx.stock <= 0;
  document.title = `${p.nombre} · Mar y Ola`;

  main.innerHTML = `
    <a href="index.html" class="volver-tienda">← Volver al catálogo</a>
    <div class="producto-detalle">
      <div class="producto-detalle__img">
        ${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : '<span>Foto próximamente</span>'}
      </div>
      <div class="producto-detalle__info">
        <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
        <h1>${p.nombre}</h1>
        <p class="producto-detalle__precio" id="precioLabel">${clp(ctx.precio)}</p>
        ${ctx.precioMayorista ? `<p class="pos-extra-msg">Al por mayor: ${clp(ctx.precioMayorista)} c/u comprando ${ctx.cantidadMayorista} o más</p>` : ''}
        <p class="product-card__stock ${!agotado && ctx.stock <= 4 ? 'is-low' : ''}" id="stockLabel">
          ${agotado ? 'Agotado' : ctx.stock <= 4 ? `¡Últimas ${ctx.stock} unidades!` : 'Disponible'}
        </p>
        ${p.descripcion ? `<p class="producto-detalle__desc">${p.descripcion}</p>` : ''}
        ${!ctx.variante && p.descuento_frasco > 0 ? `<p class="product-card__frasco">Trae tu frasco y paga ${clp(p.precio - p.descuento_frasco)} en tienda</p>` : ''}
        ${p.etiquetas && p.etiquetas.length ? `<p class="producto-detalle__etiquetas">${p.etiquetas.map((e) => `<span class="chip-material">${e}</span>`).join(' ')}</p>` : ''}

        ${p.variantes && p.variantes.length ? `
          <label class="prod-form__row" style="max-width:320px;">Elige una opción
            <select id="varianteSelect">
              ${p.variantes.map((v) => `<option value="${v.id}" ${v.id === varianteSeleccionadaId ? 'selected' : ''} ${v.stock <= 0 ? 'disabled' : ''}>${v.nombre} — ${clp(v.precio)}${v.stock <= 0 ? ' (agotado)' : ''}</option>`).join('')}
            </select>
          </label>` : ''}

        <div class="producto-detalle__acciones">
          <label class="producto-detalle__cantidad">Cantidad
            <input type="number" id="cantidadInput" value="1" min="1" max="${ctx.stock}" ${agotado ? 'disabled' : ''}>
          </label>
          <button class="btn btn--primary" id="agregarBtn" ${agotado ? 'disabled' : ''}>${agotado ? 'Agotado' : 'Agregar al carrito'}</button>
        </div>
        <p class="pos-extra-msg ok" id="agregarMsg"></p>
      </div>
    </div>

    <section class="relacionados" id="relacionadosSection" hidden>
      <h2>Te podría interesar</h2>
      <div class="relacionados__carousel">
        <button class="carousel-flecha" id="relacionadosPrev" aria-label="Anterior">‹</button>
        <div class="relacionados__track" id="relacionadosGrid"></div>
        <button class="carousel-flecha" id="relacionadosNext" aria-label="Siguiente">›</button>
      </div>
    </section>
  `;

  document.getElementById('varianteSelect')?.addEventListener('change', (e) => {
    varianteSeleccionadaId = Number(e.target.value);
    render();
  });

  document.getElementById('agregarBtn')?.addEventListener('click', () => {
    const cantidad = Math.max(1, Number(document.getElementById('cantidadInput').value) || 1);
    carritoAgregar(p.id, cantidad, ctx.variante ? ctx.variante.id : null);
    const etiqueta = ctx.variante ? `${p.nombre} — ${ctx.variante.nombre}` : p.nombre;
    mostrarAvisoCarrito(`"${etiqueta}" agregado al carrito.`);
    document.getElementById('agregarMsg').textContent = 'Agregado — puedes seguir viendo la tienda o ir a pagar.';
  });

  cargarRelacionados(p.id);
}

async function cargarRelacionados(productoId) {
  const res = await fetch(`/api/productos/${productoId}/relacionados`);
  const lista = await res.json();
  const section = document.getElementById('relacionadosSection');
  if (!lista.length) { section.hidden = true; return; }
  section.hidden = false;

  document.getElementById('relacionadosGrid').innerHTML = lista.map((rp) => {
    const agotado = rp.tiene_variantes ? (rp.variantes || []).every((v) => v.stock <= 0) : rp.stock <= 0;
    const precio = rp.tiene_variantes ? `Desde ${clp(rp.precio_desde ?? rp.precio)}` : clp(rp.precio);
    return `
      <a href="producto.html?id=${rp.id}" class="product-card product-card--mini">
        <div class="product-card__img">${rp.imagen_url ? `<img src="${rp.imagen_url}" alt="${rp.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${rp.categoria}</span>
          <h3 class="product-card__name">${rp.nombre}</h3>
          <span class="product-card__price">${precio}</span>
          ${agotado ? '<span class="product-card__stock">Agotado</span>' : ''}
        </div>
      </a>`;
  }).join('');

  document.getElementById('relacionadosPrev').addEventListener('click', () => {
    document.getElementById('relacionadosGrid').scrollBy({ left: -180, behavior: 'smooth' });
  });
  document.getElementById('relacionadosNext').addEventListener('click', () => {
    document.getElementById('relacionadosGrid').scrollBy({ left: 180, behavior: 'smooth' });
  });
}

socket.on('productos:actualizados', (cambios) => {
  if (!productoActual) return;
  const cambio = cambios.find((c) => c.id === productoActual.id);
  if (cambio) { productoActual.stock = cambio.stock; render(); }
});

socket.on('variantes:actualizadas', (cambios) => {
  if (!productoActual || !productoActual.variantes) return;
  let hubo = false;
  for (const cambio of cambios) {
    const v = productoActual.variantes.find((x) => x.id === cambio.id);
    if (v) { v.stock = cambio.stock; hubo = true; }
  }
  if (hubo) render();
});

cargarProducto();
