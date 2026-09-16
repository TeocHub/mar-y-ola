// public/admin/js/login.js
const form = document.getElementById('loginForm');
const msg = document.getElementById('loginMsg');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.textContent = '';
  msg.className = 'gate__msg';

  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;

  try {
    const res = await fetch('/api/auth/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      msg.textContent = data.error || 'No se pudo iniciar sesión.';
      msg.className = 'gate__msg gate__msg--error';
      return;
    }
    window.location.href = 'index.html';
  } catch (err) {
    msg.textContent = 'Error de conexión con el servidor.';
    msg.className = 'gate__msg gate__msg--error';
  }
});
