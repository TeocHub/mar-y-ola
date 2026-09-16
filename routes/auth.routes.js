// routes/auth.routes.js
// -----------------------------------------------------------------------------
// Autenticación. Se monta en /api/auth. Dos sub-áreas independientes:
//   /api/auth/admin/*    -> equipo Mar y Ola (tabla usuarios)
//   /api/auth/cliente/*  -> clientes de la tienda (tabla clientes, para puntos)
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { hashPassword, verificarPassword } = require('../lib/auth');

module.exports = function authRoutes() {
  const router = express.Router();

  // ============================== ADMIN ====================================
  router.post('/admin/login', (req, res) => {
    const { email, password } = req.body;
    const usuario = db.prepare('SELECT * FROM usuarios WHERE email = ? COLLATE NOCASE').get(email || '');
    if (!usuario || !verificarPassword(password || '', usuario.password_hash)) {
      return res.status(401).json({ ok: false, error: 'Correo o contraseña incorrectos.' });
    }
    req.session.admin = { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol };
    res.json({ ok: true, admin: req.session.admin });
  });

  router.post('/admin/logout', (req, res) => {
    if (req.session) delete req.session.admin;
    res.json({ ok: true });
  });

  router.get('/admin/sesion', (req, res) => {
    res.json({ ok: true, admin: (req.session && req.session.admin) || null });
  });

  // ============================= CLIENTE ====================================
  router.post('/cliente/registro', (req, res) => {
    try {
      const { nombre, email, password, rut, telefono, direccion, comuna } = req.body;
      if (!nombre || !email || !password || String(password).length < 6) {
        throw new Error('Nombre, correo y una contraseña de al menos 6 caracteres son obligatorios.');
      }
      const info = db.prepare(`
        INSERT INTO clientes (nombre, email, password_hash, rut, telefono, direccion, comuna)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        String(nombre).trim(),
        String(email).trim().toLowerCase(),
        hashPassword(password),
        rut ? String(rut).trim() : null,
        telefono || '', direccion || '', comuna || ''
      );
      const cliente = db.prepare('SELECT id, nombre, email, puntos FROM clientes WHERE id = ?').get(info.lastInsertRowid);
      req.session.cliente = cliente;
      res.status(201).json({ ok: true, cliente });
    } catch (err) {
      const msg = /UNIQUE constraint failed: clientes.email/.test(err.message)
        ? 'Ya existe una cuenta con ese correo.'
        : /UNIQUE constraint failed: clientes.rut/.test(err.message)
          ? 'Ya existe una cuenta con ese RUT.'
          : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  router.post('/cliente/login', (req, res) => {
    const { email, password } = req.body;
    const cliente = db.prepare('SELECT * FROM clientes WHERE email = ? COLLATE NOCASE AND activo = 1').get(email || '');
    if (!cliente || !verificarPassword(password || '', cliente.password_hash)) {
      return res.status(401).json({ ok: false, error: 'Correo o contraseña incorrectos.' });
    }
    req.session.cliente = { id: cliente.id, nombre: cliente.nombre, email: cliente.email, puntos: cliente.puntos };
    res.json({ ok: true, cliente: req.session.cliente });
  });

  router.post('/cliente/logout', (req, res) => {
    if (req.session) delete req.session.cliente;
    res.json({ ok: true });
  });

  router.get('/cliente/sesion', (req, res) => {
    if (!req.session || !req.session.cliente) return res.json({ ok: true, cliente: null });
    // Refresca los puntos por si cambiaron desde el login.
    const actual = db.prepare('SELECT id, nombre, email, telefono, direccion, comuna, puntos FROM clientes WHERE id = ?').get(req.session.cliente.id);
    res.json({ ok: true, cliente: actual || null });
  });

  return router;
};
