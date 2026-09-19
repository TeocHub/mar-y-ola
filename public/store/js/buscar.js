// public/store/js/buscar.js
const socket = io();
const grid = document.getElementById('productGrid');
const sugerenciaBox = document.getElementById('sugerenciaBox');
const todosPorId = new Map();

async function cargarEtiquetasSelect() {
  const res = await fetch('/api/etiquetas');
  const etiquetas = await res.json();
  const select = document.getElementById('fEtiqueta');
  select.innerHTML = '<option value="">Todos</option>' + etiquetas.map((e) => `<option value="${e.nombre}">${e.nombre} ${e.tipo === 'material' ? '(material)' : ''}</option>`).join('');
}

function tarjetaHTML(p) {
  const agotado = p.stock <= 0;
  const stockBajo = !agotado && p.stock <= 4;
  todosPorId.set(p.id, p);
  return `
    <article class="product-card ${agotado ? 'is-agotado' : ''}">
      <a href="producto.html?id=${p.id}" class="product-card__link">
        <div class="product-card__img">${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
          <h3 class="product-card__name">${p.nombre}</h3>
          <span class="product-card__stock ${stockBajo ? 'is-low' : ''}">${agotado ? 'Agotado' : stockBajo ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}</span>
          <span class="product-card__price">$${p.precio.toLocaleString('es-CL')}</span>
        </div>
      </a>
      <button class="product-card__addbtn" data-add="${p.id}" ${agotado ? 'disabled' : ''}>${agotado ? 'Agotado' : 'Agregar al carrito'}</button>
    </article>`;
}

function renderResultados(lista) {
  grid.innerHTML = lista.length ? lista.map(tarjetaHTML).join('') : '<p class="cart-empty">No encontramos productos con esos filtros.</p>';
  grid.querySelectorAll('[data-add]').forEach((btn) => btn.addEventListener('click', (e) => {
    e.preventDefault();
    const p = todosPorId.get(Number(btn.dataset.add));
    carritoAgregar(p.id, 1);
    mostrarAvisoCarrito(`"${p.nombre}" agregado al carrito.`);
  }));
}

async function buscarConFiltros() {
  sugerenciaBox.hidden = true;
  const texto = document.getElementById('fTexto').value.trim();
  const departamento = document.getElementById('fDepartamento').value;
  const etiqueta = document.getElementById('fEtiqueta').value;
  const aroma = document.getElementById('fAroma').value.trim();
  const precioMin = document.getElementById('fPrecioMin').value;
  const precioMax = document.getElementById('fPrecioMax').value;

  const usaSoloTexto = texto && !departamento && !etiqueta && !aroma && !precioMin && !precioMax;

  if (usaSoloTexto) {
    // Búsqueda simple por texto: si no hay resultados, el backend sugiere el
    // producto más parecido ("¿quisiste decir...?").
    const res = await fetch(`/api/productos/buscar?q=${encodeURIComponent(texto)}`);
    const data = await res.json();
    if (data.resultados.length === 0 && data.sugerencia) {
      sugerenciaBox.hidden = false;
      sugerenciaBox.innerHTML = `¿Quisiste decir <a href="producto.html?id=${data.sugerencia.id}">"${data.sugerencia.nombre}"</a>?`;
    } else if (data.resultados.length === 0) {
      sugerenciaBox.hidden = false;
      sugerenciaBox.textContent = 'No hay productos que se parezcan a esa búsqueda por ahora.';
    }
    renderResultados(data.resultados);
    return;
  }

  const params = new URLSearchParams();
  if (texto) params.set('q', texto);
  if (departamento) params.set('departamento', departamento);
  if (etiqueta) params.set('etiqueta', etiqueta);
  if (aroma) params.set('aroma', aroma);
  if (precioMin) params.set('precio_min', precioMin);
  if (precioMax) params.set('precio_max', precioMax);

  const res = await fetch(`/api/productos/filtrar?${params.toString()}`);
  const resultados = await res.json();
  if (resultados.length === 0) {
    sugerenciaBox.hidden = false;
    sugerenciaBox.textContent = 'No hay productos que cumplan con esos filtros. Prueba ampliando el rango de precio o quitando algún filtro.';
  }
  renderResultados(resultados);
}

document.getElementById('buscarBtn').addEventListener('click', buscarConFiltros);
document.getElementById('fTexto').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscarConFiltros(); });
document.getElementById('limpiarBtn').addEventListener('click', () => {
  document.querySelectorAll('.filtros-panel input').forEach((i) => { i.value = ''; });
  document.getElementById('fDepartamento').value = '';
  document.getElementById('fEtiqueta').value = '';
  buscarConFiltros();
});

document.getElementById('anioFooter').textContent = new Date().getFullYear();

// ---------------------------------------------------------------------------
// Prellenar filtros desde la URL (ej. desde un recuadro de categoría de la
// página principal: buscar.html?etiqueta=Palma, o desde el buscador rápido
// del header: buscar.html?q=vainilla)
// ---------------------------------------------------------------------------
(async function inicializar() {
  await cargarEtiquetasSelect();
  const params = new URLSearchParams(location.search);
  if (params.get('q')) document.getElementById('fTexto').value = params.get('q');
  if (params.get('etiqueta')) document.getElementById('fEtiqueta').value = params.get('etiqueta');
  buscarConFiltros();
})();

socket.on('productos:actualizados', (cambios) => {
  let hubo = false;
  for (const { id, stock } of cambios) {
    const p = todosPorId.get(id);
    if (p) { p.stock = stock; hubo = true; }
  }
  if (hubo) renderResultados([...todosPorId.values()]);
});
