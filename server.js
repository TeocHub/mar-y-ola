// server.js
// -----------------------------------------------------------------------------
// Punto de entrada único. Un solo proceso Node sirve los tres "subdominios"
// (maryola.cl, store.maryola.cl, admin.maryola.cl) y comparte la misma base
// SQLite y el mismo bus de eventos Socket.io, para que un cambio de stock en
// el POS físico se refleje al instante en la tienda online y viceversa.
// -----------------------------------------------------------------------------

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const { Server } = require('socket.io');

const { resolverEntorno } = require('./middleware/subdomain');
const apiRoutes = require('./routes/api.routes');

const PORT = process.env.PORT || 3000;
// Dominio base para cookies compartidas entre subdominios en producción.
// En localhost se ignora automáticamente (los navegadores no aceptan un
// "domain" con punto inicial para localhost).
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || null; // ej: '.maryola.cl'

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }, // en producción: restringir a los 3 subdominios reales
});

app.use(express.json());
app.use(cookieParser());
app.use(resolverEntorno);

// ---------------------------------------------------------------------------
// Archivos estáticos por entorno. Sirve la misma carpeta ya sea que el
// request llegue por subdominio real (store.maryola.cl/) o por el fallback
// de ruta usado en desarrollo local (localhost:3000/store/).
// ---------------------------------------------------------------------------
function estaticoPorEntorno(nombreEntorno, carpeta) {
  const servir = express.static(carpeta, { extensions: ['html'] });
  return (req, res, next) => {
    if (req.entorno !== nombreEntorno) return next();
    if (req.rutaFallback) {
      const urlOriginal = req.url;
      req.url = req.url.replace(new RegExp(`^/${nombreEntorno}`), '') || '/';
      return servir(req, res, (err) => {
        req.url = urlOriginal;
        next(err);
      });
    }
    return servir(req, res, next);
  };
}

app.use(estaticoPorEntorno('store', path.join(__dirname, 'public', 'store')));
app.use(estaticoPorEntorno('admin', path.join(__dirname, 'public', 'admin')));
app.use(estaticoPorEntorno('main', path.join(__dirname, 'public', 'main')));

// ---------------------------------------------------------------------------
// API compartida (/api/...) — disponible igual desde cualquier entorno.
// ---------------------------------------------------------------------------
app.use('/api', apiRoutes(io));

// Cookie de sesión mínima compartida entre entornos (ejemplo de referencia
// para cuando se agregue login real de clientes/vendedores).
app.use((req, res, next) => {
  if (!req.cookies.mo_session) {
    const opciones = { httpOnly: true, sameSite: 'lax' };
    if (COOKIE_DOMAIN) opciones.domain = COOKIE_DOMAIN;
    res.cookie('mo_session', `guest_${Date.now()}`, opciones);
  }
  next();
});

// ---------------------------------------------------------------------------
// Fallback 404 simple
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).send('Página no encontrada en Mar y Ola.');
});

// ---------------------------------------------------------------------------
// SOCKET.IO — eventos compartidos entre store.maryola.cl y admin.maryola.cl
//   'productos:actualizados' -> [{id, stock}]   (emitido por lib/ventas.js)
//   'venta:nueva'            -> {id, total, metodo_pago, tipo, canal, fecha}
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado: ${socket.id} (${socket.handshake.headers.referer || 'origen desconocido'})`);

  socket.on('disconnect', () => {
    console.log(`🔌 Cliente desconectado: ${socket.id}`);
  });
});

server.listen(PORT, () => {
  console.log(`
  🌊  Mar y Ola — servidor activo en el puerto ${PORT}
  ------------------------------------------------------------
  Landing (main) ......... http://localhost:${PORT}/
  Tienda (store) .......... http://localhost:${PORT}/store/       (fallback local)
  Admin/POS (admin) ....... http://localhost:${PORT}/admin/        (fallback local)

  Para simular subdominios reales en Lubuntu, agrega a /etc/hosts:
    127.0.0.1  maryola.local store.maryola.local admin.maryola.local
  y visita http://store.maryola.local:${PORT}/
  ------------------------------------------------------------
  `);
});
