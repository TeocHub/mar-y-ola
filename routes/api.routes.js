// routes/api.routes.js
// -----------------------------------------------------------------------------
// API REST compartida por los tres entornos. Se monta en server.js bajo
// /api tanto para maryola.cl como para store.* y admin.* — así el mismo
// backend sirve a todos los "subdominios" sin duplicar lógica.
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { realizarVenta, StockInsuficienteError } = require('../lib/ventas');
const { resumenCajaAbierta, cerrarCaja } = require('../lib/caja');
const { rankingVentas, tendencia } = require('../lib/reportes');

module.exports = function apiRoutes(io) {
  const router = express.Router();

  // GET /api/productos?departamento=decoarte|candeleria
  router.get('/productos', (req, res) => {
    const { departamento } = req.query;
    const productos = departamento
      ? db.prepare('SELECT * FROM productos WHERE activo = 1 AND departamento = ? ORDER BY categoria, nombre').all(departamento)
      : db.prepare('SELECT * FROM productos WHERE activo = 1 ORDER BY departamento, categoria, nombre').all();
    res.json(productos);
  });

  // GET /api/productos/agrupados  -> { "Velas de Postre": [...], ... }
  // Formato ideal para pintar las celdas categóricas del POS estilo "comida rápida".
  router.get('/productos/agrupados', (req, res) => {
    const { departamento } = req.query;
    const productos = departamento
      ? db.prepare('SELECT * FROM productos WHERE activo = 1 AND departamento = ? ORDER BY categoria, nombre').all(departamento)
      : db.prepare('SELECT * FROM productos WHERE activo = 1 ORDER BY categoria, nombre').all();

    const agrupados = {};
    for (const p of productos) {
      if (!agrupados[p.categoria]) agrupados[p.categoria] = [];
      agrupados[p.categoria].push(p);
    }
    res.json(agrupados);
  });

  // Lookup por código de barras (preparado para lector físico, ver public/admin/js/scanner.js)
  router.get('/productos/codigo/:codigo', (req, res) => {
    const producto = db.prepare('SELECT * FROM productos WHERE codigo_barras = ? AND activo = 1').get(req.params.codigo);
    if (!producto) return res.status(404).json({ error: 'Producto no encontrado para ese código de barras.' });
    res.json(producto);
  });

  // ---------------------------------------------------------------------
  // VENTA ONLINE — store.maryola.cl
  // Simula la pasarela de pago (Mercado Pago / Webpay) con una resolución
  // aprobada tras un breve delay, luego descuenta stock real.
  // ---------------------------------------------------------------------
  router.post('/store/checkout', (req, res) => {
    const { items, metodo_pago } = req.body;
    try {
      // Simulación de pasarela: en producción este bloque se reemplaza por la
      // confirmación real del webhook de Mercado Pago/Webpay.
      const resultado = realizarVenta(db, io, {
        items,
        metodo_pago: metodo_pago === 'mercadopago' ? 'mercadopago' : 'efectivo_transferencia',
        tipo: 'online',
        canal: 'store',
      });
      res.json({ ok: true, ...resultado });
    } catch (err) {
      manejarErrorVenta(err, res);
    }
  });

  // ---------------------------------------------------------------------
  // VENTA FÍSICA — admin.maryola.cl (POS)
  // Se dispara sólo cuando el vendedor confirma "Pago recibido" tras cobrar
  // en la máquina Mercado Pago Point Smart 2 o recibir efectivo/transferencia.
  // ---------------------------------------------------------------------
  router.post('/admin/pos/venta', (req, res) => {
    const { items, metodo_pago, vendedor_id, departamento } = req.body;
    try {
      const resultado = realizarVenta(db, io, {
        items,
        metodo_pago,
        tipo: 'fisica',
        canal: 'admin',
        departamento,
        vendedor_id: vendedor_id || null,
      });
      res.json({ ok: true, ...resultado });
    } catch (err) {
      manejarErrorVenta(err, res);
    }
  });

  // ---------------------------------------------------------------------
  // DASHBOARD DEL DUEÑO — cuadre de caja del día
  // ---------------------------------------------------------------------
  router.get('/admin/dashboard/resumen', (req, res) => {
    const hoy = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN metodo_pago = 'mercadopago' THEN total END), 0) AS total_mercadopago,
        COALESCE(SUM(CASE WHEN metodo_pago = 'efectivo_transferencia' THEN total END), 0) AS total_efectivo_transferencia,
        COALESCE(SUM(total), 0) AS total_dia,
        COUNT(*) AS cantidad_ventas
      FROM ventas
      WHERE date(fecha) = date('now','localtime') AND estado = 'pagada'
    `).get();

    const ventasOnlineVsFisica = db.prepare(`
      SELECT tipo, COALESCE(SUM(total),0) AS total
      FROM ventas
      WHERE date(fecha) = date('now','localtime') AND estado = 'pagada'
      GROUP BY tipo
    `).all();

    const stockBajo = db.prepare(`
      SELECT id, nombre, stock, categoria, departamento
      FROM productos
      WHERE activo = 1 AND stock < 5
      ORDER BY stock ASC
    `).all();

    const ultimasVentas = db.prepare(`
      SELECT v.id, v.fecha, v.total, v.metodo_pago, v.tipo, v.canal
      FROM ventas v
      WHERE date(v.fecha) = date('now','localtime')
      ORDER BY v.id DESC LIMIT 20
    `).all();

    res.json({ ...hoy, ventasOnlineVsFisica, stockBajo, ultimasVentas });
  });

  // ===========================================================================
  // GESTIÓN DE PRODUCTOS (admin) — alta, edición, ajuste de stock y baja.
  // Todo desde la interfaz, sin tocar código ni la base de datos a mano.
  // ===========================================================================

  // Listado completo, incluidos inactivos (para administrarlos)
  router.get('/admin/productos', (req, res) => {
    const productos = db.prepare('SELECT * FROM productos ORDER BY departamento, categoria, nombre').all();
    res.json(productos);
  });

  router.post('/admin/productos', (req, res) => {
    try {
      const p = validarProducto(req.body);
      const info = db.prepare(`
        INSERT INTO productos (codigo_barras, nombre, descripcion, precio, stock, categoria, departamento, aroma, descuento_frasco, imagen_url)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(p.codigo_barras, p.nombre, p.descripcion, p.precio, p.stock, p.categoria, p.departamento, p.aroma, p.descuento_frasco, p.imagen_url);

      const producto = db.prepare('SELECT * FROM productos WHERE id = ?').get(info.lastInsertRowid);
      io.emit('catalogo:actualizado'); // le avisa a store/POS que vuelvan a pedir el catálogo
      res.status(201).json({ ok: true, producto });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.put('/admin/productos/:id', (req, res) => {
    const existente = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });

    try {
      const p = validarProducto({ ...existente, ...req.body });
      db.prepare(`
        UPDATE productos SET
          codigo_barras = ?, nombre = ?, descripcion = ?, precio = ?, stock = ?,
          categoria = ?, departamento = ?, aroma = ?, descuento_frasco = ?, imagen_url = ?,
          activo = ?
        WHERE id = ?
      `).run(
        p.codigo_barras, p.nombre, p.descripcion, p.precio, p.stock,
        p.categoria, p.departamento, p.aroma, p.descuento_frasco, p.imagen_url,
        req.body.activo === undefined ? existente.activo : (req.body.activo ? 1 : 0),
        req.params.id
      );
      const producto = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
      io.emit('catalogo:actualizado');
      io.emit('productos:actualizados', [{ id: producto.id, stock: producto.stock }]);
      res.json({ ok: true, producto });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // Ajuste rápido de stock — pensado para cargar el inventario inicial real o
  // hacer un recuento físico y corregir el número exacto.
  router.patch('/admin/productos/:id/stock', (req, res) => {
    const { stock } = req.body;
    if (!Number.isInteger(stock) || stock < 0) {
      return res.status(400).json({ ok: false, error: 'El stock debe ser un número entero mayor o igual a 0.' });
    }
    const existente = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });

    db.prepare('UPDATE productos SET stock = ? WHERE id = ?').run(stock, req.params.id);
    io.emit('productos:actualizados', [{ id: Number(req.params.id), stock }]);
    res.json({ ok: true, producto: { ...existente, stock } });
  });

  // Baja lógica (no se elimina de verdad: hay boletas históricas que referencian el producto)
  router.delete('/admin/productos/:id', (req, res) => {
    const existente = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    db.prepare('UPDATE productos SET activo = 0 WHERE id = ?').run(req.params.id);
    io.emit('catalogo:actualizado');
    res.json({ ok: true });
  });

  function validarProducto(body) {
    const nombre = String(body.nombre || '').trim();
    const categoria = String(body.categoria || '').trim();
    const departamento = body.departamento;
    const precio = Number(body.precio);
    const stock = Number(body.stock);
    const descuento_frasco = Number(body.descuento_frasco || 0);

    if (!nombre) throw new Error('El nombre del producto es obligatorio.');
    if (!categoria) throw new Error('La categoría es obligatoria.');
    if (!['decoarte', 'candeleria'].includes(departamento)) throw new Error('Departamento inválido.');
    if (!Number.isFinite(precio) || precio < 0) throw new Error('El precio debe ser un número válido.');
    if (!Number.isInteger(stock) || stock < 0) throw new Error('El stock debe ser un entero mayor o igual a 0.');
    if (!Number.isFinite(descuento_frasco) || descuento_frasco < 0) throw new Error('El descuento por frasco debe ser un número válido.');
    if (descuento_frasco > precio) throw new Error('El descuento por frasco no puede ser mayor que el precio.');

    return {
      codigo_barras: body.codigo_barras ? String(body.codigo_barras).trim() : null,
      nombre,
      descripcion: String(body.descripcion || ''),
      precio: Math.round(precio),
      stock: Math.round(stock),
      categoria,
      departamento,
      aroma: String(body.aroma || ''),
      descuento_frasco: Math.round(descuento_frasco),
      imagen_url: String(body.imagen_url || ''),
    };
  }

  // ===========================================================================
  // CUADRE DE CAJA — independiente por departamento (Decoarte / Candelería).
  // Cerrar uno NUNCA cierra ni mezcla las ventas del otro.
  // ===========================================================================

  router.get('/admin/caja/resumen', (req, res) => {
    const { departamento } = req.query;
    if (!['decoarte', 'candeleria'].includes(departamento)) {
      return res.status(400).json({ ok: false, error: 'Debes indicar departamento=decoarte o departamento=candeleria.' });
    }
    res.json(resumenCajaAbierta(db, departamento));
  });

  router.post('/admin/caja/cerrar', (req, res) => {
    const { departamento, cerrado_por, notas } = req.body;
    try {
      const cierre = cerrarCaja(db, io, { departamento, cerrado_por: cerrado_por || null, notas: notas || '' });
      res.json({ ok: true, cierre });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.get('/admin/caja/historial', (req, res) => {
    const { departamento, limite = 30 } = req.query;
    const historial = departamento
      ? db.prepare('SELECT * FROM cierres_caja WHERE departamento = ? ORDER BY id DESC LIMIT ?').all(departamento, Number(limite))
      : db.prepare('SELECT * FROM cierres_caja ORDER BY id DESC LIMIT ?').all(Number(limite));
    res.json(historial);
  });

  // ===========================================================================
  // REPORTES — ranking de productos/aromas y tendencia en el tiempo, para
  // decidir qué reponer o priorizar según semana, mes, temporada o semestre.
  // ===========================================================================

  router.get('/admin/reportes/ranking', (req, res) => {
    const { desde, hasta, departamento, agrupar_por } = req.query;
    if (!desde || !hasta) return res.status(400).json({ ok: false, error: 'Debes indicar desde y hasta (YYYY-MM-DD).' });
    const filas = rankingVentas(db, {
      desde, hasta,
      departamento: departamento || null,
      agruparPor: agrupar_por === 'aroma' ? 'aroma' : 'producto',
    });
    res.json(filas);
  });

  router.get('/admin/reportes/tendencia', (req, res) => {
    const { desde, hasta, departamento, agrupacion } = req.query;
    if (!desde || !hasta) return res.status(400).json({ ok: false, error: 'Debes indicar desde y hasta (YYYY-MM-DD).' });
    const filas = tendencia(db, {
      desde, hasta,
      departamento: departamento || null,
      agrupacion: agrupacion === 'semana' ? 'semana' : 'mes',
    });
    res.json(filas);
  });

  function manejarErrorVenta(err, res) {
    if (err instanceof StockInsuficienteError) {
      return res.status(409).json({ ok: false, error: err.message, producto: err.producto });
    }
    console.error('[venta] error:', err.message);
    res.status(400).json({ ok: false, error: err.message });
  }

  return router;
};
