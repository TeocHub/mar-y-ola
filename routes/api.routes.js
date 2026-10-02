// routes/api.routes.js
// -----------------------------------------------------------------------------
// API REST compartida por los tres entornos. Se monta en server.js bajo
// /api tanto para maryola.cl como para store.* y admin.* — así el mismo
// backend sirve a todos los "subdominios" sin duplicar lógica.
// -----------------------------------------------------------------------------
const express = require('express');
const { db } = require('../database');
const { realizarVenta, confirmarPagoPendiente, rechazarPagoPendiente, StockInsuficienteError } = require('../lib/ventas');
const { resumenCajaAbierta, cerrarCaja } = require('../lib/caja');
const { rankingVentas, tendencia } = require('../lib/reportes');
const { validarYCalcularDescuento, CodigoInvalidoError } = require('../lib/descuentos');
const { sugerirProducto } = require('../lib/busqueda');
const { requireAdminSession, requireAdminRol, hashPassword } = require('../lib/auth');

module.exports = function apiRoutes(io) {
  const router = express.Router();

  // Todo lo que cuelga de /admin/* requiere sesión del equipo Mar y Ola.
  // Se registra ANTES de definir las rutas /admin/... de abajo, así Express
  // corre este chequeo primero para cualquiera de ellas.
  router.use('/admin', requireAdminSession);

  // GET /api/productos?departamento=decoarte|candeleria
  // Adjunta a cada producto sus variantes activas (aroma/gramaje/metraje...)
  // y un "precio_desde" (el más barato entre sus variantes, o el precio
  // normal si no tiene) — así el front no necesita pedir cada variante por
  // separado para decidir si mostrar un precio único o un "Desde $X".
  function conVariantes(productos) {
    if (productos.length === 0) return productos;
    const ids = productos.map((p) => p.id);
    const marcadores = ids.map(() => '?').join(',');
    const variantes = db.prepare(`
      SELECT * FROM producto_variantes WHERE producto_id IN (${marcadores}) AND activo = 1 ORDER BY orden, precio
    `).all(...ids);

    const porProducto = new Map();
    for (const v of variantes) {
      if (!porProducto.has(v.producto_id)) porProducto.set(v.producto_id, []);
      porProducto.get(v.producto_id).push(v);
    }

    return productos.map((p) => {
      const vars = porProducto.get(p.id) || [];
      return {
        ...p,
        variantes: vars,
        tiene_variantes: vars.length > 0,
        precio_desde: vars.length > 0 ? Math.min(...vars.map((v) => v.precio)) : p.precio,
      };
    });
  }

  router.get('/productos', (req, res) => {
    const { departamento } = req.query;
    const productos = departamento
      ? db.prepare('SELECT * FROM productos WHERE activo = 1 AND departamento = ? ORDER BY categoria, nombre').all(departamento)
      : db.prepare('SELECT * FROM productos WHERE activo = 1 ORDER BY departamento, categoria, nombre').all();
    res.json(conVariantes(productos));
  });

  // GET /api/productos/agrupados  -> { "Velas de Postre": [...], ... }
  // Formato ideal para pintar las celdas categóricas del POS estilo "comida rápida".
  router.get('/productos/agrupados', (req, res) => {
    const { departamento } = req.query;
    const productos = departamento
      ? db.prepare('SELECT * FROM productos WHERE activo = 1 AND departamento = ? ORDER BY categoria, nombre').all(departamento)
      : db.prepare('SELECT * FROM productos WHERE activo = 1 ORDER BY categoria, nombre').all();

    const conVar = conVariantes(productos);
    const agrupados = {};
    for (const p of conVar) {
      if (!agrupados[p.categoria]) agrupados[p.categoria] = [];
      agrupados[p.categoria].push(p);
    }
    res.json(agrupados);
  });

  // GET /api/productos/destacados — ranking por unidades vendidas de SIEMPRE
  // (no sólo los últimos 30 días: con pocas ventas, una ventana corta hacía
  // que casi siempre cayera al respaldo de "más recientes" en vez de mostrar
  // realmente lo más vendido). Con cero ventas, ordena por más nuevo primero
  // — así el carrusel nunca aparece vacío, y en cuanto hay ventas reales,
  // el más vendido sube solo, sin ramas de respaldo separadas.
  router.get('/productos/destacados', (req, res) => {
    const destacados = db.prepare(`
      SELECT p.*, COALESCE(SUM(CASE WHEN v.estado = 'pagada' THEN vi.cantidad END), 0) AS unidades_vendidas
      FROM productos p
      LEFT JOIN venta_items vi ON vi.producto_id = p.id
      LEFT JOIN ventas v ON v.id = vi.venta_id
      WHERE p.activo = 1
      GROUP BY p.id
      ORDER BY unidades_vendidas DESC, p.creado_en DESC
      LIMIT 10
    `).all();
    res.json(conVariantes(destacados));
  });

  // GET /api/productos/buscar?q=  — para el buscador de la tienda. Si no hay
  // resultados exactos, sugiere el producto más parecido ("¿quisiste decir...?")
  // en vez de dejar al cliente en un callejón sin salida.
  router.get('/productos/buscar', (req, res) => {
    const termino = req.query.q || '';
    const q = `%${termino}%`;
    const productos = db.prepare(`
      SELECT * FROM productos
      WHERE activo = 1 AND (nombre LIKE ? OR aroma LIKE ? OR categoria LIKE ?)
      ORDER BY nombre LIMIT 40
    `).all(q, q, q);

    if (productos.length > 0) return res.json({ resultados: conVariantes(productos), sugerencia: null });

    const sugerencia = termino.trim() ? sugerirProducto(db, termino) : null;
    res.json({ resultados: [], sugerencia });
  });

  // GET /api/productos/filtrar — buscador avanzado: rango de precio, tipo de
  // cera/material Y/O categoría (etiquetas — se pueden combinar varias a la
  // vez, separadas por coma), aroma y/o texto libre.
  router.get('/productos/filtrar', (req, res) => {
    const { precio_min, precio_max, departamento, etiquetas, aroma, q } = req.query;
    const listaEtiquetas = etiquetas ? etiquetas.split(',').map((s) => s.trim()).filter(Boolean) : [];

    const condiciones = ['p.activo = 1'];
    const paramsCondiciones = [];

    if (precio_min) { condiciones.push('p.precio >= ?'); paramsCondiciones.push(Number(precio_min)); }
    if (precio_max) { condiciones.push('p.precio <= ?'); paramsCondiciones.push(Number(precio_max)); }
    if (departamento) { condiciones.push('p.departamento = ?'); paramsCondiciones.push(departamento); }
    if (aroma) { condiciones.push('p.aroma LIKE ?'); paramsCondiciones.push(`%${aroma}%`); }
    if (q) { condiciones.push('(p.nombre LIKE ? OR p.categoria LIKE ?)'); paramsCondiciones.push(`%${q}%`, `%${q}%`); }

    let sql = 'SELECT DISTINCT p.* FROM productos p';
    const paramsJoins = [];
    listaEtiquetas.forEach((nombreEtiqueta, i) => {
      sql += ` JOIN producto_etiquetas pe${i} ON pe${i}.producto_id = p.id JOIN etiquetas e${i} ON e${i}.id = pe${i}.etiqueta_id AND e${i}.nombre = ? COLLATE NOCASE`;
      paramsJoins.push(nombreEtiqueta);
    });
    sql += ` WHERE ${condiciones.join(' AND ')} ORDER BY p.nombre`;

    res.json(conVariantes(db.prepare(sql).all(...paramsJoins, ...paramsCondiciones)));
  });

  // GET /api/productos/lote?ids=1,2,3 — trae varios productos de una vez (lo
  // usa el carrito, que vive en localStorage y necesita reconstruir precios
  // y stock actuales en cualquier página de la tienda).
  router.get('/productos/lote', (req, res) => {
    const ids = String(req.query.ids || '').split(',').map((s) => Number(s.trim())).filter(Number.isInteger);
    if (ids.length === 0) return res.json([]);
    const marcadores = ids.map(() => '?').join(',');
    res.json(conVariantes(db.prepare(`SELECT * FROM productos WHERE id IN (${marcadores})`).all(...ids)));
  });


  router.get('/productos/codigo/:codigo', (req, res) => {
    const producto = db.prepare('SELECT * FROM productos WHERE codigo_barras = ? AND activo = 1').get(req.params.codigo);
    if (producto) return res.json({ ...producto, variante: null });

    // El código también puede pertenecer a una variante específica (ej. un
    // gramaje de pabilo con su propia etiqueta de código de barras).
    const variante = db.prepare('SELECT * FROM producto_variantes WHERE codigo_barras = ? AND activo = 1').get(req.params.codigo);
    if (variante) {
      const productoPadre = db.prepare('SELECT * FROM productos WHERE id = ? AND activo = 1').get(variante.producto_id);
      if (productoPadre) return res.json({ ...productoPadre, variante });
    }

    res.status(404).json({ error: 'Producto no encontrado para ese código de barras.' });
  });

  // Etiquetas públicas (para pintar los recuadros de categoría de la tienda)
  router.get('/etiquetas', (req, res) => {
    res.json(db.prepare('SELECT * FROM etiquetas ORDER BY tipo, nombre').all());
  });

  // Productos por etiqueta (ej: "Pet Lover", "Palma") — para los botones de categoría de la tienda
  router.get('/productos/etiqueta/:etiqueta', (req, res) => {
    const productos = db.prepare(`
      SELECT p.* FROM productos p
      JOIN producto_etiquetas pe ON pe.producto_id = p.id
      JOIN etiquetas e ON e.id = pe.etiqueta_id
      WHERE p.activo = 1 AND e.nombre = ? COLLATE NOCASE
      ORDER BY p.nombre
    `).all(req.params.etiqueta);
    res.json(conVariantes(productos));
  });

  // Vista previa de un código de descuento antes de pagar (tienda y POS)
  router.get('/codigos/validar', (req, res) => {
    const { codigo, subtotal } = req.query;
    if (!codigo) return res.status(400).json({ ok: false, error: 'Falta el código.' });
    try {
      const resultado = validarYCalcularDescuento(db, codigo, Number(subtotal) || 0);
      res.json({ ok: true, ...resultado });
    } catch (err) {
      const status = err instanceof CodigoInvalidoError ? 400 : 500;
      res.status(status).json({ ok: false, error: err.message });
    }
  });

  // GET /api/productos/:id — página de producto individual. Va DESPUÉS de
  // todas las rutas /productos/<palabra literal> de arriba (agrupados,
  // destacados, buscar, filtrar, lote, codigo/:x, etiqueta/:x) — si fuera
  // la primera, Express confundiría esas palabras con un :id.
  router.get('/productos/:id', (req, res) => {
    const producto = db.prepare('SELECT * FROM productos WHERE id = ? AND activo = 1').get(req.params.id);
    if (!producto) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    const etiquetas = db.prepare(`
      SELECT e.nombre FROM etiquetas e
      JOIN producto_etiquetas pe ON pe.etiqueta_id = e.id
      WHERE pe.producto_id = ?
    `).all(req.params.id).map((r) => r.nombre);
    const variantes = db.prepare(`
      SELECT * FROM producto_variantes WHERE producto_id = ? AND activo = 1 ORDER BY orden, precio
    `).all(req.params.id);
    res.json({ ...producto, etiquetas, variantes });
  });

  // GET /api/productos/:id/relacionados — "Productos relacionados" en la
  // ficha de producto: prioriza productos con la misma categoría interna,
  // y completa con productos que compartan al menos una etiqueta.
  router.get('/productos/:id/relacionados', (req, res) => {
    const producto = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!producto) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });

    const porCategoria = db.prepare(`
      SELECT * FROM productos WHERE activo = 1 AND id != ? AND categoria = ? ORDER BY nombre LIMIT 6
    `).all(req.params.id, producto.categoria);

    const relacionados = [...porCategoria];
    if (relacionados.length < 6) {
      const idsExcluidos = [Number(req.params.id), ...relacionados.map((p) => p.id)];
      const marcadores = idsExcluidos.map(() => '?').join(',');
      const porEtiqueta = db.prepare(`
        SELECT DISTINCT p.* FROM productos p
        JOIN producto_etiquetas pe ON pe.producto_id = p.id
        WHERE p.activo = 1 AND p.id NOT IN (${marcadores})
          AND pe.etiqueta_id IN (SELECT etiqueta_id FROM producto_etiquetas WHERE producto_id = ?)
        ORDER BY p.nombre LIMIT ?
      `).all(...idsExcluidos, req.params.id, 6 - relacionados.length);
      relacionados.push(...porEtiqueta);
    }

    res.json(relacionados);
  });

  // aprobada tras un breve delay, luego descuenta stock real.
  // ---------------------------------------------------------------------
  router.post('/store/checkout', (req, res) => {
    const { items, metodo_pago, codigo_descuento, metodo_entrega, nombre_contacto, direccion_entrega, comuna_entrega, telefono_contacto } = req.body;
    // El cliente SIEMPRE se toma de la sesión, nunca de lo que mande el body
    // — así nadie puede sumarle puntos a otra cuenta falseando un cliente_id.
    const cliente_id = (req.session && req.session.cliente) ? req.session.cliente.id : null;
    try {
      const resultado = realizarVenta(db, io, {
        items,
        metodo_pago: metodo_pago === 'mercadopago' ? 'mercadopago' : 'efectivo_transferencia',
        tipo: 'online',
        canal: 'store',
        cliente_id,
        codigo_descuento,
        metodo_entrega,
        nombre_contacto,
        direccion_entrega,
        comuna_entrega,
        telefono_contacto,
      });
      if (cliente_id) req.session.cliente.puntos = (req.session.cliente.puntos || 0) + resultado.venta.puntos_ganados;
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
    const { items, metodo_pago, vendedor_id, departamento, cliente_rut, codigo_descuento } = req.body;
    try {
      let cliente_id = null;
      if (cliente_rut && cliente_rut.trim()) {
        const cliente = db.prepare('SELECT id FROM clientes WHERE rut = ? AND activo = 1').get(cliente_rut.trim());
        if (!cliente) throw new Error(`No hay ningún socio registrado con el RUT ${cliente_rut}.`);
        cliente_id = cliente.id;
      }
      const resultado = realizarVenta(db, io, {
        items,
        metodo_pago,
        tipo: 'fisica',
        canal: 'admin',
        departamento,
        vendedor_id: vendedor_id || null,
        cliente_id,
        codigo_descuento,
      });
      res.json({ ok: true, ...resultado });
    } catch (err) {
      manejarErrorVenta(err, res);
    }
  });

  // ---------------------------------------------------------------------
  // DASHBOARD DEL DUEÑO — cuadre de caja del día
  // ---------------------------------------------------------------------
  router.get('/admin/dashboard/resumen', requireAdminRol('admin'), (req, res) => {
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
    const productos = db.prepare(`
      SELECT p.*,
        (SELECT group_concat(etiqueta_id) FROM producto_etiquetas WHERE producto_id = p.id) AS etiqueta_ids,
        (SELECT COUNT(*) FROM producto_variantes WHERE producto_id = p.id AND activo = 1) AS cantidad_variantes
      FROM productos p
      ORDER BY p.departamento, p.categoria, p.nombre
    `).all();
    res.json(productos);
  });

  router.post('/admin/productos', (req, res) => {
    try {
      const p = validarProducto(req.body);
      const info = db.prepare(`
        INSERT INTO productos (codigo_barras, nombre, descripcion, precio, precio_mayorista, cantidad_mayorista, stock, categoria, departamento, aroma, descuento_frasco, imagen_url)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(p.codigo_barras, p.nombre, p.descripcion, p.precio, p.precio_mayorista, p.cantidad_mayorista, p.stock, p.categoria, p.departamento, p.aroma, p.descuento_frasco, p.imagen_url);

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
          codigo_barras = ?, nombre = ?, descripcion = ?, precio = ?, precio_mayorista = ?, cantidad_mayorista = ?, stock = ?,
          categoria = ?, departamento = ?, aroma = ?, descuento_frasco = ?, imagen_url = ?,
          activo = ?
        WHERE id = ?
      `).run(
        p.codigo_barras, p.nombre, p.descripcion, p.precio, p.precio_mayorista, p.cantidad_mayorista, p.stock,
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
  // Cambio rápido de departamento desde la lista de productos (sin abrir el
  // formulario completo de edición).
  router.patch('/admin/productos/:id/departamento', (req, res) => {
    const { departamento } = req.body;
    if (!['decoarte', 'candeleria'].includes(departamento)) {
      return res.status(400).json({ ok: false, error: 'Departamento inválido.' });
    }
    const existente = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    db.prepare('UPDATE productos SET departamento = ? WHERE id = ?').run(departamento, req.params.id);
    io.emit('catalogo:actualizado');
    res.json({ ok: true });
  });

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
    const precio_mayorista = body.precio_mayorista === '' || body.precio_mayorista === null || body.precio_mayorista === undefined
      ? null : Number(body.precio_mayorista);
    const cantidad_mayorista = body.cantidad_mayorista === '' || body.cantidad_mayorista === null || body.cantidad_mayorista === undefined
      ? null : Number(body.cantidad_mayorista);

    if (!nombre) throw new Error('El nombre del producto es obligatorio.');
    if (!categoria) throw new Error('La categoría es obligatoria.');
    if (!['decoarte', 'candeleria'].includes(departamento)) throw new Error('Departamento inválido.');
    if (!Number.isFinite(precio) || precio < 0) throw new Error('El precio debe ser un número válido.');
    if (!Number.isInteger(stock) || stock < 0) throw new Error('El stock debe ser un entero mayor o igual a 0.');
    if (!Number.isFinite(descuento_frasco) || descuento_frasco < 0) throw new Error('El descuento por frasco debe ser un número válido.');
    if (descuento_frasco > precio) throw new Error('El descuento por frasco no puede ser mayor que el precio.');
    if (precio_mayorista !== null) {
      if (!Number.isFinite(precio_mayorista) || precio_mayorista < 0) throw new Error('El precio al por mayor debe ser un número válido.');
      if (precio_mayorista >= precio) throw new Error('El precio al por mayor debe ser menor que el precio normal.');
      if (!Number.isInteger(cantidad_mayorista) || cantidad_mayorista < 2) throw new Error('Indica desde cuántas unidades aplica el precio al por mayor (mínimo 2).');
    }

    return {
      codigo_barras: body.codigo_barras ? String(body.codigo_barras).trim() : null,
      nombre,
      descripcion: String(body.descripcion || ''),
      precio: Math.round(precio),
      precio_mayorista: precio_mayorista !== null ? Math.round(precio_mayorista) : null,
      cantidad_mayorista: precio_mayorista !== null ? Math.round(cantidad_mayorista) : null,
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

  router.get('/admin/caja/resumen', requireAdminRol('admin'), (req, res) => {
    const { departamento } = req.query;
    if (!['decoarte', 'candeleria'].includes(departamento)) {
      return res.status(400).json({ ok: false, error: 'Debes indicar departamento=decoarte o departamento=candeleria.' });
    }
    res.json(resumenCajaAbierta(db, departamento));
  });

  router.post('/admin/caja/cerrar', requireAdminRol('admin'), (req, res) => {
    const { departamento, cerrado_por, notas } = req.body;
    try {
      const cierre = cerrarCaja(db, io, { departamento, cerrado_por: cerrado_por || null, notas: notas || '' });
      res.json({ ok: true, cierre });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.get('/admin/caja/historial', requireAdminRol('admin'), (req, res) => {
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

  router.get('/admin/reportes/ranking', requireAdminRol('admin'), (req, res) => {
    const { desde, hasta, departamento, agrupar_por } = req.query;
    if (!desde || !hasta) return res.status(400).json({ ok: false, error: 'Debes indicar desde y hasta (YYYY-MM-DD).' });
    const filas = rankingVentas(db, {
      desde, hasta,
      departamento: departamento || null,
      agruparPor: agrupar_por === 'aroma' ? 'aroma' : 'producto',
    });
    res.json(filas);
  });

  router.get('/admin/reportes/tendencia', requireAdminRol('admin'), (req, res) => {
    const { desde, hasta, departamento, agrupacion } = req.query;
    if (!desde || !hasta) return res.status(400).json({ ok: false, error: 'Debes indicar desde y hasta (YYYY-MM-DD).' });
    const filas = tendencia(db, {
      desde, hasta,
      departamento: departamento || null,
      agrupacion: agrupacion === 'semana' ? 'semana' : 'mes',
    });
    res.json(filas);
  });

  // ===========================================================================
  // SOCIOS / CLIENTES — para el POS (buscar por RUT) y para que el dueño vea
  // los datos de contacto y despacho y pueda escribirles.
  // ===========================================================================

  router.get('/admin/clientes', requireAdminRol('admin'), (req, res) => {
    const { q } = req.query;
    const clientes = q
      ? db.prepare(`
          SELECT id, nombre, email, rut, telefono, direccion, comuna, puntos, creado_en FROM clientes
          WHERE activo = 1 AND (nombre LIKE ? OR email LIKE ? OR rut LIKE ?)
          ORDER BY nombre
        `).all(`%${q}%`, `%${q}%`, `%${q}%`)
      : db.prepare('SELECT id, nombre, email, rut, telefono, direccion, comuna, puntos, creado_en FROM clientes WHERE activo = 1 ORDER BY nombre').all();
    res.json(clientes);
  });

  router.get('/admin/clientes/rut/:rut', (req, res) => {
    const cliente = db.prepare('SELECT id, nombre, email, rut, puntos FROM clientes WHERE rut = ? AND activo = 1').get(req.params.rut);
    if (!cliente) return res.status(404).json({ ok: false, error: 'No hay ningún socio con ese RUT.' });
    res.json({ ok: true, cliente });
  });

  // CSV simple para exportar el listado de clientes (contacto + puntos)
  router.get('/admin/clientes/exportar.csv', requireAdminRol('admin'), (req, res) => {
    const clientes = db.prepare('SELECT nombre, email, rut, telefono, direccion, comuna, puntos, creado_en FROM clientes WHERE activo = 1 ORDER BY nombre').all();
    const encabezado = 'nombre,email,rut,telefono,direccion,comuna,puntos,creado_en';
    const filas = clientes.map((c) => [c.nombre, c.email, c.rut, c.telefono, c.direccion, c.comuna, c.puntos, c.creado_en]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="clientes-mar-y-ola.csv"');
    res.send([encabezado, ...filas].join('\n'));
  });

  // ===========================================================================
  // PEDIDOS — ventas online con sus datos de entrega, para hacer el despacho
  // y contactar al cliente.
  // ===========================================================================
  router.get('/admin/pedidos', requireAdminRol('admin'), (req, res) => {
    const pedidos = db.prepare(`
      SELECT v.id, v.fecha, v.total, v.metodo_pago, v.metodo_entrega, v.nombre_contacto, v.direccion_entrega,
             v.comuna_entrega, v.telefono_contacto, v.estado, v.estado_pago,
             c.nombre AS cliente_nombre, c.email AS cliente_email
      FROM ventas v
      LEFT JOIN clientes c ON c.id = v.cliente_id
      WHERE v.canal = 'store'
      ORDER BY v.id DESC
      LIMIT 100
    `).all();
    res.json(pedidos);
  });

  // Transferencias bancarias online a la espera de que el equipo verifique
  // el comprobante recibido por WhatsApp. Va ANTES de /admin/pedidos/:id,
  // si no Express tomaría "pendientes" como si fuera un :id.
  router.get('/admin/pedidos/pendientes', requireAdminRol('admin'), (req, res) => {
    const pendientes = db.prepare(`
      SELECT v.id, v.fecha, v.total, v.nombre_contacto, v.telefono_contacto,
             c.nombre AS cliente_nombre, c.email AS cliente_email, c.telefono AS cliente_telefono
      FROM ventas v LEFT JOIN clientes c ON c.id = v.cliente_id
      WHERE v.canal = 'store' AND v.estado_pago = 'pendiente_transferencia'
      ORDER BY v.id ASC
    `).all();
    res.json(pendientes);
  });

  router.get('/admin/pedidos/:id', requireAdminRol('admin'), (req, res) => {
    const pedido = db.prepare(`
      SELECT v.*, c.nombre AS cliente_nombre, c.email AS cliente_email, c.telefono AS cliente_telefono
      FROM ventas v LEFT JOIN clientes c ON c.id = v.cliente_id
      WHERE v.id = ?
    `).get(req.params.id);
    if (!pedido) return res.status(404).json({ ok: false, error: 'Pedido no encontrado.' });
    const items = db.prepare('SELECT * FROM venta_items WHERE venta_id = ?').all(req.params.id);
    res.json({ ...pedido, items });
  });

  router.post('/admin/pedidos/:id/confirmar-pago', requireAdminRol('admin'), (req, res) => {
    try {
      const resultado = confirmarPagoPendiente(db, io, req.params.id);
      res.json({ ok: true, ...resultado });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  router.post('/admin/pedidos/:id/rechazar-pago', requireAdminRol('admin'), (req, res) => {
    try {
      const resultado = rechazarPagoPendiente(db, io, req.params.id);
      res.json({ ok: true, ...resultado });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // ===========================================================================
  // CÓDIGOS DE DESCUENTO
  // ===========================================================================
  router.get('/admin/codigos', requireAdminRol('admin'), (req, res) => {
    res.json(db.prepare('SELECT * FROM codigos_descuento ORDER BY id DESC').all());
  });

  router.post('/admin/codigos', requireAdminRol('admin'), (req, res) => {
    try {
      const { codigo, tipo, valor, usos_maximos, vigente_desde, vigente_hasta } = req.body;
      if (!codigo || !codigo.trim()) throw new Error('El código es obligatorio.');
      if (!['porcentaje', 'monto_fijo'].includes(tipo)) throw new Error('Tipo de descuento inválido.');
      if (!Number.isFinite(Number(valor)) || Number(valor) <= 0) throw new Error('El valor debe ser un número mayor a 0.');

      const info = db.prepare(`
        INSERT INTO codigos_descuento (codigo, tipo, valor, usos_maximos, vigente_desde, vigente_hasta)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        codigo.trim().toUpperCase(), tipo, Math.round(Number(valor)),
        usos_maximos ? Math.round(Number(usos_maximos)) : null,
        vigente_desde || null, vigente_hasta || null
      );
      res.status(201).json({ ok: true, codigo: db.prepare('SELECT * FROM codigos_descuento WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) {
      const msg = /UNIQUE constraint failed/.test(err.message) ? 'Ya existe un código igual a ese.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  router.put('/admin/codigos/:id', requireAdminRol('admin'), (req, res) => {
    const existente = db.prepare('SELECT * FROM codigos_descuento WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Código no encontrado.' });
    const activo = req.body.activo === undefined ? existente.activo : (req.body.activo ? 1 : 0);
    db.prepare('UPDATE codigos_descuento SET activo = ? WHERE id = ?').run(activo, req.params.id);
    res.json({ ok: true, codigo: db.prepare('SELECT * FROM codigos_descuento WHERE id = ?').get(req.params.id) });
  });

  // ===========================================================================
  // ETIQUETAS (categorías reales de la tienda) — crear nuevas y asignarlas a productos
  // ===========================================================================
  router.get('/admin/etiquetas', (req, res) => {
    res.json(db.prepare('SELECT * FROM etiquetas ORDER BY tipo, nombre').all());
  });

  router.post('/admin/etiquetas', (req, res) => {
    try {
      const nombre = String(req.body.nombre || '').trim();
      const tipo = req.body.tipo === 'material' ? 'material' : 'coleccion';
      if (!nombre) throw new Error('El nombre de la etiqueta es obligatorio.');
      const info = db.prepare('INSERT INTO etiquetas (nombre, tipo) VALUES (?, ?)').run(nombre, tipo);
      io.emit('catalogo:actualizado');
      res.status(201).json({ ok: true, etiqueta: { id: info.lastInsertRowid, nombre, tipo } });
    } catch (err) {
      const msg = /UNIQUE constraint failed/.test(err.message) ? 'Ya existe una etiqueta con ese nombre.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // Renombrar una etiqueta (o cambiarle el tipo material/colección) — se
  // refleja de inmediato en todos los productos que ya la tenían asignada,
  // porque productos_etiquetas guarda el id, no el texto.
  router.put('/admin/etiquetas/:id', (req, res) => {
    const existente = db.prepare('SELECT * FROM etiquetas WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Etiqueta no encontrada.' });
    try {
      const nombre = req.body.nombre !== undefined ? String(req.body.nombre).trim() : existente.nombre;
      const tipo = req.body.tipo === 'material' || req.body.tipo === 'coleccion' ? req.body.tipo : existente.tipo;
      if (!nombre) throw new Error('El nombre de la etiqueta es obligatorio.');
      db.prepare('UPDATE etiquetas SET nombre = ?, tipo = ? WHERE id = ?').run(nombre, tipo, req.params.id);
      io.emit('catalogo:actualizado');
      res.json({ ok: true, etiqueta: { id: Number(req.params.id), nombre, tipo } });
    } catch (err) {
      const msg = /UNIQUE constraint failed/.test(err.message) ? 'Ya existe otra etiqueta con ese nombre.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // Eliminar una etiqueta por completo (se quita de cualquier producto que la
  // tuviera asignada — no borra los productos, sólo el vínculo).
  router.delete('/admin/etiquetas/:id', (req, res) => {
    const existente = db.prepare('SELECT * FROM etiquetas WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Etiqueta no encontrada.' });
    db.prepare('DELETE FROM etiquetas WHERE id = ?').run(req.params.id); // producto_etiquetas cae por ON DELETE CASCADE
    io.emit('catalogo:actualizado');
    res.json({ ok: true });
  });

  router.get('/admin/productos/:id/etiquetas', (req, res) => {
    const ids = db.prepare('SELECT etiqueta_id FROM producto_etiquetas WHERE producto_id = ?').all(req.params.id).map((r) => r.etiqueta_id);
    res.json(ids);
  });

  // Reemplaza el set completo de etiquetas de un producto de una vez (más simple que ir de a una)
  router.put('/admin/productos/:id/etiquetas', (req, res) => {
    const { etiqueta_ids } = req.body;
    if (!Array.isArray(etiqueta_ids)) return res.status(400).json({ ok: false, error: 'etiqueta_ids debe ser un arreglo.' });

    const tx = db.transaction(() => {
      db.prepare('DELETE FROM producto_etiquetas WHERE producto_id = ?').run(req.params.id);
      const insertar = db.prepare('INSERT OR IGNORE INTO producto_etiquetas (producto_id, etiqueta_id) VALUES (?, ?)');
      for (const eid of etiqueta_ids) insertar.run(req.params.id, eid);
    });
    tx();
    io.emit('catalogo:actualizado');
    res.json({ ok: true });
  });

  // ===========================================================================
  // VARIANTES DE PRODUCTO — mismo producto, distintas presentaciones (aroma,
  // gramaje, metraje...), cada una con su propio precio/stock/mayorista.
  // ===========================================================================
  router.get('/admin/productos/:id/variantes', (req, res) => {
    const variantes = db.prepare('SELECT * FROM producto_variantes WHERE producto_id = ? ORDER BY orden, id').all(req.params.id);
    res.json(variantes);
  });

  function validarVariante(body) {
    const nombre = String(body.nombre || '').trim();
    const precio = Number(body.precio);
    const stock = Number(body.stock);
    const precio_mayorista = body.precio_mayorista === '' || body.precio_mayorista === null || body.precio_mayorista === undefined
      ? null : Number(body.precio_mayorista);
    const cantidad_mayorista = body.cantidad_mayorista === '' || body.cantidad_mayorista === null || body.cantidad_mayorista === undefined
      ? null : Number(body.cantidad_mayorista);

    if (!nombre) throw new Error('El nombre de la variante es obligatorio (ej: "100gr", "5 metros").');
    if (!Number.isFinite(precio) || precio < 0) throw new Error('El precio de la variante debe ser un número válido.');
    if (!Number.isInteger(stock) || stock < 0) throw new Error('El stock de la variante debe ser un entero mayor o igual a 0.');
    if (precio_mayorista !== null) {
      if (!Number.isFinite(precio_mayorista) || precio_mayorista < 0) throw new Error('El precio al por mayor debe ser un número válido.');
      if (precio_mayorista >= precio) throw new Error('El precio al por mayor debe ser menor que el precio normal de la variante.');
      if (!Number.isInteger(cantidad_mayorista) || cantidad_mayorista < 2) throw new Error('Indica desde cuántas unidades aplica el precio al por mayor (mínimo 2).');
    }

    return {
      nombre,
      precio: Math.round(precio),
      precio_mayorista: precio_mayorista !== null ? Math.round(precio_mayorista) : null,
      cantidad_mayorista: precio_mayorista !== null ? Math.round(cantidad_mayorista) : null,
      stock: Math.round(stock),
      codigo_barras: body.codigo_barras ? String(body.codigo_barras).trim() : null,
      orden: Number.isInteger(Number(body.orden)) ? Number(body.orden) : 0,
    };
  }

  router.post('/admin/productos/:id/variantes', (req, res) => {
    const producto = db.prepare('SELECT * FROM productos WHERE id = ?').get(req.params.id);
    if (!producto) return res.status(404).json({ ok: false, error: 'Producto no encontrado.' });
    try {
      const v = validarVariante(req.body);
      const info = db.prepare(`
        INSERT INTO producto_variantes (producto_id, nombre, precio, precio_mayorista, cantidad_mayorista, stock, codigo_barras, orden)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(req.params.id, v.nombre, v.precio, v.precio_mayorista, v.cantidad_mayorista, v.stock, v.codigo_barras, v.orden);

      const variante = db.prepare('SELECT * FROM producto_variantes WHERE id = ?').get(info.lastInsertRowid);
      io.emit('catalogo:actualizado');
      res.status(201).json({ ok: true, variante });
    } catch (err) {
      const msg = /UNIQUE constraint failed/.test(err.message) ? 'Ese código de barras ya está en uso por otra variante.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  router.put('/admin/productos/:id/variantes/:vid', (req, res) => {
    const existente = db.prepare('SELECT * FROM producto_variantes WHERE id = ? AND producto_id = ?').get(req.params.vid, req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Variante no encontrada.' });
    try {
      const v = validarVariante({ ...existente, ...req.body });
      db.prepare(`
        UPDATE producto_variantes SET
          nombre = ?, precio = ?, precio_mayorista = ?, cantidad_mayorista = ?, stock = ?, codigo_barras = ?, orden = ?, activo = ?
        WHERE id = ?
      `).run(
        v.nombre, v.precio, v.precio_mayorista, v.cantidad_mayorista, v.stock, v.codigo_barras, v.orden,
        req.body.activo === undefined ? existente.activo : (req.body.activo ? 1 : 0),
        req.params.vid
      );
      const variante = db.prepare('SELECT * FROM producto_variantes WHERE id = ?').get(req.params.vid);
      io.emit('catalogo:actualizado');
      io.emit('variantes:actualizadas', [{ id: variante.id, stock: variante.stock }]);
      res.json({ ok: true, variante });
    } catch (err) {
      const msg = /UNIQUE constraint failed/.test(err.message) ? 'Ese código de barras ya está en uso por otra variante.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // Ajuste rápido de stock de una variante (para recuento/carga inicial)
  router.patch('/admin/productos/:id/variantes/:vid/stock', (req, res) => {
    const { stock } = req.body;
    if (!Number.isInteger(stock) || stock < 0) {
      return res.status(400).json({ ok: false, error: 'El stock debe ser un número entero mayor o igual a 0.' });
    }
    const existente = db.prepare('SELECT * FROM producto_variantes WHERE id = ? AND producto_id = ?').get(req.params.vid, req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Variante no encontrada.' });
    db.prepare('UPDATE producto_variantes SET stock = ? WHERE id = ?').run(stock, req.params.vid);
    io.emit('variantes:actualizadas', [{ id: Number(req.params.vid), stock }]);
    res.json({ ok: true });
  });

  // Baja lógica de una variante (igual que con productos: no se borra, por si hay boletas históricas)
  router.delete('/admin/productos/:id/variantes/:vid', (req, res) => {
    const existente = db.prepare('SELECT * FROM producto_variantes WHERE id = ? AND producto_id = ?').get(req.params.vid, req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Variante no encontrada.' });
    db.prepare('UPDATE producto_variantes SET activo = 0 WHERE id = ?').run(req.params.vid);
    io.emit('catalogo:actualizado');
    res.json({ ok: true });
  });

  // ===========================================================================
  // USUARIOS DEL EQUIPO — crear cuentas de trabajador, cambiar nombre/correo
  // de acceso, resetear contraseña y activar/desactivar. Sólo rol 'admin'.
  // ===========================================================================
  router.get('/admin/usuarios', requireAdminRol('admin'), (req, res) => {
    const usuarios = db.prepare('SELECT id, nombre, email, rol, activo, creado_en FROM usuarios ORDER BY activo DESC, nombre').all();
    res.json(usuarios);
  });

  router.post('/admin/usuarios', requireAdminRol('admin'), (req, res) => {
    try {
      const { nombre, email, password, rol } = req.body;
      if (!nombre || !String(nombre).trim()) throw new Error('El nombre es obligatorio.');
      if (!email || !String(email).trim()) throw new Error('El correo es obligatorio.');
      if (!password || String(password).length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');
      if (!['admin', 'vendedor'].includes(rol)) throw new Error('Rol inválido.');

      const info = db.prepare(`
        INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)
      `).run(String(nombre).trim(), String(email).trim().toLowerCase(), hashPassword(password), rol);

      const usuario = db.prepare('SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ ok: true, usuario });
    } catch (err) {
      const msg = /UNIQUE constraint failed: usuarios.email/.test(err.message) ? 'Ya existe una cuenta con ese correo.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  router.put('/admin/usuarios/:id', requireAdminRol('admin'), (req, res) => {
    const existente = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.params.id);
    if (!existente) return res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });

    try {
      const nombre = req.body.nombre !== undefined ? String(req.body.nombre).trim() : existente.nombre;
      const email = req.body.email !== undefined ? String(req.body.email).trim().toLowerCase() : existente.email;
      const rol = req.body.rol !== undefined ? req.body.rol : existente.rol;
      const activo = req.body.activo === undefined ? existente.activo : (req.body.activo ? 1 : 0);
      if (!['admin', 'vendedor'].includes(rol)) throw new Error('Rol inválido.');
      if (!nombre) throw new Error('El nombre no puede quedar vacío.');

      // Evita que se desactive o degrade al último admin activo (para no
      // quedar sin nadie que pueda volver a entrar al panel).
      if ((activo === 0 || rol !== 'admin') && existente.rol === 'admin' && existente.activo === 1) {
        const otrosAdmins = db.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1 AND id != ?").get(req.params.id).n;
        if (otrosAdmins === 0) throw new Error('No puedes desactivar o quitarle el rol admin al único administrador activo.');
      }

      db.prepare('UPDATE usuarios SET nombre = ?, email = ?, rol = ?, activo = ? WHERE id = ?')
        .run(nombre, email, rol, activo, req.params.id);

      if (req.body.password) {
        if (String(req.body.password).length < 6) throw new Error('La nueva contraseña debe tener al menos 6 caracteres.');
        db.prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?').run(hashPassword(req.body.password), req.params.id);
      }

      const usuario = db.prepare('SELECT id, nombre, email, rol, activo FROM usuarios WHERE id = ?').get(req.params.id);
      res.json({ ok: true, usuario });
    } catch (err) {
      const msg = /UNIQUE constraint failed: usuarios.email/.test(err.message) ? 'Ya existe otra cuenta con ese correo.' : err.message;
      res.status(400).json({ ok: false, error: msg });
    }
  });

  // ===========================================================================
  // SISTEMA — exportar/descargar el archivo .db completo (respaldo manual)
  // ===========================================================================
  router.get('/admin/sistema/exportar-db', requireAdminRol('admin'), (req, res) => {
    // WAL checkpoint: vuelca lo que esté en el archivo -wal al .db principal,
    // así la descarga incluye también los cambios más recientes.
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* no crítico */ }
    res.download(db.name, `maryola-backup-${new Date().toISOString().slice(0, 10)}.db`);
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
