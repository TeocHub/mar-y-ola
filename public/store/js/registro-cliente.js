// public/store/js/registro-cliente.js
const form = document.getElementById('registroForm');
const msg = document.getElementById('regMsg');
const captchaPregunta = document.getElementById('captchaPregunta');

async function cargarCaptcha() {
  const res = await fetch('/api/auth/captcha');
  const data = await res.json();
  captchaPregunta.textContent = data.pregunta;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.textContent = '';
  msg.className = 'pos-extra-msg';

  try {
    const res = await fetch('/api/auth/cliente/registro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: document.getElementById('regNombre').value.trim(),
        email: document.getElementById('regEmail').value.trim(),
        password: document.getElementById('regPassword').value,
        rut: document.getElementById('regRut').value.trim(),
        telefono: document.getElementById('regTelefono').value.trim(),
        captcha_respuesta: document.getElementById('captchaRespuesta').value,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      msg.textContent = data.error || 'No se pudo crear la cuenta.';
      msg.className = 'pos-extra-msg error';
      await cargarCaptcha(); // se generó uno nuevo en el servidor; hay que refrescarlo igual si falló
      document.getElementById('captchaRespuesta').value = '';
      return;
    }
    window.location.href = 'index.html';
  } catch (err) {
    msg.textContent = 'Error de conexión con el servidor.';
    msg.className = 'pos-extra-msg error';
  }
});

cargarCaptcha();
