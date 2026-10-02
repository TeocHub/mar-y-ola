// public/store/js/buscar.js
const socket = io();
const grid = document.getElementById('productGrid');
const sugerenciaBox = document.getElementById('sugerenciaBox');
const todosPorId = new Map();

async function cargarEtiquetasSelects() {
  const res = await fetch('/api/etiquetas');
  const etiquetas = await res.json();
  const materiales = etiquetas.filter((e) => e.tipo === 'material');
  const colecciones = etiquetas.filter((e) => e.tipo === 'coleccion');

  document.getElementById('fMaterial').innerHTML = '<option value="">Todos</option>' + materiales.map((e) => `<option value="${e.nombre}">${e.nombre}</option>`).join('');
  document.getElementById('fCategoria').innerHTML = '<option value="">Todas</option>' + colecciones.map((e) => `<option value="${e.nombre}">${e.nombre}</option>`).join('');
}

function tarjetaHTML(p) {
  const tieneVariantes = p.tiene_variantes;
  const agotado = tieneVariantes ? (p.variantes || []).every((v) => v.stock <= 0) : p.stock <= 0;
  const stockBajo = !tieneVariantes && !agotado && p.stock <= 4;
  const precioLabel = tieneVariantes ? `Desde $${(p.precio_desde ?? p.precio).toLocaleString('es-CL')}` : `$${p.precio.toLocaleString('es-CL')}`;
  todosPorId.set(p.id, p);
  return `
    <article class="product-card ${agotado ? 'is-agotado' : ''}">
      <a href="producto.html?id=${p.id}" class="product-card__link">
        <div class="product-card__img">${p.imagen_url ? `<img src="${p.imagen_url}" alt="${p.nombre}">` : 'Foto próximamente'}</div>
        <div class="product-card__body">
          <span class="product-card__cat">${p.categoria}${p.aroma ? ` · ${p.aroma}` : ''}</span>
          <h3 class="product-card__name">${p.nombre}</h3>
          <span class="product-card__stock ${stockBajo ? 'is-low' : ''}">${agotado ? 'Agotado' : tieneVariantes ? `${p.variantes.length} opciones` : stockBajo ? `¡Últimas ${p.stock} unidades!` : 'Disponible'}</span>
          <span class="product-card__price">${precioLabel}</span>
        </div>
      </a>
      ${tieneVariantes
        ? `<a href="producto.html?id=${p.id}" class="product-card__addbtn" style="text-align:center; text-decoration:none; display:block;">${agotado ? 'Agotado' : 'Ver opciones'}</a>`
        : `<button class="product-card__addbtn" data-add="${p.id}" ${agotado ? 'disabled' : ''}>${agotado ? 'Agotado' : 'Agregar al carrito'}</button>`}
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
  const material = document.getElementById('fMaterial').value;
  const categoria = document.getElementById('fCategoria').value;
  const aroma = document.getElementById('fAroma').value.trim();
  const precioMin = document.getElementById('fPrecioMin').value;
  const precioMax = document.getElementById('fPrecioMax').value;

  const usaSoloTexto = texto && !departamento && !material && !categoria && !aroma && !precioMin && !precioMax;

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

  const etiquetasElegidas = [material, categoria].filter(Boolean);
  const params = new URLSearchParams();
  if (texto) params.set('q', texto);
  if (departamento) params.set('departamento', departamento);
  if (etiquetasElegidas.length) params.set('etiquetas', etiquetasElegidas.join(','));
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
  document.getElementById('fMaterial').value = '';
  document.getElementById('fCategoria').value = '';
  buscarConFiltros();
});

document.getElementById('anioFooter').textContent = new Date().getFullYear();

// ---------------------------------------------------------------------------
// Prellenar filtros desde la URL (ej. desde un recuadro de categoría de la
// página principal: buscar.html?etiquetas=Palma, o desde el buscador rápido
// del header: buscar.html?q=vainilla)
// ---------------------------------------------------------------------------
(async function inicializar() {
  await cargarEtiquetasSelects();
  const params = new URLSearchParams(location.search);
  if (params.get('q')) document.getElementById('fTexto').value = params.get('q');
  const etiquetaUrl = params.get('etiquetas') || params.get('etiqueta'); // acepta enlaces viejos con el nombre en singular
  if (etiquetaUrl) {
    const enMaterial = [...document.getElementById('fMaterial').options].some((o) => o.value === etiquetaUrl);
    if (enMaterial) document.getElementById('fMaterial').value = etiquetaUrl;
    else document.getElementById('fCategoria').value = etiquetaUrl;
  }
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
