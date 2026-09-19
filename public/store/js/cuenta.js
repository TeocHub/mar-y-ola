// public/store/js/cuenta.js
let direcciones = [];

async function cargarPerfil() {
  const res = await fetch('/api/auth/cliente/perfil');
  if (res.status === 401) { window.location.href = 'login.html?volver=cuenta.html'; return; }
  const data = await res.json();
  const c = data.cliente;
  document.getElementById('puntosLabel').textContent = c.puntos;
  document.getElementById('pNombre').value = c.nombre;
  document.getElementById('pEmail').value = c.email;
  document.getElementById('pTelefono').value = c.telefono || '';
  document.getElementById('pRut').value = c.rut || '';
  document.getElementById('pDia').value = c.fecha_nacimiento_dia || '';
  document.getElementById('pMes').value = c.fecha_nacimiento_mes || '';
}

document.getElementById('perfilForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('perfilMsg');
  try {
    const res = await fetch('/api/auth/cliente/perfil', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: document.getElementById('pNombre').value.trim(),
        telefono: document.getElementById('pTelefono').value.trim(),
        rut: document.getElementById('pRut').value.trim(),
        fecha_nacimiento_dia: document.getElementById('pDia').value || null,
        fecha_nacimiento_mes: document.getElementById('pMes').value || null,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) { msg.textContent = data.error || 'No se pudo guardar.'; msg.className = 'pos-extra-msg error'; return; }
    msg.textContent = 'Datos actualizados.';
    msg.className = 'pos-extra-msg ok';
  } catch { msg.textContent = 'Error de conexión.'; msg.className = 'pos-extra-msg error'; }
});

document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('passMsg');
  try {
    const res = await fetch('/api/auth/cliente/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password_actual: document.getElementById('passActual').value,
        password_nueva: document.getElementById('passNueva').value,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) { msg.textContent = data.error || 'No se pudo cambiar.'; msg.className = 'pos-extra-msg error'; return; }
    msg.textContent = 'Contraseña actualizada.';
    msg.className = 'pos-extra-msg ok';
    e.target.reset();
  } catch { msg.textContent = 'Error de conexión.'; msg.className = 'pos-extra-msg error'; }
});

// ---------------------------------------------------------------------------
// Direcciones
// ---------------------------------------------------------------------------
async function cargarDirecciones() {
  const res = await fetch('/api/auth/cliente/direcciones');
  direcciones = await res.json();
  renderDirecciones();
}

function renderDirecciones() {
  const cont = document.getElementById('direccionesLista');
  cont.innerHTML = direcciones.length ? direcciones.map((d) => `
    <div class="direccion-card ${d.predeterminada ? 'is-predeterminada' : ''}">
      <div class="direccion-card__texto">
        <span class="direccion-card__etiqueta">${d.etiqueta || 'Dirección'}${d.predeterminada ? ' · Predeterminada' : ''}</span><br>
        ${d.direccion}${d.comuna ? `, ${d.comuna}` : ''}${d.telefono_contacto ? ` · ${d.telefono_contacto}` : ''}
      </div>
      <div class="direccion-card__acciones">
        ${!d.predeterminada ? `<button data-predeterminar="${d.id}">Usar por defecto</button>` : ''}
        <button data-borrar-direccion="${d.id}">Eliminar</button>
      </div>
    </div>`).join('') : '<p class="cart-empty">Todavía no tienes direcciones guardadas.</p>';

  cont.querySelectorAll('[data-predeterminar]').forEach((b) => b.addEventListener('click', () => predeterminarDireccion(Number(b.dataset.predeterminar))));
  cont.querySelectorAll('[data-borrar-direccion]').forEach((b) => b.addEventListener('click', () => borrarDireccion(Number(b.dataset.borrarDireccion))));
}

async function predeterminarDireccion(id) {
  await fetch(`/api/auth/cliente/direcciones/${id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ predeterminada: true }),
  });
  cargarDirecciones();
}

async function borrarDireccion(id) {
  if (!confirm('¿Eliminar esta dirección?')) return;
  await fetch(`/api/auth/cliente/direcciones/${id}`, { method: 'DELETE' });
  cargarDirecciones();
}

document.getElementById('direccionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('direccionMsg');
  try {
    const res = await fetch('/api/auth/cliente/direcciones', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        etiqueta: document.getElementById('dEtiqueta').value.trim(),
        direccion: document.getElementById('dDireccion').value.trim(),
        comuna: document.getElementById('dComuna').value.trim(),
        telefono_contacto: document.getElementById('dTelefono').value.trim(),
        predeterminada: document.getElementById('dPredeterminada').checked,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) { msg.textContent = data.error || 'No se pudo guardar.'; msg.className = 'pos-extra-msg error'; return; }
    msg.textContent = 'Dirección guardada.';
    msg.className = 'pos-extra-msg ok';
    e.target.reset();
    cargarDirecciones();
  } catch { msg.textContent = 'Error de conexión.'; msg.className = 'pos-extra-msg error'; }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await fetch('/api/auth/cliente/logout', { method: 'POST' });
  window.location.href = 'index.html';
});

cargarPerfil();
cargarDirecciones();
