// routes/auth.routes.js
// -----------------------------------------------------------------------------
// Autenticación. Se monta en /api/auth. Dos sub-áreas independientes:
//   /api/auth/admin/*    -> equipo Mar y Ola (tabla usuarios)
//   /api/auth/cliente/*  -> clientes de la tienda (tabla clientes, para puntos)
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { hashPassword, verificarPassword, requireClienteSession, generarCaptcha, verificarCaptcha } = require('../lib/auth');

module.exports = function authRoutes() {
  const router = express.Router();

  // ============================== ADMIN ====================================
  router.post('/admin/login', (req, res) => {
    const { email, password } = req.body;
    const usuario = db.prepare('SELECT * FROM usuarios WHERE email = ? COLLATE NOCASE AND activo = 1').get(email || '');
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

  // ============================= CAPTCHA ====================================
  // Usado por la página de registro de la tienda, para frenar creación
  // masiva de cuentas por bots.
  router.get('/captcha', (req, res) => {
    res.json({ ok: true, ...generarCaptcha(req) });
  });

  // ============================= CLIENTE ====================================
  router.post('/cliente/registro', (req, res) => {
    try {
      const { nombre, email, password, rut, telefono, captcha_respuesta } = req.body;

      if (!verificarCaptcha(req, captcha_respuesta)) {
        throw new Error('La verificación no es correcta. Vuelve a intentarlo.');
      }
      if (!nombre || !email || !password || String(password).length < 6) {
        throw new Error('Nombre, correo y una contraseña de al menos 6 caracteres son obligatorios.');
      }
      const info = db.prepare(`
        INSERT INTO clientes (nombre, email, password_hash, rut, telefono)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        String(nombre).trim(),
        String(email).trim().toLowerCase(),
        hashPassword(password),
        rut ? String(rut).trim() : null,
        telefono || ''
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
    // Refresca los datos por si cambiaron desde el login.
    const actual = db.prepare(`
      SELECT id, nombre, email, rut, telefono, fecha_nacimiento_dia, fecha_nacimiento_mes, puntos
      FROM clientes WHERE id = ?
    `).get(req.session.cliente.id);
    res.json({ ok: true, cliente: actual || null });
  });

  // ---------------------------------------------------------------------
  // Perfil del cliente — ver y editar sus propios datos.
  // ---------------------------------------------------------------------
  router.get('/cliente/perfil', requireClienteSession, (req, res) => {
    const cliente = db.prepare(`
      SELECT id, nombre, email, rut, telefono, fecha_nacimiento_dia, fecha_nacimiento_mes, puntos, creado_en
      FROM clientes WHERE id = ?
    `).get(req.session.cliente.id);
    res.json({ ok: true, cliente });
  });

  router.put('/cliente/perfil', requireClienteSession, (req, res) => {
    try {
      const { nombre, telefono, rut, fecha_nacimiento_dia, fecha_nacimiento_mes } = req.body;
      const dia = fecha_nacimiento_dia ? Number(fecha_nacimiento_dia) : null;
      const mes = fecha_nacimiento_mes ? Number(fecha_nacimiento_mes) : null;
      if (dia !== null && (!Number.isInteger(dia) || dia < 1 || dia > 31)) throw new Error('Día de nacimiento inválido.');
      if (mes !== null && (!Number.isInteger(mes) || mes < 1 || mes > 12)) throw new Error('Mes de nacimiento inválido.');
      if (!nombre || !String(nombre).trim()) throw new Error('El nombre no puede quedar vacío.');

      db.prepare(`
        UPDATE clientes SET nombre = ?, telefono = ?, rut = ?, fecha_nacimiento_dia = ?, fecha_nacimiento_mes = ?
        WHERE id = ?
      `).run(String(nombre).trim(), telefono || '', rut ? String(rut).trim() : null, dia, mes, req.session.cliente.id);

      const actualizado = db.prepare(`
        SELECT id, nombre, email, rut, telefono, fecha_nacimiento_dia, fecha_nacimiento_mes, puntos FROM clientes WHERE id = ?
      `).get(req.session.cliente.id);
      req.session.cliente = actualizado;
      res.json({ ok: true, cliente: actualizado });
    } catch (err) {
      const msg = /UNIQUE constraint failed: clientes.rut/.test(err.message) ? 'Ese RUT ya está en uso por otra cuenta.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // Cambiar contraseña (pide la actual, por seguridad)
  router.put('/cliente/password', requireClienteSession, (req, res) => {
    const { password_actual, password_nueva } = req.body;
    const cliente = db.prepare('SELECT * FROM clientes WHERE id = ?').get(req.session.cliente.id);
    if (!verificarPassword(password_actual || '', cliente.password_hash)) {
      return res.status(401).json({ ok: false, error: 'La contraseña actual no es correcta.' });
    }
    if (!password_nueva || String(password_nueva).length < 6) {
      return res.status(400).json({ ok: false, error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }
    db.prepare('UPDATE clientes SET password_hash = ? WHERE id = ?').run(hashPassword(password_nueva), req.session.cliente.id);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------
  // Direcciones guardadas — para no escribirlas de nuevo en cada compra.
  // ---------------------------------------------------------------------
  router.get('/cliente/direcciones', requireClienteSession, (req, res) => {
    const direcciones = db.prepare('SELECT * FROM direcciones_cliente WHERE cliente_id = ? ORDER BY predeterminada DESC, id DESC').all(req.session.cliente.id);
    res.json(direcciones);
  });

  router.post('/cliente/direcciones', requireClienteSession, (req, res) => {
    const { etiqueta, direccion, comuna, telefono_contacto, predeterminada } = req.body;
    if (!direccion || !direccion.trim()) return res.status(400).json({ ok: false, error: 'La dirección es obligatoria.' });

    const tx = db.transaction(() => {
      if (predeterminada) db.prepare('UPDATE direcciones_cliente SET predeterminada = 0 WHERE cliente_id = ?').run(req.session.cliente.id);
      return db.prepare(`
        INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion, comuna, telefono_contacto, predeterminada)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(req.session.cliente.id, etiqueta || '', direccion.trim(), comuna || '', telefono_contacto || '', predeterminada ? 1 : 0);
    });
    const info = tx();
    res.status(201).json({ ok: true, direccion: db.prepare('SELECT * FROM direcciones_cliente WHERE id = ?').get(info.lastInsertRowid) });
  });

  router.put('/cliente/direcciones/:id', requireClienteSession, (req, res) => {
    const existente = db.prepare('SELECT * FROM direcciones_cliente WHERE id = ? AND cliente_id = ?').get(req.params.id, req.session.cliente.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Dirección no encontrada.' });
    const { etiqueta, direccion, comuna, telefono_contacto, predeterminada } = req.body;

    const tx = db.transaction(() => {
      if (predeterminada) db.prepare('UPDATE direcciones_cliente SET predeterminada = 0 WHERE cliente_id = ?').run(req.session.cliente.id);
      db.prepare(`
        UPDATE direcciones_cliente SET etiqueta = ?, direccion = ?, comuna = ?, telefono_contacto = ?, predeterminada = ?
        WHERE id = ?
      `).run(
        etiqueta ?? existente.etiqueta, direccion ?? existente.direccion, comuna ?? existente.comuna,
        telefono_contacto ?? existente.telefono_contacto, predeterminada ? 1 : (predeterminada === false ? 0 : existente.predeterminada),
        req.params.id
      );
    });
    tx();
    res.json({ ok: true, direccion: db.prepare('SELECT * FROM direcciones_cliente WHERE id = ?').get(req.params.id) });
  });

  router.delete('/cliente/direcciones/:id', requireClienteSession, (req, res) => {
    const existente = db.prepare('SELECT * FROM direcciones_cliente WHERE id = ? AND cliente_id = ?').get(req.params.id, req.session.cliente.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Dirección no encontrada.' });
    db.prepare('DELETE FROM direcciones_cliente WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  return router;
};
