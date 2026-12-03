// routes/costeo.routes.js — /api/costeo
// -----------------------------------------------------------------------------
// Insumos, recetas de productos y ajustes de costeo. Los cálculos (costo por
// unidad, precio sugerido) se hacen en el navegador con public/js/costeo.js,
// para verlos cambiar en vivo mientras se edita; acá sólo se guardan datos.
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { requireSession } = require('../lib/auth');
const ajustes = require('../lib/ajustes');

const UNIDADES = ['g', 'ml', 'unidad', 'cm'];
const AJUSTES_DEF = { valor_hora: 5000, margen: 60, margen_mayorista: 45, redondeo: 100, costear_neto: true };

const txt = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const numero = (v, def = 0) => { const n = Number(v); return Number.isFinite(n) ? n : def; };
const opcional = (v) => (v === null || v === undefined || v === '' ? null : numero(v, null));

function validarInsumo(b) {
  const nombre = txt(b.nombre, 120);
  if (!nombre) throw new Error('El insumo necesita un nombre.');
  const unidad = UNIDADES.includes(b.unidad) ? b.unidad : 'g';
  const cantidad = numero(b.compra_cantidad, 0);
  if (cantidad <= 0) throw new Error('La cantidad comprada debe ser mayor que cero.');
  return {
    nombre, unidad, compra_cantidad: cantidad,
    categoria: txt(b.categoria, 60) || 'Otro',
    compra_precio: Math.max(0, Math.round(numero(b.compra_precio))),
    precio_con_iva: b.precio_con_iva === false || b.precio_con_iva === 0 ? 0 : 1,
    merma: Math.min(90, Math.max(0, numero(b.merma))),
    proveedor: txt(b.proveedor, 120), notas: txt(b.notas, 1000),
  };
}

function validarProducto(b) {
  const nombre = txt(b.nombre, 160);
  if (!nombre) throw new Error('El producto necesita un nombre.');
  const items = Array.isArray(b.items) ? b.items : [];
  return {
    nombre,
    departamento: b.departamento === 'decoarte' ? 'decoarte' : 'candeleria',
    categoria: txt(b.categoria, 80), descripcion: txt(b.descripcion, 2000),
    rendimiento: Math.max(1, numero(b.rendimiento, 1)),
    minutos: Math.max(0, numero(b.minutos)),
    otros_costos: Math.max(0, Math.round(numero(b.otros_costos))),
    margen: opcional(b.margen), margen_mayorista: opcional(b.margen_mayorista),
    precio_fijado: opcional(b.precio_fijado) === null ? null : Math.round(numero(b.precio_fijado)),
    foto: typeof b.foto === 'string' && b.foto.startsWith('data:image/') ? b.foto.slice(0, 600000) : '',
    notas: txt(b.notas, 2000),
    items: items
      .map((it, i) => ({ insumo_id: Number(it.insumo_id), cantidad: Math.max(0, numero(it.cantidad)), orden: i }))
      .filter((it) => Number.isInteger(it.insumo_id) && it.insumo_id > 0),
  };
}

function productoCompleto(id) {
  const p = db.prepare('SELECT * FROM productos WHERE id = ?').get(id);
  if (!p) return null;
  p.items = db.prepare('SELECT insumo_id, cantidad FROM receta_items WHERE producto_id = ? ORDER BY orden, id').all(id);
  return p;
}

