// public/admin/js/scanner.js
// -----------------------------------------------------------------------------
// PREPARACIÓN PARA LECTOR DE CÓDIGO DE BARRAS / ESCÁNER DE MANO
// -----------------------------------------------------------------------------
// La mayoría de los lectores de código de barras USB/Bluetooth (y muchas
// cámaras con apps de escaneo) se comportan ante el sistema operativo como un
// teclado: "tipean" muy rápido los caracteres del código y terminan con Enter.
//
// Estrategia: mantenemos un <input> oculto siempre enfocado (#scannerInput).
// Detectamos ráfagas de tecleo (delta entre teclas < UMBRAL_MS) para
// diferenciar "un humano escribiendo" de "un lector disparando el código
// completo en milisegundos". Al detectar Enter tras una ráfaga válida,
// disparamos window.onCodigoEscaneado(codigo).
//
// TODO (futuro): si se integra una cámara para escaneo (p.ej. librería
// html5-qrcode o una app nativa), esa integración sólo necesita llamar a
// window.onCodigoEscaneado(codigo) directamente — el resto del POS (pos.js)
// ya sabe cómo buscar el producto por codigo_barras vía
// GET /api/productos/codigo/:codigo y agregarlo al carrito.
// -----------------------------------------------------------------------------

(function () {
  const UMBRAL_MS = 40; // lectores típicos escriben cada tecla en <30-40ms
  const input = document.getElementById('scannerInput');
  if (!input) return;

  let buffer = '';
  let ultimaTecla = 0;

  function mantenerFoco() {
    // Evita que el foco se pierda al tocar botones del POS con pantalla táctil.
    setTimeout(() => input.focus({ preventScroll: true }), 50);
  }
  document.addEventListener('click', mantenerFoco);
  mantenerFoco();

  input.addEventListener('keydown', (e) => {
    const ahora = Date.now();
    const esRafaga = ahora - ultimaTecla < UMBRAL_MS;
    ultimaTecla = ahora;

    if (e.key === 'Enter') {
      if (buffer.length >= 6) {
        // Código plausible (la mayoría de codigo_barras EAN/UPC tiene 8-13 dígitos)
        window.onCodigoEscaneado && window.onCodigoEscaneado(buffer);
      }
      buffer = '';
      e.preventDefault();
      return;
    }

    if (e.key.length === 1) {
      buffer = esRafaga || buffer === '' ? buffer + e.key : e.key;
    }
  });

  // Variable de referencia para una futura integración de cámara:
  // window.CAMARA_ESCANER_ACTIVA = false;
})();
