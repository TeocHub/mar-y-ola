// lib/auth.js
// -----------------------------------------------------------------------------
// Contraseñas con scrypt (nativo de Node) + sesión de las dueñas. Todas las
// cuentas tienen acceso completo: la herramienta es sólo para ellas.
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

function requireSession(req, res, next) {
  if (req.session && req.session.usuario) return next();
  return res.status(401).json({ ok: false, error: 'Debes iniciar sesión.' });
}

module.exports = { hashPassword, verificarPassword, requireSession };
