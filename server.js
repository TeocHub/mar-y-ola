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
const session = require('express-session');
const http = require('http');
const { Server } = require('socket.io');

const { resolverEntorno } = require('./middleware/subdomain');
const apiRoutes = require('./routes/api.routes');
const authRoutes = require('./routes/auth.routes');
const cotizacionesRoutes = require('./routes/cotizaciones.routes');

const PORT = process.env.PORT || 3000;
// Dominio base para cookies compartidas entre subdominios en producción.
// En localhost se ignora automáticamente (los navegadores no aceptan un
// "domain" con punto inicial para localhost).
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || null; // ej: '.maryola.cl'
const SESSION_SECRET = process.env.SESSION_SECRET || 'cambia-esto-en-produccion-mar-y-ola';
if (SESSION_SECRET === 'cambia-esto-en-produccion-mar-y-ola' && process.env.NODE_ENV === 'production') {
  console.warn('⚠ Estás en producción usando el SESSION_SECRET por defecto. Define la variable de entorno SESSION_SECRET con un valor propio y secreto.');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }, // en producción: restringir a los 3 subdominios reales
});

// Railway/Render/etc. terminan el HTTPS en su proxy y le reenvían la
// petición a tu app como HTTP simple. Sin esto, Express no se entera de que
// la conexión original SÍ era segura, y eso rompe las cookies "secure" de la
// sesión: el login parece funcionar (responde 200) pero el navegador nunca
// llega a guardar la cookie, así que la siguiente página no te reconoce
// como logueado y te vuelve a mandar al login. 'trust proxy' + cookie
// secure: 'auto' es la combinación recomendada por express-session para que
// la MISMA configuración funcione tanto en localhost (http) como detrás de
// un proxy en producción (https).
app.set('trust proxy', 1);

// El cotizador envía fotos de productos (ya comprimidas en el navegador), así
// que sus rutas aceptan cuerpos más grandes. Va ANTES del parser general:
// express.json() no vuelve a leer un cuerpo que ya fue leído.
app.use('/api/admin/cotizaciones', express.json({ limit: '40mb' }));
app.use(express.json());
app.use(cookieParser());
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto', // usa HTTPS si la conexión (real, vía trust proxy) es segura; si no, no lo exige
    maxAge: 1000 * 60 * 60 * 8, // 8 horas
    ...(COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {}),
  },
}));
app.use(resolverEntorno);

// ---------------------------------------------------------------------------
// Protección de las páginas de administración: cualquier página de
// admin.maryola.cl que no sea el login (o sus propios recursos) exige una
// sesión de equipo iniciada. La API ya se protege aparte en
// routes/api.routes.js (router.use('/admin', requireAdminSession)) — esto
// es una segunda capa para que ni siquiera se pueda CARGAR la pantalla del
// POS o el panel del dueño sin haber iniciado sesión.
// ---------------------------------------------------------------------------
function esRutaAdminPublica(rutaOriginal, rutaFallback) {
  const p = rutaFallback ? (rutaOriginal.replace(/^\/admin/, '') || '/') : rutaOriginal;
  return p === '/login.html' || p.startsWith('/css/') || p.startsWith('/js/');
}

// Páginas que sólo el rol 'admin' (no 'vendedor') puede abrir — el POS y la
// gestión de productos quedan disponibles para ambos roles.
const PAGINAS_SOLO_ADMIN = ['/dashboard.html', '/clientes.html', '/descuentos.html', '/reportes.html', '/usuarios.html'];
function esPaginaSoloAdmin(rutaOriginal, rutaFallback) {
  const p = rutaFallback ? (rutaOriginal.replace(/^\/admin/, '') || '/') : rutaOriginal;
  return PAGINAS_SOLO_ADMIN.includes(p);
}

app.use((req, res, next) => {
  if (req.entorno !== 'admin') return next();
  if (req.path.startsWith('/api')) return next(); // la API responde su propio 401/403 JSON
  if (esRutaAdminPublica(req.path, req.rutaFallback)) return next();
  if (!(req.session && req.session.admin)) {
    const destino = req.rutaFallback ? '/admin/login.html' : '/login.html';
    return res.redirect(destino);
  }
  if (esPaginaSoloAdmin(req.path, req.rutaFallback) && req.session.admin.rol !== 'admin') {
    const destino = req.rutaFallback ? '/admin/index.html' : '/index.html';
    return res.redirect(destino);
  }
  return next();
});

// ---------------------------------------------------------------------------
// Archivos estáticos por entorno. Sirve la misma carpeta ya sea que el
// request llegue por subdominio real (store.maryola.cl/) o por el fallback
// de ruta usado en desarrollo local (localhost:3000/store/).
// ---------------------------------------------------------------------------
function estaticoPorEntorno(nombreEntorno, carpeta) {
  const servir = express.static(carpeta, {
    extensions: ['html'],
    // Sin esto, el navegador (sobre todo Chrome/Android) puede seguir
    // sirviendo una versión vieja en caché de un .js/.css/.html después de
    // un deploy nuevo, haciendo parecer que un arreglo "no sirvió" cuando en
    // realidad nunca llegó a cargarse. Con 'no-cache', el navegador siempre
    // vuelve a preguntarle al servidor si cambió (barato, no es "no cachear
    // nada" — sigue siendo rápido vía 304 Not Modified cuando no cambió).
    setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
  });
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
app.use('/api/auth', authRoutes());
app.use('/api/admin/cotizaciones', cotizacionesRoutes());
app.use('/api', apiRoutes(io));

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
    127.0.0.1  maryola.test store.maryola.test admin.maryola.test
  y visita http://store.maryola.test:${PORT}/
  ------------------------------------------------------------
  `);
});
