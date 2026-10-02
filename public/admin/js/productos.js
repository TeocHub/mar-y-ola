// public/admin/js/productos.js
// -----------------------------------------------------------------------------
// CRUD de productos desde la interfaz, sin tocar código ni la base de datos a
// mano. Pensado también para cargar el inventario real por primera vez: el
// campo "Stock" de la tabla se guarda apenas cambias el número (blur/Enter),
// ideal para hacer un recuento rápido producto por producto.
// -----------------------------------------------------------------------------

const socket = io();
let productos = [];
let etiquetas = [];

const form = document.getElementById('productoForm');
const formTitulo = document.getElementById('formTitulo');
const formMsg = document.getElementById('formMsg');
const btnCancelarEdicion = document.getElementById('btnCancelarEdicion');
const etiquetasGrid = document.getElementById('etiquetasGrid');

const campos = {
  id: document.getElementById('productoId'),
  nombre: document.getElementById('pNombre'),
  departamento: document.getElementById('pDepartamento'),
  categoria: document.getElementById('pCategoria'),
  aroma: document.getElementById('pAroma'),
  precio: document.getElementById('pPrecio'),
  precio_mayorista: document.getElementById('pPrecioMayorista'),
  cantidad_mayorista: document.getElementById('pCantidadMayorista'),
  stock: document.getElementById('pStock'),
  descuento_frasco: document.getElementById('pDescuentoFrasco'),
  codigo_barras: document.getElementById('pCodigoBarras'),
  imagen_url: document.getElementById('pImagen'),
  descripcion: document.getElementById('pDescripcion'),
};

async function cargarProductos() {
  const res = await fetch('/api/admin/productos');
  productos = await res.json();
  actualizarDatalistCategorias();
  renderTabla();
}

async function cargarEtiquetas() {
  const res = await fetch('/api/admin/etiquetas');
  etiquetas = await res.json();
  renderEtiquetasGrid();
  poblarFiltroEtiquetas();
}

function poblarFiltroEtiquetas() {
  const sel = document.getElementById('filtroEtiqueta');
  const actual = sel.value;
  const materiales = etiquetas.filter((e) => e.tipo === 'material');
  const colecciones = etiquetas.filter((e) => e.tipo === 'coleccion');
  sel.innerHTML = '<option value="">Todas las ceras/categorías</option>'
    + (materiales.length ? `<optgroup label="Tipo de cera">${materiales.map((e) => `<option value="${e.id}">${e.nombre}</option>`).join('')}</optgroup>` : '')
    + (colecciones.length ? `<optgroup label="Categorías">${colecciones.map((e) => `<option value="${e.id}">${e.nombre}</option>`).join('')}</optgroup>` : '');
  sel.value = actual;
}

function renderEtiquetasGrid(seleccionadas = []) {
  etiquetasGrid.innerHTML = etiquetas.map((et) => `
    <span class="etiqueta-chip">
      <label class="etiqueta-check" title="Marcar/desmarcar para este producto">
        <input type="checkbox" value="${et.id}" ${seleccionadas.includes(et.id) ? 'checked' : ''}>
        ${et.nombre} <span class="etiqueta-tipo-label">${et.tipo === 'material' ? '· material' : '· categoría'}</span>
      </label>
      <button type="button" class="etiqueta-renombrar" data-cambiar-tipo="${et.id}" title="Cambiar entre material/categoría">⇄</button>
      <button type="button" class="etiqueta-renombrar" data-renombrar="${et.id}" title="Renombrar">✎</button>
      <button type="button" class="etiqueta-borrar" data-borrar="${et.id}" title="Eliminar etiqueta por completo">✕</button>
    </span>`).join('') || '<span class="cart-empty">Todavía no hay etiquetas creadas.</span>';

  etiquetasGrid.querySelectorAll('[data-borrar]').forEach((btn) => {
    btn.addEventListener('click', () => borrarEtiqueta(Number(btn.dataset.borrar)));
  });
  etiquetasGrid.querySelectorAll('[data-renombrar]').forEach((btn) => {
    btn.addEventListener('click', () => renombrarEtiqueta(Number(btn.dataset.renombrar)));
  });
  etiquetasGrid.querySelectorAll('[data-cambiar-tipo]').forEach((btn) => {
    btn.addEventListener('click', () => cambiarTipoEtiqueta(Number(btn.dataset.cambiarTipo)));
  });
}

