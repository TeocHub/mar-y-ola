// public/admin/js/descuentos.js
const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
let codigos = [];

async function cargarCodigos() {
  const res = await fetch('/api/admin/codigos');
  codigos = await res.json();
  renderTabla();
}

function renderTabla() {
  const body = document.getElementById('codigosBody');
  body.innerHTML = codigos.length ? codigos.map((c) => `
    <tr class="${c.activo ? '' : 'row--inactivo'}">
      <td><strong>${c.codigo}</strong></td>
      <td>${c.tipo === 'porcentaje' ? 'Porcentaje' : 'Monto fijo'}</td>
      <td>${c.tipo === 'porcentaje' ? `${c.valor}%` : clp(c.valor)}</td>
      <td>${c.usos_actuales}${c.usos_maximos ? ` / ${c.usos_maximos}` : ' (sin límite)'}</td>
      <td>${c.vigente_desde || '—'} → ${c.vigente_hasta || '—'}</td>
      <td>${c.activo ? 'Activo' : 'Inactivo'}</td>
      <td><button data-toggle="${c.id}" class="${c.activo ? 'btn-baja' : 'btn-reactivar'}">${c.activo ? 'Desactivar' : 'Reactivar'}</button></td>
    </tr>`).join('') : '<tr><td colspan="7">Todavía no hay códigos creados.</td></tr>';

  body.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => alternar(Number(b.dataset.toggle))));
}

async function alternar(id) {
  const c = codigos.find((x) => x.id === id);
  await fetch(`/api/admin/codigos/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activo: !c.activo }),
  });
  await cargarCodigos();
}

const form = document.getElementById('codigoForm');
const msg = document.getElementById('codigoMsg');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    codigo: document.getElementById('cCodigo').value.trim(),
    tipo: document.getElementById('cTipo').value,
    valor: Number(document.getElementById('cValor').value),
    usos_maximos: document.getElementById('cUsosMaximos').value || null,
    vigente_desde: document.getElementById('cDesde').value || null,
    vigente_hasta: document.getElementById('cHasta').value || null,
  };
  try {
    const res = await fetch('/api/admin/codigos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      msg.textContent = data.error || 'No se pudo crear el código.';
      msg.className = 'prod-form__msg prod-form__msg--error';
      return;
    }
    msg.textContent = 'Código creado.';
    msg.className = 'prod-form__msg prod-form__msg--ok';
    form.reset();
    await cargarCodigos();
  } catch (err) {
    msg.textContent = 'Error de conexión con el servidor.';
    msg.className = 'prod-form__msg prod-form__msg--error';
  }
});

cargarCodigos();
