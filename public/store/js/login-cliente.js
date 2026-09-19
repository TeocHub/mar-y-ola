// public/store/js/login-cliente.js
const form = document.getElementById('loginForm');
const msg = document.getElementById('loginMsg');

// Si el cliente llegó a login.html desde el checkout, lo mandamos de vuelta
// ahí después de entrar (en vez de dejarlo en la página principal).
const destinoPostLogin = new URLSearchParams(location.search).get('volver') || 'index.html';

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  msg.textContent = '';
  msg.className = 'pos-extra-msg';

  try {
    const res = await fetch('/api/auth/cliente/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: document.getElementById('loginEmail').value.trim(),
        password: document.getElementById('loginPassword').value,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      msg.textContent = data.error || 'No se pudo iniciar sesión.';
      msg.className = 'pos-extra-msg error';
      return;
    }
    window.location.href = destinoPostLogin;
  } catch (err) {
    msg.textContent = 'Error de conexión con el servidor.';
    msg.className = 'pos-extra-msg error';
  }
});