async function cambiarTipoEtiqueta(id) {
  const et = etiquetas.find((e) => e.id === id);
  if (!et) return;
  const nuevoTipo = et.tipo === 'material' ? 'coleccion' : 'material';
  const seleccionadasActuales = [...etiquetasGrid.querySelectorAll('input:checked')].map((i) => Number(i.value));
  const res = await fetch(`/api/admin/etiquetas/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tipo: nuevoTipo }),
  });
  const data = await res.json();
  if (!data.ok) { alert(data.error || 'No se pudo cambiar el tipo.'); return; }
  await cargarEtiquetas();
  renderEtiquetasGrid(seleccionadasActuales);
}

async function borrarEtiqueta(id) {
  const et = etiquetas.find((e) => e.id === id);
  if (!et) return;
  if (!confirm(`¿Eliminar la etiqueta "${et.nombre}" por completo? Se quitará de todos los productos que la tengan (los productos no se borran, sólo la etiqueta).`)) return;
  const seleccionadasActuales = [...etiquetasGrid.querySelectorAll('input:checked')].map((i) => Number(i.value)).filter((v) => v !== id);
  await fetch(`/api/admin/etiquetas/${id}`, { method: 'DELETE' });
  await cargarEtiquetas();
  renderEtiquetasGrid(seleccionadasActuales);
}

async function renombrarEtiqueta(id) {
  const et = etiquetas.find((e) => e.id === id);
  if (!et) return;
  const nuevoNombre = prompt('Nuevo nombre para la etiqueta:', et.nombre);
  if (!nuevoNombre || !nuevoNombre.trim() || nuevoNombre.trim() === et.nombre) return;
  const seleccionadasActuales = [...etiquetasGrid.querySelectorAll('input:checked')].map((i) => Number(i.value));
  const res = await fetch(`/api/admin/etiquetas/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre: nuevoNombre.trim() }),
  });
  const data = await res.json();
  if (!data.ok) { alert(data.error || 'No se pudo renombrar.'); return; }
  await cargarEtiquetas();
  renderEtiquetasGrid(seleccionadasActuales);
}

document.getElementById('btnCrearEtiqueta').addEventListener('click', async () => {
  const input = document.getElementById('nuevaEtiqueta');
  const tipo = document.getElementById('nuevaEtiquetaTipo').value;
  const nombre = input.value.trim();
  if (!nombre) return;
  const seleccionadasActuales = [...etiquetasGrid.querySelectorAll('input:checked')].map((i) => Number(i.value));
  const res = await fetch('/api/admin/etiquetas', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nombre, tipo }),
  });
  const data = await res.json();
  if (data.ok) {
    input.value = '';
    await cargarEtiquetas();
    renderEtiquetasGrid([...seleccionadasActuales, data.etiqueta.id]);
  }
});

function actualizarDatalistCategorias() {
  const categorias = [...new Set(productos.map((p) => p.categoria))].sort();
  document.getElementById('categoriasExistentes').innerHTML = categorias.map((c) => `<option value="${c}">`).join('');
}

// ---------------------------------------------------------------------------
// Tabla + filtros
// ---------------------------------------------------------------------------
const buscador = document.getElementById('buscador');
const filtroDepto = document.getElementById('filtroDepto');
const filtroEtiqueta = document.getElementById('filtroEtiqueta');
const verInactivos = document.getElementById('verInactivos');
[buscador, filtroDepto, filtroEtiqueta, verInactivos].forEach((el) => el.addEventListener('input', renderTabla));

