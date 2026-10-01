// public/store/js/producto.js
const socket = io();
const main = document.getElementById('productoMain');
const id = new URLSearchParams(location.search).get('id');

let productoActual = null;

async function cargarProducto() {
  if (!id) { main.innerHTML = '<p class="cart-empty">No se indicó qué producto mostrar.</p>'; return; }
  const res = await fetch(`/api/productos/${id}`);
  if (!res.ok) {
    main.innerHTML = '<p class="cart-empty">Este producto no existe o ya no está disponible. <a href="index.html">Volver a la tienda</a></p>';
    return;
  }
  productoActual = await res.json();
  render();
}

function render() {
  const p = productoActual;
  const agotado = p.stock <= 0;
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
        <p class="producto-detalle__precio">$${p.precio.toLocaleString('es-CL')}</p>
        <p class="product-card__stock ${!agotado && p.stock <= 4 ? 'is-low' : ''}">
          ${agotado ? 'Agotado' : p.stock <= 4 ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}
        </p>
        ${p.descripcion ? `<p class="producto-detalle__desc">${p.descripcion}</p>` : ''}
        ${p.descuento_frasco > 0 ? `<p class="product-card__frasco">Trae tu frasco y paga $${(p.precio - p.descuento_frasco).toLocaleString('es-CL')} en tienda</p>` : ''}
        ${p.etiquetas && p.etiquetas.length ? `<p class="producto-detalle__etiquetas">${p.etiquetas.map((e) => `<span class="chip-material">${e}</span>`).join(' ')}</p>` : ''}

        <div class="producto-detalle__acciones">
          <label class="producto-detalle__cantidad">Cantidad
            <input type="number" id="cantidadInput" value="1" min="1" max="${p.stock}" ${agotado ? 'disabled' : ''}>
          </label>
          <button class="btn btn--primary" id="agregarBtn" ${agotado ? 'disabled' : ''}>${agotado ? 'Agotado' : 'Agregar al carrito'}</button>
        </div>
        <p class="pos-extra-msg ok" id="agregarMsg"></p>
      </div>
    </div>

    <section class="relacionados" id="relacionadosSection" hidden>
      <h2>Te podría interesar</h2>
      <div class="product-grid" id="relacionadosGrid"></div>
    </section>
  `;

  document.getElementById('agregarBtn')?.addEventListener('click', () => {
    const cantidad = Math.max(1, Number(document.getElementById('cantidadInput').value) || 1);
    carritoAgregar(p.id, cantidad);
    mostrarAvisoCarrito(`"${p.nombre}" agregado al carrito.`);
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
    const agotado = rp.stock <= 0;
    return `
      <a href="producto.html?id=${rp.id}" class="product-card">
        <div class="product-card__img">${rp.imagen_url ? `<img src="${rp.imagen_url}" alt="${rp.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${rp.categoria}</span>
          <h3 class="product-card__name">${rp.nombre}</h3>
          <span class="product-card__price">$${rp.precio.toLocaleString('es-CL')}</span>
          ${agotado ? '<span class="product-card__stock">Agotado</span>' : ''}
        </div>
      </a>`;
  }).join('');
}

socket.on('productos:actualizados', (cambios) => {
  if (!productoActual) return;
  const cambio = cambios.find((c) => c.id === productoActual.id);
  if (cambio) { productoActual.stock = cambio.stock; render(); }
});

cargarProducto();
