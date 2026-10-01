// public/admin/js/usuarios.js
let usuarios = [];

const form = document.getElementById('usuarioForm');
const formTitulo = document.getElementById('formTitulo');
const btnGuardar = document.getElementById('btnGuardarUsuario');
const btnCancelar = document.getElementById('btnCancelarEdicion');
const msg = document.getElementById('usuarioMsg');
const passwordLabel = document.getElementById('uPasswordLabel');

const ROL_LABEL = { admin: 'Admin', vendedor: 'Vendedor' };

async function cargarUsuarios() {
  const res = await fetch('/api/admin/usuarios');
  usuarios = await res.json();
  renderTabla();
}

function renderTabla() {
  const body = document.getElementById('usuariosBody');
  body.innerHTML = usuarios.map((u) => `
    <tr class="${u.activo ? '' : 'row--inactivo'}">
      <td>${u.nombre}</td>
      <td>${u.email}</td>
      <td>${ROL_LABEL[u.rol] || u.rol}</td>
      <td>${u.activo ? 'Activo' : 'Desactivado'}</td>
      <td class="prod-acciones">
        <button data-editar="${u.id}">Editar</button>
        ${u.activo
          ? `<button data-desactivar="${u.id}" class="btn-baja">Desactivar</button>`
          : `<button data-reactivar="${u.id}" class="btn-reactivar">Reactivar</button>`}
      </td>
    </tr>`).join('') || '<tr><td colspan="5">Todavía no hay cuentas creadas.</td></tr>';

  body.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => cargarEnFormulario(Number(b.dataset.editar))));
  body.querySelectorAll('[data-desactivar]').forEach((b) => b.addEventListener('click', () => cambiarActivo(Number(b.dataset.desactivar), false)));
  body.querySelectorAll('[data-reactivar]').forEach((b) => b.addEventListener('click', () => cambiarActivo(Number(b.dataset.reactivar), true)));
}

async function cambiarActivo(id, activo) {
  const u = usuarios.find((x) => x.id === id);
  const verbo = activo ? 'reactivar' : 'desactivar';
  if (!confirm(`¿Seguro que quieres ${verbo} la cuenta de ${u.nombre}?`)) return;
  const res = await fetch(`/api/admin/usuarios/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activo }),
  });
  const data = await res.json();
  if (!data.ok) { alert(data.error || 'No se pudo actualizar.'); return; }
  await cargarUsuarios();
}

function cargarEnFormulario(id) {
  const u = usuarios.find((x) => x.id === id);
  if (!u) return;
  document.getElementById('usuarioId').value = u.id;
  document.getElementById('uNombre').value = u.nombre;
  document.getElementById('uEmail').value = u.email;
  document.getElementById('uRol').value = u.rol;
  document.getElementById('uPassword').value = '';
  passwordLabel.textContent = 'Nueva contraseña (opcional — déjalo vacío para no cambiarla)';
  formTitulo.textContent = `Editando: ${u.nombre}`;
  btnGuardar.textContent = 'Guardar cambios';
  btnCancelar.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function limpiarFormulario() {
  form.reset();
  document.getElementById('usuarioId').value = '';
  passwordLabel.textContent = 'Contraseña (mínimo 6 caracteres)';
  formTitulo.textContent = 'Crear cuenta nueva';
  btnGuardar.textContent = 'Crear cuenta';
  btnCancelar.hidden = true;
  msg.textContent = '';
  msg.className = 'prod-form__msg';
}
btnCancelar.addEventListener('click', limpiarFormulario);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('usuarioId').value;
  const nombre = document.getElementById('uNombre').value.trim();
  const email = document.getElementById('uEmail').value.trim();
  const rol = document.getElementById('uRol').value;
  const password = document.getElementById('uPassword').value;

  if (!id && (!password || password.length < 6)) {
    msg.textContent = 'La contraseña es obligatoria (mínimo 6 caracteres) al crear una cuenta nueva.';
    msg.className = 'prod-form__msg prod-form__msg--error';
    return;
  }

  const payload = { nombre, email, rol };
  if (password) payload.password = password;

  try {
    const res = await fetch(id ? `/api/admin/usuarios/${id}` : '/api/admin/usuarios', {
      method: id ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      msg.textContent = data.error || 'No se pudo guardar.';
      msg.className = 'prod-form__msg prod-form__msg--error';
      return;
    }
    msg.textContent = id ? 'Cuenta actualizada.' : 'Cuenta creada.';
    msg.className = 'prod-form__msg prod-form__msg--ok';
    limpiarFormulario();
    await cargarUsuarios();
  } catch (err) {
    msg.textContent = 'Error de conexión con el servidor.';
    msg.className = 'prod-form__msg prod-form__msg--error';
  }
});

cargarUsuarios();