function renderTabla() {
  const texto = buscador.value.trim().toLowerCase();
  const depto = filtroDepto.value;
  const etiquetaId = filtroEtiqueta.value;
  const incluirInactivos = verInactivos.checked;

  const filtrados = productos.filter((p) => {
    if (!incluirInactivos && !p.activo) return false;
    if (depto && p.departamento !== depto) return false;
    if (etiquetaId && !(p.etiqueta_ids || '').split(',').includes(etiquetaId)) return false;
    if (texto && !`${p.nombre} ${p.aroma}`.toLowerCase().includes(texto)) return false;
    return true;
  });

  const body = document.getElementById('productosBody');
  body.innerHTML = filtrados.length ? filtrados.map(filaHTML).join('') : '<tr><td colspan="8">Sin resultados.</td></tr>';

  body.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => cargarEnFormulario(Number(b.dataset.editar))));
  body.querySelectorAll('[data-baja]').forEach((b) => b.addEventListener('click', () => darDeBaja(Number(b.dataset.baja))));
  body.querySelectorAll('[data-reactivar]').forEach((b) => b.addEventListener('click', () => reactivar(Number(b.dataset.reactivar))));
  body.querySelectorAll('[data-stock]').forEach((inp) => {
    inp.addEventListener('change', () => guardarStockRapido(Number(inp.dataset.stock), inp));
  });
  body.querySelectorAll('[data-depto]').forEach((sel) => {
    sel.addEventListener('change', () => cambiarDepartamento(Number(sel.dataset.depto), sel.value));
  });
}

async function cambiarDepartamento(id, departamento) {
  const res = await fetch(`/api/admin/productos/${id}/departamento`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ departamento }),
  });
  const data = await res.json();
  if (data.ok) {
    const p = productos.find((prod) => prod.id === id);
    if (p) p.departamento = departamento;
    renderTabla();
  } else {
    alert(data.error || 'No se pudo cambiar el departamento.');
    await cargarProductos();
  }
}

function filaHTML(p) {
  return `
    <tr class="${p.activo ? '' : 'row--inactivo'}">
      <td>${p.nombre}</td>
      <td>
        <select class="depto-rapido" data-depto="${p.id}" ${p.activo ? '' : 'disabled'}>
          <option value="decoarte" ${p.departamento === 'decoarte' ? 'selected' : ''}>Decoarte</option>
          <option value="candeleria" ${p.departamento === 'candeleria' ? 'selected' : ''}>Candelería</option>
        </select>
      </td>
      <td>${p.categoria}</td>
      <td>${p.aroma || '—'}</td>
      <td>$${p.precio.toLocaleString('es-CL')}</td>
      <td>${p.descuento_frasco > 0 ? `−$${p.descuento_frasco.toLocaleString('es-CL')}` : '—'}</td>
      <td><input type="number" min="0" class="stock-rapido" value="${p.stock}" data-stock="${p.id}" ${p.activo ? '' : 'disabled'}></td>
      <td class="prod-acciones">
        <button data-editar="${p.id}" title="Editar">Editar</button>
        ${p.activo
          ? `<button data-baja="${p.id}" class="btn-baja" title="Desactivar">Desactivar</button>`
          : `<button data-reactivar="${p.id}" class="btn-reactivar" title="Reactivar">Reactivar</button>`}
      </td>
    </tr>`;
}

async function guardarStockRapido(id, input) {
  const stock = Number(input.value);
  if (!Number.isInteger(stock) || stock < 0) { input.value = productos.find((p) => p.id === id).stock; return; }

  const res = await fetch(`/api/admin/productos/${id}/stock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stock }),
  });
  const data = await res.json();
  if (data.ok) {
    const p = productos.find((prod) => prod.id === id);
    if (p) p.stock = stock;
    input.style.background = '#E4F0E7';
    setTimeout(() => { input.style.background = ''; }, 800);
  }
}

async function darDeBaja(id) {
  if (!confirm('¿Desactivar este producto? Ya no aparecerá en la tienda ni en el POS, pero sus ventas históricas se conservan.')) return;
  await fetch(`/api/admin/productos/${id}`, { method: 'DELETE' });
  await cargarProductos();
}

async function reactivar(id) {
  const p = productos.find((prod) => prod.id === id);
  await fetch(`/api/admin/productos/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...p, activo: true }),
  });
  await cargarProductos();
}

