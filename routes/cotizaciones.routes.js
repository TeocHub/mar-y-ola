// routes/cotizaciones.routes.js
// -----------------------------------------------------------------------------
// Cotizador del equipo (admin.maryola.cl/cotizador.html). Se monta en
// /api/admin/cotizaciones y exige sesión de equipo, igual que el resto del
// admin. Guarda en la misma base SQLite:
//   - cotizacion_config: datos de la empresa, condiciones, catálogo rápido
//     (con fotos) y el número correlativo inicial, compartidos por todo el
//     equipo.
//   - cotizaciones: cada cotización completa (cliente, productos, fotos) en
//     JSON, con su número correlativo único.
// Las fotos viajan como data: URL ya comprimidas en el navegador (JPEG, máx.
// 1000 px), por eso estas rutas aceptan cuerpos más grandes que el resto de
// la API (ver server.js).
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { requireAdminSession, requireAdminRol } = require('../lib/auth');

db.exec(`
  CREATE TABLE IF NOT EXISTS cotizacion_config (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cotizaciones (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    numero           INTEGER UNIQUE NOT NULL,
    cliente_empresa  TEXT DEFAULT '',
    cliente_contacto TEXT DEFAULT '',
    total            INTEGER NOT NULL DEFAULT 0,
    datos            TEXT NOT NULL,
    creado_por       TEXT DEFAULT '',
    creado_en        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    actualizado_por  TEXT DEFAULT '',
    actualizado_en   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_cotizaciones_numero ON cotizaciones(numero);
`);

const CLAVES_CONFIG = ['emp', 'cond', 'cat', 'inicio'];
const NUMERO_INICIAL = 122; // la última hecha en Excel fue la N° 121

function leerConfig() {
  const filas = db.prepare('SELECT clave, valor FROM cotizacion_config').all();
  const cfg = {};
  for (const f of filas) {
    try { cfg[f.clave] = JSON.parse(f.valor); } catch { /* fila corrupta: se ignora */ }
  }
  return cfg;
}

function siguienteNumero() {
  const cfg = leerConfig();
  const inicio = Number(cfg.inicio) || NUMERO_INICIAL;
  const max = db.prepare('SELECT MAX(numero) AS m FROM cotizaciones').get().m || 0;
  return Math.max(inicio, max + 1);
}

function resumen(datos) {
  const c = (datos && datos.c) || {};
  return {
    cliente_empresa: String(c.emp || '').slice(0, 200),
    cliente_contacto: String(c.cont || '').slice(0, 200),
    total: Math.round(Number(datos && datos.total) || 0),
  };
}

module.exports = function cotizacionesRoutes() {
  const router = express.Router();
  router.use(requireAdminSession);

  // Configuración compartida + próximo número
  router.get('/config', (req, res) => {
    res.json({ ok: true, config: leerConfig(), siguiente: siguienteNumero() });
  });

  router.put('/config', (req, res) => {
    const guardar = db.prepare(`
      INSERT INTO cotizacion_config (clave, valor) VALUES (?, ?)
      ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor
    `);
    const tx = db.transaction((body) => {
      for (const clave of CLAVES_CONFIG) {
        if (body[clave] !== undefined) guardar.run(clave, JSON.stringify(body[clave]));
      }
    });
    tx(req.body || {});
    res.json({ ok: true, siguiente: siguienteNumero() });
  });

  // Historial (sin el JSON completo, que puede traer fotos pesadas)
  router.get('/', (req, res) => {
    const q = String(req.query.q || '').trim();
    const filas = q
      ? db.prepare(`
          SELECT id, numero, cliente_empresa, cliente_contacto, total, creado_por, creado_en, actualizado_en
          FROM cotizaciones
          WHERE cliente_empresa LIKE ? OR cliente_contacto LIKE ? OR CAST(numero AS TEXT) LIKE ?
          ORDER BY numero DESC LIMIT 200
        `).all(`%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare(`
          SELECT id, numero, cliente_empresa, cliente_contacto, total, creado_por, creado_en, actualizado_en
          FROM cotizaciones ORDER BY numero DESC LIMIT 200
        `).all();
    res.json({ ok: true, cotizaciones: filas });
  });

  router.get('/:id', (req, res) => {
    const fila = db.prepare('SELECT * FROM cotizaciones WHERE id = ?').get(req.params.id);
    if (!fila) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    let datos = {};
    try { datos = JSON.parse(fila.datos); } catch { /* se devuelve vacía */ }
    res.json({ ok: true, cotizacion: { ...fila, datos } });
  });

  // Nueva: el número lo asigna el servidor, así dos personas cotizando a la
  // vez nunca reciben el mismo.
  router.post('/', (req, res) => {
    const datos = req.body && req.body.datos;
    if (!datos || typeof datos !== 'object') return res.status(400).json({ ok: false, error: 'Faltan los datos de la cotización.' });
    const autor = req.session.admin.nombre || '';
    const crear = db.transaction(() => {
      const numero = siguienteNumero();
      datos.num = numero;
      const r = resumen(datos);
      const info = db.prepare(`
        INSERT INTO cotizaciones (numero, cliente_empresa, cliente_contacto, total, datos, creado_por, actualizado_por)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(numero, r.cliente_empresa, r.cliente_contacto, r.total, JSON.stringify(datos), autor, autor);
      return { id: info.lastInsertRowid, numero };
    });
    try {
      res.status(201).json({ ok: true, ...crear() });
    } catch (err) {
      console.error('[cotizaciones] error al crear:', err.message);
      res.status(500).json({ ok: false, error: 'No se pudo guardar la cotización.' });
    }
  });

  // Editar una existente (mantiene su número)
  router.put('/:id', (req, res) => {
    const fila = db.prepare('SELECT id, numero FROM cotizaciones WHERE id = ?').get(req.params.id);
    if (!fila) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    const datos = req.body && req.body.datos;
    if (!datos || typeof datos !== 'object') return res.status(400).json({ ok: false, error: 'Faltan los datos de la cotización.' });
    datos.num = fila.numero;
    const r = resumen(datos);
    db.prepare(`
      UPDATE cotizaciones
      SET cliente_empresa = ?, cliente_contacto = ?, total = ?, datos = ?, actualizado_por = ?, actualizado_en = datetime('now','localtime')
      WHERE id = ?
    `).run(r.cliente_empresa, r.cliente_contacto, r.total, JSON.stringify(datos), req.session.admin.nombre || '', fila.id);
    res.json({ ok: true, id: fila.id, numero: fila.numero });
  });

  // Borrar: sólo el rol admin (dueñas)
  router.delete('/:id', requireAdminRol('admin'), (req, res) => {
    const info = db.prepare('DELETE FROM cotizaciones WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    res.json({ ok: true });
  });

  return router;
};
