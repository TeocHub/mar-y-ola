// routes/cotizaciones.routes.js — /api/cotizaciones
// -----------------------------------------------------------------------------
// Cotizaciones de Candelería y Decoarte. Cada una se guarda completa (cliente,
// productos y fotos) en JSON, con un número correlativo único que asigna el
// servidor, compartido por ambos departamentos.
// Ajustes propios (tabla ajustes):
//   cot_emp    -> { candeleria: {...}, decoarte: {...} } datos de cada encabezado
//   cot_cond   -> condiciones por defecto [[concepto, detalle], ...]
//   cot_cat    -> catálogo rápido extra (además de los productos costeados)
//   cot_inicio -> primer número a usar
// Las fotos viajan como data: URL ya comprimidas en el navegador, por eso
// estas rutas aceptan cuerpos grandes (ver server.js).
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { requireSession } = require('../lib/auth');
const ajustes = require('../lib/ajustes');

const NUMERO_INICIAL = 122; // la última hecha en Excel fue la N° 121
const DEPTOS = ['candeleria', 'decoarte'];

function siguienteNumero() {
  const inicio = Number(ajustes.leer(['cot_inicio']).cot_inicio) || NUMERO_INICIAL;
  const max = db.prepare('SELECT MAX(numero) AS m FROM cotizaciones').get().m || 0;
  return Math.max(inicio, max + 1);
}

function resumen(datos) {
  const c = (datos && datos.c) || {};
  return {
    departamento: DEPTOS.includes(datos.depto) ? datos.depto : 'candeleria',
    cliente_empresa: String(c.emp || '').slice(0, 200),
    cliente_contacto: String(c.cont || '').slice(0, 200),
    total: Math.round(Number(datos && datos.total) || 0),
  };
}

module.exports = function cotizacionesRoutes() {
  const router = express.Router();
  router.use(requireSession);

  router.get('/config', (req, res) => {
    const a = ajustes.leer(['cot_emp', 'cot_cond', 'cot_cat', 'cot_inicio']);
    res.json({ ok: true, config: { emp: a.cot_emp, cond: a.cot_cond, cat: a.cot_cat, inicio: a.cot_inicio }, siguiente: siguienteNumero() });
  });

  router.put('/config', (req, res) => {
    const b = req.body || {};
    ajustes.guardar({ cot_emp: b.emp, cot_cond: b.cond, cot_cat: b.cat, cot_inicio: b.inicio });
    res.json({ ok: true, siguiente: siguienteNumero() });
  });

  router.get('/', (req, res) => {
    const q = String(req.query.q || '').trim();
    const cols = 'id, numero, departamento, cliente_empresa, cliente_contacto, total, creado_por, creado_en, actualizado_en';
    const filas = q
      ? db.prepare(`SELECT ${cols} FROM cotizaciones
          WHERE cliente_empresa LIKE ? OR cliente_contacto LIKE ? OR CAST(numero AS TEXT) LIKE ?
          ORDER BY numero DESC LIMIT 200`).all(`%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare(`SELECT ${cols} FROM cotizaciones ORDER BY numero DESC LIMIT 200`).all();
    res.json({ ok: true, cotizaciones: filas });
  });

  router.get('/:id', (req, res) => {
    const fila = db.prepare('SELECT * FROM cotizaciones WHERE id = ?').get(req.params.id);
    if (!fila) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    let datos = {};
    try { datos = JSON.parse(fila.datos); } catch { /* se devuelve vacía */ }
    res.json({ ok: true, cotizacion: { ...fila, datos } });
  });

  router.post('/', (req, res) => {
    const datos = req.body && req.body.datos;
    if (!datos || typeof datos !== 'object') return res.status(400).json({ ok: false, error: 'Faltan los datos de la cotización.' });
    const autor = req.session.usuario.nombre || '';
    const crear = db.transaction(() => {
      const numero = siguienteNumero();
      datos.num = numero;
      const r = resumen(datos);
      const info = db.prepare(`
        INSERT INTO cotizaciones (numero, departamento, cliente_empresa, cliente_contacto, total, datos, creado_por, actualizado_por)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(numero, r.departamento, r.cliente_empresa, r.cliente_contacto, r.total, JSON.stringify(datos), autor, autor);
      return { id: info.lastInsertRowid, numero };
    });
    try {
      res.status(201).json({ ok: true, ...crear() });
    } catch (err) {
      console.error('[cotizaciones] error al crear:', err.message);
      res.status(500).json({ ok: false, error: 'No se pudo guardar la cotización.' });
    }
  });

  router.put('/:id', (req, res) => {
    const fila = db.prepare('SELECT id, numero FROM cotizaciones WHERE id = ?').get(req.params.id);
    if (!fila) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    const datos = req.body && req.body.datos;
    if (!datos || typeof datos !== 'object') return res.status(400).json({ ok: false, error: 'Faltan los datos de la cotización.' });
    datos.num = fila.numero;
    const r = resumen(datos);
    db.prepare(`
      UPDATE cotizaciones SET departamento = ?, cliente_empresa = ?, cliente_contacto = ?, total = ?, datos = ?,
        actualizado_por = ?, actualizado_en = datetime('now','localtime')
      WHERE id = ?
    `).run(r.departamento, r.cliente_empresa, r.cliente_contacto, r.total, JSON.stringify(datos), req.session.usuario.nombre || '', fila.id);
    res.json({ ok: true, id: fila.id, numero: fila.numero });
  });

  router.delete('/:id', (req, res) => {
    const info = db.prepare('DELETE FROM cotizaciones WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ ok: false, error: 'Cotización no encontrada.' });
    res.json({ ok: true });
  });

  return router;
};