module.exports = function costeoRoutes() {
  const router = express.Router();
  router.use(requireSession);

  // Todo junto: el costeo necesita insumos + productos + ajustes para calcular.
  router.get('/todo', (req, res) => {
    const insumos = db.prepare(`
      SELECT i.*, (SELECT COUNT(DISTINCT producto_id) FROM receta_items r JOIN productos p ON p.id = r.producto_id AND p.activo = 1 WHERE r.insumo_id = i.id) AS usos
      FROM insumos i WHERE i.activo = 1 ORDER BY i.categoria, i.nombre
    `).all();
    const productos = db.prepare('SELECT * FROM productos WHERE activo = 1 ORDER BY departamento, categoria, nombre').all();
    const items = db.prepare('SELECT producto_id, insumo_id, cantidad FROM receta_items ORDER BY orden, id').all();
    const porProd = new Map();
    for (const it of items) {
      if (!porProd.has(it.producto_id)) porProd.set(it.producto_id, []);
      porProd.get(it.producto_id).push({ insumo_id: it.insumo_id, cantidad: it.cantidad });
    }
    for (const p of productos) p.items = porProd.get(p.id) || [];
    res.json({ ok: true, ajustes: { ...AJUSTES_DEF, ...(ajustes.leer(['costeo']).costeo || {}) }, insumos, productos });
  });

  router.put('/ajustes', (req, res) => {
    const b = req.body || {};
    const actual = { ...AJUSTES_DEF, ...(ajustes.leer(['costeo']).costeo || {}) };
    const nuevo = {
      valor_hora: Math.max(0, Math.round(numero(b.valor_hora, actual.valor_hora))),
      margen: Math.min(95, Math.max(0, numero(b.margen, actual.margen))),
      margen_mayorista: Math.min(95, Math.max(0, numero(b.margen_mayorista, actual.margen_mayorista))),
      redondeo: [1, 10, 50, 100, 500, 1000].includes(Number(b.redondeo)) ? Number(b.redondeo) : actual.redondeo,
      costear_neto: b.costear_neto === undefined ? actual.costear_neto : Boolean(b.costear_neto),
    };
    ajustes.guardar({ costeo: nuevo });
    res.json({ ok: true, ajustes: nuevo });
  });

  // ---- Insumos -------------------------------------------------------------
  router.post('/insumos', (req, res) => {
    try {
      const i = validarInsumo(req.body || {});
      const info = db.prepare(`
        INSERT INTO insumos (nombre, categoria, unidad, compra_cantidad, compra_precio, precio_con_iva, merma, proveedor, notas)
        VALUES (@nombre, @categoria, @unidad, @compra_cantidad, @compra_precio, @precio_con_iva, @merma, @proveedor, @notas)
      `).run(i);
      res.status(201).json({ ok: true, insumo: db.prepare('SELECT *, 0 AS usos FROM insumos WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });

  router.put('/insumos/:id', (req, res) => {
    try {
      const i = validarInsumo(req.body || {});
      const info = db.prepare(`
        UPDATE insumos SET nombre=@nombre, categoria=@categoria, unidad=@unidad, compra_cantidad=@compra_cantidad,
          compra_precio=@compra_precio, precio_con_iva=@precio_con_iva, merma=@merma, proveedor=@proveedor, notas=@notas,
          actualizado_en = datetime('now','localtime')
        WHERE id = @id AND activo = 1
      `).run({ ...i, id: Number(req.params.id) });
      if (!info.changes) return res.status(404).json({ ok: false, error: 'Insumo no encontrado.' });
      res.json({ ok: true, insumo: db.prepare('SELECT * FROM insumos WHERE id = ?').get(req.params.id) });
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });

  // Si algún producto lo usa, no se puede borrar (cambiaría sus costos sin aviso).
  router.delete('/insumos/:id', (req, res) => {
    const usos = db.prepare(`
      SELECT p.nombre FROM receta_items r JOIN productos p ON p.id = r.producto_id AND p.activo = 1
      WHERE r.insumo_id = ? GROUP BY p.id LIMIT 5
    `).all(req.params.id);
    if (usos.length) {
      return res.status(409).json({ ok: false, error: `Lo usan: ${usos.map((u) => u.nombre).join(', ')}. Quítalo de esas recetas primero.` });
    }
    const enHistoria = db.prepare('SELECT COUNT(*) AS n FROM receta_items WHERE insumo_id = ?').get(req.params.id).n;
    const info = enHistoria
      ? db.prepare('UPDATE insumos SET activo = 0 WHERE id = ?').run(req.params.id)
      : db.prepare('DELETE FROM insumos WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ ok: false, error: 'Insumo no encontrado.' });
    res.json({ ok: true });
  });

  // ---- Productos (recetas) -------------------------------------------------
  const guardarItems = db.prepare('INSERT INTO receta_items (producto_id, insumo_id, cantidad, orden) VALUES (?, ?, ?, ?)');
  const insumoExiste = db.prepare('SELECT 1 FROM insumos WHERE id = ?');
  function escribirItems(id, items) {
    db.prepare('DELETE FROM receta_items WHERE producto_id = ?').run(id);
    for (const it of items) {
      if (!insumoExiste.get(it.insumo_id)) throw new Error('Uno de los insumos de la receta ya no existe.');
      guardarItems.run(id, it.insumo_id, it.cantidad, it.orden);
    }
  }

  router.post('/productos', (req, res) => {
    try {
      const p = validarProducto(req.body || {});
      const id = db.transaction(() => {
        const info = db.prepare(`
          INSERT INTO productos (nombre, departamento, categoria, descripcion, rendimiento, minutos, otros_costos, margen, margen_mayorista, precio_fijado, foto, notas)
          VALUES (@nombre, @departamento, @categoria, @descripcion, @rendimiento, @minutos, @otros_costos, @margen, @margen_mayorista, @precio_fijado, @foto, @notas)
        `).run(p);
        escribirItems(info.lastInsertRowid, p.items);
        return info.lastInsertRowid;
      })();
      res.status(201).json({ ok: true, producto: productoCompleto(id) });
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });

  router.put('/productos/:id', (req, res) => {
    try {
      const p = validarProducto(req.body || {});
      const id = Number(req.params.id);
      const ok = db.transaction(() => {
        const info = db.prepare(`
          UPDATE productos SET nombre=@nombre, departamento=@departamento, categoria=@categoria, descripcion=@descripcion,
            rendimiento=@rendimiento, minutos=@minutos, otros_costos=@otros_costos, margen=@margen, margen_mayorista=@margen_mayorista,
            precio_fijado=@precio_fijado, foto=@foto, notas=@notas, actualizado_en = datetime('now','localtime')
          WHERE id = @id AND activo = 1
        `).run({ ...p, id });
        if (!info.changes) return false;
        escribirItems(id, p.items);
        return true;
      })();
      if (!ok) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
      res.json({ ok: true, producto: productoCompleto(id) });
    } catch (err) { res.status(400).json({ ok: false, error: err.message }); }
  });

  router.delete('/productos/:id', (req, res) => {
    const info = db.prepare('DELETE FROM productos WHERE id = ?').run(req.params.id);
    if (!info.changes) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    res.json({ ok: true });
  });

  return router;
};
