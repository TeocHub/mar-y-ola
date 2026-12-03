// server.js
// -----------------------------------------------------------------------------
// Herramienta interna de Mar y Ola (Candelería + Decoarte): cotizaciones y
// costeo de productos. Sólo para las dueñas: todo, salvo la pantalla de
// ingreso, exige sesión iniciada.
// -----------------------------------------------------------------------------
const path = require('path');
const express = require('express');
const session = require('express-session');

const { db } = require('./database');
const { requireSession } = require('./lib/auth');
const authRoutes = require('./routes/auth.routes');
const cotizacionesRoutes = require('./routes/cotizaciones.routes');
const costeoRoutes = require('./routes/costeo.routes');

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'cambia-esto-en-produccion-mar-y-ola';
if (SESSION_SECRET === 'cambia-esto-en-produccion-mar-y-ola' && process.env.NODE_ENV === 'production') {
  console.warn('⚠ Estás en producción con el SESSION_SECRET por defecto. Define la variable SESSION_SECRET con un valor propio.');
}

const app = express();

// Railway termina el HTTPS en su proxy: sin esto, la cookie "secure" de la
// sesión nunca se guarda y el login parece no funcionar.
app.set('trust proxy', 1);

// Las cotizaciones y productos llevan fotos (ya comprimidas en el
// navegador), así que esas rutas aceptan cuerpos más grandes. Van ANTES del
// parser general: express.json() no vuelve a leer un cuerpo ya leído.
app.use(['/api/cotizaciones', '/api/costeo'], express.json({ limit: '40mb' }));
app.use(express.json());
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  proxy: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 12 },
}));

// ---- API ---------------------------------------------------------------------
app.use('/api/auth', authRoutes());
app.use('/api/cotizaciones', cotizacionesRoutes());
app.use('/api/costeo', costeoRoutes());

// Respaldo manual: descarga el archivo .db completo.
app.get('/api/sistema/respaldo', requireSession, (req, res) => {
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* no crítico */ }
  const hoy = new Date();
  const fecha = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  res.download(db.name, `mar-y-ola-respaldo-${fecha}.db`);
});

app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Ruta no encontrada.' }));

// ---- Páginas -------------------------------------------------------------------
// Libres: la pantalla de ingreso y sus recursos. Todo lo demás pide sesión.
const PUBLICAS = ['/login.html', '/favicon.png'];
app.use((req, res, next) => {
  if (PUBLICAS.includes(req.path) || req.path.startsWith('/css/') || req.path.startsWith('/img/')) return next();
  if (req.session && req.session.usuario) return next();
  return res.redirect('/login.html');
});

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  // Siempre pregunta si cambió: evita ver una versión vieja tras un deploy.
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
}));

app.use((req, res) => res.status(404).send('Página no encontrada.'));

app.listen(PORT, () => {
  console.log(`🌊 Mar y Ola · herramienta interna en http://localhost:${PORT}`);
});