// ---------------------------------------------------------------------------
// Formulario (crear / editar)
// ---------------------------------------------------------------------------
function cargarEnFormulario(id) {
  const p = productos.find((prod) => prod.id === id);
  if (!p) return;
  campos.id.value = p.id;
  campos.nombre.value = p.nombre;
  campos.departamento.value = p.departamento;
  campos.categoria.value = p.categoria;
  campos.aroma.value = p.aroma || '';
  campos.precio.value = p.precio;
  campos.precio_mayorista.value = p.precio_mayorista ?? '';
  campos.cantidad_mayorista.value = p.cantidad_mayorista ?? '';
  campos.stock.value = p.stock;
  campos.descuento_frasco.value = p.descuento_frasco || 0;
  campos.codigo_barras.value = p.codigo_barras || '';
  campos.imagen_url.value = p.imagen_url || '';
  campos.descripcion.value = p.descripcion || '';

  fetch(`/api/admin/productos/${id}/etiquetas`).then((r) => r.json()).then((ids) => renderEtiquetasGrid(ids));
  mostrarSeccionVariantes(id);

  formTitulo.textContent = `Editando: ${p.nombre}`;
  btnCancelarEdicion.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function limpiarFormulario() {
  form.reset();
  campos.id.value = '';
  formTitulo.textContent = 'Agregar producto nuevo';
  btnCancelarEdicion.hidden = true;
  formMsg.textContent = '';
  formMsg.className = 'prod-form__msg';
  renderEtiquetasGrid([]);
  ocultarSeccionVariantes();
}
btnCancelarEdicion.addEventListener('click', limpiarFormulario);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    nombre: campos.nombre.value.trim(),
    departamento: campos.departamento.value,
    categoria: campos.categoria.value.trim(),
    aroma: campos.aroma.value.trim(),
    precio: Number(campos.precio.value),
    precio_mayorista: campos.precio_mayorista.value === '' ? null : Number(campos.precio_mayorista.value),
    cantidad_mayorista: campos.cantidad_mayorista.value === '' ? null : Number(campos.cantidad_mayorista.value),
    stock: Number(campos.stock.value),
    descuento_frasco: Number(campos.descuento_frasco.value || 0),
    codigo_barras: campos.codigo_barras.value.trim() || null,
    imagen_url: campos.imagen_url.value.trim(),
    descripcion: campos.descripcion.value.trim(),
  };
  const etiquetaIds = [...etiquetasGrid.querySelectorAll('input:checked')].map((i) => Number(i.value));

  const id = campos.id.value;
  const url = id ? `/api/admin/productos/${id}` : '/api/admin/productos';
  const method = id ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      formMsg.textContent = data.error || 'No se pudo guardar el producto.';
      formMsg.className = 'prod-form__msg prod-form__msg--error';
      return;
    }

    const productoId = id || data.producto.id;
    await fetch(`/api/admin/productos/${productoId}/etiquetas`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ etiqueta_ids: etiquetaIds }),
    });

    formMsg.textContent = id ? 'Producto actualizado.' : 'Producto agregado — ahora puedes agregarle variantes si corresponde.';
    formMsg.className = 'prod-form__msg prod-form__msg--ok';
    await cargarProductos();
    cargarEnFormulario(productoId); // se queda en modo edición: así se pueden agregar variantes de inmediato
  } catch (err) {
    formMsg.textContent = 'Error de conexión con el servidor.';
    formMsg.className = 'prod-form__msg prod-form__msg--error';
  }
});

// ---------------------------------------------------------------------------
// Variantes (aroma, gramaje, metraje…)
// ---------------------------------------------------------------------------
let variantes = [];
let varianteProductoId = null;

function ocultarSeccionVariantes() {
  varianteProductoId = null;
  document.getElementById('variantesAviso').hidden = false;
  document.getElementById('variantesAviso').textContent = 'Guarda el producto primero para poder agregarle variantes.';
  document.getElementById('variantesLista').hidden = true;
  document.getElementById('varianteFormRow').hidden = true;
}

async function mostrarSeccionVariantes(productoId) {
  varianteProductoId = productoId;
  document.getElementById('variantesAviso').hidden = true;
  document.getElementById('variantesLista').hidden = false;
  document.getElementById('varianteFormRow').hidden = false;
  limpiarFormularioVariante();
  await cargarVariantes();
}

async function cargarVariantes() {
  if (!varianteProductoId) return;
  const res = await fetch(`/api/admin/productos/${varianteProductoId}/variantes`);
  variantes = await res.json();
  renderVariantes();
}

