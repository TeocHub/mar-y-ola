// routes/auth.routes.js — /api/auth
// Login, logout, sesión, primera cuenta (sólo si no existe ninguna) y
// administración de las cuentas del equipo.
const express = require('express');
const { db } = require('../database');
const { hashPassword, verificarPassword, requireSession } = require('../lib/auth');

const limpiarEmail = (v) => String(v || '').trim().toLowerCase();

module.exports = function authRoutes() {
  const router = express.Router();

  // Freno simple contra adivinar contraseñas: 8 intentos fallidos por IP
  // en 15 minutos.
  const fallos = new Map();
  function bloqueado(ip) {
    const f = fallos.get(ip);
    if (!f) return false;
    if (Date.now() - f.desde > 15 * 60 * 1000) { fallos.delete(ip); return false; }
    return f.n >= 8;
  }
  function registrarFallo(ip) {
    const f = fallos.get(ip) || { n: 0, desde: Date.now() };
    f.n += 1; fallos.set(ip, f);
  }

  router.post('/login', (req, res) => {
    if (bloqueado(req.ip)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Espera unos minutos.' });
    const { email, password } = req.body || {};
    const u = db.prepare('SELECT * FROM usuarios WHERE email = ? AND activo = 1').get(limpiarEmail(email));
    if (!u || !verificarPassword(password || '', u.password_hash)) {
      registrarFallo(req.ip);
      return res.status(401).json({ ok: false, error: 'Correo o contraseña incorrectos.' });
    }
    fallos.delete(req.ip);
    req.session.regenerate((err) => {
      if (err) return res.status(500).json({ ok: false, error: 'No se pudo iniciar sesión.' });
      req.session.usuario = { id: u.id, nombre: u.nombre };
      res.json({ ok: true, usuario: req.session.usuario });
    });
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  router.get('/sesion', (req, res) => {
    const hayUsuarios = db.prepare('SELECT COUNT(*) AS n FROM usuarios WHERE activo = 1').get().n > 0;
    res.json({ ok: true, usuario: (req.session && req.session.usuario) || null, requiere_setup: !hayUsuarios });
  });

  // Primera cuenta: sólo funciona cuando la base no tiene ninguna.
  router.post('/setup', (req, res) => {
    const n = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n;
    if (n > 0) return res.status(403).json({ ok: false, error: 'Ya existe una cuenta. Inicia sesión.' });
    const { nombre, email, password } = req.body || {};
    if (!String(nombre || '').trim() || !limpiarEmail(email) || String(password || '').length < 8) {
      return res.status(400).json({ ok: false, error: 'Completa nombre, correo y una contraseña de al menos 8 caracteres.' });
    }
    const info = db.prepare('INSERT INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)')
      .run(String(nombre).trim(), limpiarEmail(email), hashPassword(password));
    req.session.usuario = { id: info.lastInsertRowid, nombre: String(nombre).trim() };
    res.status(201).json({ ok: true, usuario: req.session.usuario });
  });

  // ---- Cuentas del equipo -------------------------------------------------
  router.get('/usuarios', requireSession, (req, res) => {
    res.json({ ok: true, usuarios: db.prepare('SELECT id, nombre, email, activo, creado_en FROM usuarios ORDER BY nombre').all(), yo: req.session.usuario.id });
  });

  router.post('/usuarios', requireSession, (req, res) => {
    const { nombre, email, password } = req.body || {};
    if (!String(nombre || '').trim() || !limpiarEmail(email) || String(password || '').length < 8) {
      return res.status(400).json({ ok: false, error: 'Completa nombre, correo y una contraseña de al menos 8 caracteres.' });
    }
    try {
      db.prepare('INSERT INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)')
        .run(String(nombre).trim(), limpiarEmail(email), hashPassword(password));
      res.status(201).json({ ok: true });
    } catch {
      res.status(409).json({ ok: false, error: 'Ya existe una cuenta con ese correo.' });
    }
  });

  router.put('/usuarios/:id', requireSession, (req, res) => {
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
    if (!u) return res.status(404).json({ ok: false, error: 'Cuenta no encontrada.' });
    const { nombre, password, activo } = req.body || {};
    if (activo === false && u.id === req.session.usuario.id) {
      return res.status(400).json({ ok: false, error: 'No puedes desactivar tu propia cuenta.' });
    }
    if (password !== undefined && String(password).length < 8) {
      return res.status(400).json({ ok: false, error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    db.prepare('UPDATE usuarios SET nombre = ?, password_hash = ?, activo = ? WHERE id = ?').run(
      String(nombre ?? u.nombre).trim() || u.nombre,
      password !== undefined ? hashPassword(password) : u.password_hash,
      activo === undefined ? u.activo : (activo ? 1 : 0),
      u.id,
    );
    if (u.id === req.session.usuario.id && nombre) req.session.usuario.nombre = String(nombre).trim();
    res.json({ ok: true });
  });

  return router;
};
