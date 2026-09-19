// lib/auth.js
// -----------------------------------------------------------------------------
// Autenticación con hash de contraseñas vía scrypt (nativo de Node, sin
// dependencias externas) + sesiones (express-session) para dos audiencias
// separadas que viven en el mismo objeto de sesión pero bajo llaves distintas:
//   req.session.admin   -> { id, nombre, rol }         (equipo Mar y Ola)
//   req.session.cliente -> { id, nombre, email }        (clientes de la tienda)
// Como admin.maryola.cl y store.maryola.cl son subdominios distintos, el
// navegador ya aísla las cookies entre ambos — no hace falta lógica extra
// para evitar que un cliente "entre" como admin ni viceversa.
// -----------------------------------------------------------------------------

const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verificarPassword(password, almacenado) {
  if (!almacenado || typeof almacenado !== 'string' || !almacenado.includes(':')) return false;
  const [salt, hash] = almacenado.split(':');
  try {
    const intento = crypto.scryptSync(String(password), salt, 64);
    const guardado = Buffer.from(hash, 'hex');
    if (intento.length !== guardado.length) return false;
    return crypto.timingSafeEqual(intento, guardado);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Middlewares de protección
// ---------------------------------------------------------------------------
function requireAdminSession(req, res, next) {
  if (req.session && req.session.admin) return next();
  return res.status(401).json({ ok: false, error: 'Debes iniciar sesión como administrador.' });
}

// Sólo el dueño (rol admin) puede cerrar caja, borrar productos, ver clientes, etc.
// Un vendedor puede vender, pero no administrar el catálogo ni cerrar caja de forma definitiva.
function requireAdminRol(...rolesPermitidos) {
  return (req, res, next) => {
    if (!req.session || !req.session.admin) {
      return res.status(401).json({ ok: false, error: 'Debes iniciar sesión.' });
    }
    if (!rolesPermitidos.includes(req.session.admin.rol)) {
      return res.status(403).json({ ok: false, error: 'No tienes permiso para esta acción.' });
    }
    next();
  };
}

function requireClienteSession(req, res, next) {
  if (req.session && req.session.cliente) return next();
  return res.status(401).json({ ok: false, error: 'Debes iniciar sesión para continuar.' });
}

// ---------------------------------------------------------------------------
// Verificación humana simple ("captcha") para el registro de clientes — una
// suma corta, sin depender de ningún servicio externo (reCAPTCHA, etc.) que
// necesitaría claves de API. No es infalible contra bots sofisticados, pero
// frena scripts genéricos de creación masiva de cuentas, que es el riesgo
// real para una tienda de este tamaño.
// ---------------------------------------------------------------------------
function generarCaptcha(req) {
  const a = 1 + Math.floor(Math.random() * 9);
  const b = 1 + Math.floor(Math.random() * 9);
  req.session.captcha_esperado = a + b;
  return { pregunta: `¿Cuánto es ${a} + ${b}?` };
}

function verificarCaptcha(req, respuesta) {
  const esperado = req.session.captcha_esperado;
  delete req.session.captcha_esperado; // de un solo uso, se pida o no de nuevo
  if (esperado === undefined) return false;
  return Number(respuesta) === esperado;
}

module.exports = {
  hashPassword, verificarPassword,
  requireAdminSession, requireAdminRol, requireClienteSession,
  generarCaptcha, verificarCaptcha,
};