function renderVariantes() {
  const cont = document.getElementById('variantesLista');
  cont.innerHTML = variantes.length ? variantes.map((v) => `
    <div class="variante-card ${v.activo ? '' : 'row--inactivo'}">
      <span class="variante-card__nombre">${v.nombre}</span>
      <span class="variante-card__detalle">
        $${v.precio.toLocaleString('es-CL')}
        ${v.precio_mayorista ? ` · mayorista $${v.precio_mayorista.toLocaleString('es-CL')} desde ${v.cantidad_mayorista}` : ''}
      </span>
      <label>Stock <input type="number" min="0" class="variante-stock-rapido" value="${v.stock}" data-variante-stock="${v.id}" ${v.activo ? '' : 'disabled'}></label>
      <div class="variante-card__acciones">
        <button data-variante-editar="${v.id}">Editar</button>
        ${v.activo
          ? `<button data-variante-baja="${v.id}">Desactivar</button>`
          : `<button data-variante-alta="${v.id}">Reactivar</button>`}
      </div>
    </div>`).join('') : '<p class="cart-empty">Este producto todavía no tiene variantes.</p>';

  cont.querySelectorAll('[data-variante-stock]').forEach((inp) => {
    inp.addEventListener('change', () => guardarStockVariante(Number(inp.dataset.varianteStock), inp));
  });
  cont.querySelectorAll('[data-variante-editar]').forEach((b) => b.addEventListener('click', () => cargarVarianteEnFormulario(Number(b.dataset.varianteEditar))));
  cont.querySelectorAll('[data-variante-baja]').forEach((b) => b.addEventListener('click', () => cambiarActivoVariante(Number(b.dataset.varianteBaja), false)));
  cont.querySelectorAll('[data-variante-alta]').forEach((b) => b.addEventListener('click', () => cambiarActivoVariante(Number(b.dataset.varianteAlta), true)));
}

function cargarVarianteEnFormulario(id) {
  const v = variantes.find((x) => x.id === id);
  if (!v) return;
  document.getElementById('varianteEditId').value = v.id;
  document.getElementById('vNombre').value = v.nombre;
  document.getElementById('vPrecio').value = v.precio;
  document.getElementById('vPrecioMayorista').value = v.precio_mayorista ?? '';
  document.getElementById('vCantidadMayorista').value = v.cantidad_mayorista ?? '';
  document.getElementById('vStock').value = v.stock;
  document.getElementById('btnAgregarVariante').textContent = 'Guardar cambios';
  document.getElementById('btnCancelarVariante').hidden = false;
}

function limpiarFormularioVariante() {
  document.getElementById('varianteEditId').value = '';
  ['vNombre', 'vPrecio', 'vPrecioMayorista', 'vCantidadMayorista', 'vStock'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('btnAgregarVariante').textContent = 'Agregar variante';
  document.getElementById('btnCancelarVariante').hidden = true;
}
document.getElementById('btnCancelarVariante').addEventListener('click', limpiarFormularioVariante);

async function guardarStockVariante(id, input) {
  const stock = Number(input.value);
  if (!Number.isInteger(stock) || stock < 0) return;
  const res = await fetch(`/api/admin/productos/${varianteProductoId}/variantes/${id}/stock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stock }),
  });
  if ((await res.json()).ok) {
    const v = variantes.find((x) => x.id === id);
    if (v) v.stock = stock;
    input.style.background = '#E4F0E7';
    setTimeout(() => { input.style.background = ''; }, 800);
  }
}

async function cambiarActivoVariante(id, activo) {
  await fetch(`/api/admin/productos/${varianteProductoId}/variantes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activo }),
  });
  await cargarVariantes();
}

document.getElementById('btnAgregarVariante').addEventListener('click', async () => {
  if (!varianteProductoId) return;
  const editId = document.getElementById('varianteEditId').value;
  const payload = {
    nombre: document.getElementById('vNombre').value.trim(),
    precio: Number(document.getElementById('vPrecio').value),
    precio_mayorista: document.getElementById('vPrecioMayorista').value === '' ? null : Number(document.getElementById('vPrecioMayorista').value),
    cantidad_mayorista: document.getElementById('vCantidadMayorista').value === '' ? null : Number(document.getElementById('vCantidadMayorista').value),
    stock: Number(document.getElementById('vStock').value || 0),
  };
  const url = editId ? `/api/admin/productos/${varianteProductoId}/variantes/${editId}` : `/api/admin/productos/${varianteProductoId}/variantes`;
  const res = await fetch(url, {
    method: editId ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) { alert(data.error || 'No se pudo guardar la variante.'); return; }
  limpiarFormularioVariante();
  await cargarVariantes();
});

socket.on('catalogo:actualizado', cargarProductos);
socket.on('productos:actualizados', cargarProductos);

cargarProductos();
cargarEtiquetas();
