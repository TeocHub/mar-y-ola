// public/main/js/main.js
// Interactividad de la landing: menú móvil + validación nativa del formulario
// de contacto (simulación de envío exitoso, sin backend de correo todavía).

document.getElementById('anio').textContent = new Date().getFullYear();

const navToggle = document.getElementById('navToggle');
const nav = document.getElementById('nav');
navToggle.addEventListener('click', () => {
  const abierto = nav.classList.toggle('is-open');
  navToggle.setAttribute('aria-expanded', String(abierto));
});
nav.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => nav.classList.remove('is-open'));
});

// ---------------------------------------------------------------------------
// Formulario de contacto
// ---------------------------------------------------------------------------
const form = document.getElementById('contactForm');
const status = document.getElementById('formStatus');

const reglas = {
  nombre: (v) => v.trim().length >= 2 || 'Ingresa tu nombre completo.',
  correo: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || 'Ingresa un correo válido.',
  mensaje: (v) => v.trim().length >= 10 || 'Cuéntanos un poco más (mínimo 10 caracteres).',
};

function validarCampo(campo) {
  const input = form.elements[campo];
  const errorEl = form.querySelector(`[data-error-for="${campo}"]`);
  const resultado = reglas[campo](input.value);
  errorEl.textContent = resultado === true ? '' : resultado;
  return resultado === true;
}

Object.keys(reglas).forEach((campo) => {
  form.elements[campo].addEventListener('blur', () => validarCampo(campo));
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const valido = Object.keys(reglas).every((campo) => validarCampo(campo));
  if (!valido) {
    status.textContent = 'Revisa los campos marcados antes de enviar.';
    status.className = 'form__status';
    return;
  }

  // Simulación de envío exitoso (aquí en el futuro se conecta a un endpoint
  // real de correo, p.ej. POST /api/contacto).
  status.textContent = 'Enviando…';
  status.className = 'form__status';
  setTimeout(() => {
    status.textContent = '¡Gracias! Tu mensaje fue recibido, te responderemos pronto.';
    status.className = 'form__status form__status--ok';
    form.reset();
  }, 700);
});
