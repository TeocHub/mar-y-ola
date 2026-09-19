// lib/ventas.js
// -----------------------------------------------------------------------------
// Lógica de negocio ÚNICA para registrar una venta, sin importar si viene de
// store.maryola.cl (cliente pagando online) o de admin.maryola.cl (vendedor
// cobrando en el Atelier/Galería). Así garantizamos que el descuento de stock,
// el código de descuento, los puntos y los eventos de WebSocket se comporten
// exactamente igual en ambos flujos.
// -----------------------------------------------------------------------------

const { validarYCalcularDescuento, consumirCodigo } = require('./descuentos');
const { otorgarPuntos } = require('./puntos');

class StockInsuficienteError extends Error {
  constructor(producto) {
    super(`Stock insuficiente para "${producto.nombre}" (disponible: ${producto.stock})`);
    this.name = 'StockInsuficienteError';
    this.producto = producto;
  }
}

/**
 * @param {import('better-sqlite3').Database} db
 * @param {import('socket.io').Server} io
 * @param {{
 *   items: {producto_id:number, cantidad:number, descuento_unitario?:number, descuento_motivo?:string}[],
 *   metodo_pago: string,
 *   tipo: 'online'|'fisica',
 *   canal: 'store'|'admin',
 *   departamento?: 'decoarte'|'candeleria'|null,
 *   vendedor_id?: number,
 *   cliente_id?: number|null,
 *   codigo_descuento?: string|null,
 *   metodo_entrega?: 'retiro'|'despacho'|null,
 *   nombre_contacto?: string,
 *   direccion_entrega?: string,
 *   comuna_entrega?: string,
 *   telefono_contacto?: string,
 * }} payload
 */
function realizarVenta(db, io, payload) {
  const {
    items, metodo_pago, tipo, canal,
    vendedor_id = null, departamento = null,
    cliente_id = null, codigo_descuento = null,
    metodo_entrega = null, nombre_contacto = '', direccion_entrega = '', comuna_entrega = '', telefono_contacto = '',
  } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('El carrito está vacío.');
  }
  if (!['mercadopago', 'efectivo_transferencia'].includes(metodo_pago)) {
    throw new Error('Método de pago inválido.');
  }
  // Las ventas físicas (POS del Atelier/La Bota) SIEMPRE quedan etiquetadas
  // con un departamento — es lo que permite separar el cuadre de caja de
  // Decoarte del de Candelería sin mezclar totales.
  if (tipo === 'fisica' && !['decoarte', 'candeleria'].includes(departamento)) {
    throw new Error('Debes indicar el departamento (Decoarte o Candelería) para una venta física.');
  }
  if (tipo === 'online' && metodo_entrega && !['retiro', 'despacho'].includes(metodo_entrega)) {
    throw new Error('Método de entrega inválido.');
  }
  if (tipo === 'online' && metodo_entrega && (!nombre_contacto || !nombre_contacto.trim())) {
    throw new Error('Falta el nombre de contacto para la entrega.');
  }
  if (metodo_entrega === 'despacho' && !direccion_entrega.trim()) {
    throw new Error('Falta la dirección de despacho.');
  }

  const getProducto = db.prepare('SELECT * FROM productos WHERE id = ? AND activo = 1');
  const updateStock = db.prepare('UPDATE productos SET stock = stock - ? WHERE id = ?');
  const insertVenta = db.prepare(`
    INSERT INTO ventas (
      total, metodo_pago, tipo, canal, departamento, vendedor_id, cliente_id,
      codigo_descuento_id, descuento_codigo_monto, metodo_entrega, nombre_contacto, direccion_entrega, comuna_entrega, telefono_contacto,
      estado_pago
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO venta_items (venta_id, producto_id, nombre_producto, aroma, cantidad, precio_unitario, descuento_unitario, descuento_motivo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Una transferencia bancaria hecha desde la tienda online no se puede
  // confirmar al instante (a diferencia de Mercado Pago o de una venta
  // física, donde el vendedor ya vio la plata entrar). Reservamos el stock
  // igual para que no se sobrevenda, pero la venta queda "pendiente" hasta
  // que alguien del equipo confirme el comprobante — y sólo ahí se otorgan
  // los puntos (ver lib/ventas.js: confirmarPagoPendiente).
  const esTransferenciaOnlinePendiente = tipo === 'online' && metodo_pago === 'efectivo_transferencia';

  // Transacción atómica: si algo falla (stock insuficiente, código de
  // descuento inválido, etc.) no se descuenta nada, no se otorgan puntos y no
  // se emite ningún evento.
  const tx = db.transaction(() => {
    let subtotal = 0;
    const productosActualizados = [];
    const itemsParaBoleta = [];

    for (const { producto_id, cantidad, descuento_unitario = 0, descuento_motivo = '' } of items) {
      const producto = getProducto.get(producto_id);
      if (!producto) throw new Error(`Producto ${producto_id} no existe o está inactivo.`);
      if (cantidad <= 0) throw new Error('Cantidad inválida.');
      if (producto.stock < cantidad) throw new StockInsuficienteError(producto);

      const descuento = Math.max(0, Math.min(Number(descuento_unitario) || 0, producto.precio));
      const precioFinal = producto.precio - descuento;

      updateStock.run(cantidad, producto_id);
      subtotal += precioFinal * cantidad;
      itemsParaBoleta.push({
        producto_id,
        nombre_producto: producto.nombre,
        aroma: producto.aroma || '',
        cantidad,
        precio_unitario: producto.precio,
        descuento_unitario: descuento,
        descuento_motivo: descuento > 0 ? (descuento_motivo || 'Descuento') : '',
      });
      productosActualizados.push({
        id: producto.id,
        stock: producto.stock - cantidad,
      });
    }

    // --- Código de descuento (opcional) --------------------------------------
    let descuentoCodigo = null;
    if (codigo_descuento && codigo_descuento.trim()) {
      descuentoCodigo = validarYCalcularDescuento(db, codigo_descuento.trim(), subtotal);
    }
    const descuentoCodigoMonto = descuentoCodigo ? descuentoCodigo.monto : 0;
    const total = Math.max(0, subtotal - descuentoCodigoMonto);
    const estadoPago = esTransferenciaOnlinePendiente ? 'pendiente_transferencia' : 'confirmado';

    const ventaInfo = insertVenta.run(
      total, metodo_pago, tipo, canal, departamento, vendedor_id, cliente_id,
      descuentoCodigo ? descuentoCodigo.id : null, descuentoCodigoMonto,
      metodo_entrega, nombre_contacto, direccion_entrega, comuna_entrega, telefono_contacto,
      estadoPago
    );
    const venta_id = ventaInfo.lastInsertRowid;
    for (const it of itemsParaBoleta) {
      insertItem.run(venta_id, it.producto_id, it.nombre_producto, it.aroma, it.cantidad, it.precio_unitario, it.descuento_unitario, it.descuento_motivo);
    }

    if (descuentoCodigo) consumirCodigo(db, descuentoCodigo.id);

    // --- Puntos: sólo si hay cliente Y el pago ya está confirmado -----------
    // (una transferencia pendiente suma los puntos recién cuando se confirma,
    // ver confirmarPagoPendiente más abajo)
    let puntosGanados = 0;
    if (cliente_id && estadoPago === 'confirmado') {
      puntosGanados = otorgarPuntos(db, { cliente_id, venta_id, totalVenta: total, motivo: `Venta #${venta_id}` });
    }

    return {
      venta: {
        id: venta_id, total, subtotal, metodo_pago, tipo, canal, departamento,
        cliente_id, descuento_codigo: descuentoCodigo ? descuentoCodigo.codigo : null, descuento_codigo_monto: descuentoCodigoMonto,
        metodo_entrega, puntos_ganados: puntosGanados, estado_pago: estadoPago,
        fecha: new Date().toISOString(),
      },
      productosActualizados,
    };
  });

  const resultado = tx();

  // --- Difusión en tiempo real a TODOS los entornos conectados --------------
  // store.maryola.cl escucha 'productos:actualizados' para reflejar stock/agotado.
  // admin.maryola.cl escucha 'venta:nueva' para refrescar el dashboard del dueño.
  io.emit('productos:actualizados', resultado.productosActualizados);
  io.emit('venta:nueva', resultado.venta);

  return resultado;
}

/**
 * Confirma una transferencia bancaria pendiente (el equipo verificó el
 * comprobante recibido por WhatsApp): recién ahí se otorgan los puntos. El
 * stock ya estaba descontado desde que se creó el pedido.
 */
function confirmarPagoPendiente(db, io, venta_id) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(venta_id);
  if (!venta) throw new Error('Pedido no encontrado.');
  if (venta.estado_pago !== 'pendiente_transferencia') throw new Error('Este pedido no está pendiente de confirmación.');

  const tx = db.transaction(() => {
    db.prepare("UPDATE ventas SET estado_pago = 'confirmado' WHERE id = ?").run(venta_id);
    let puntosGanados = 0;
    if (venta.cliente_id) {
      puntosGanados = otorgarPuntos(db, { cliente_id: venta.cliente_id, venta_id, totalVenta: venta.total, motivo: `Venta #${venta_id} (transferencia confirmada)` });
    }
    return puntosGanados;
  });

  const puntosGanados = tx();
  io.emit('venta:nueva', { id: venta_id, estado_pago: 'confirmado' });
  return { id: venta_id, puntos_ganados: puntosGanados };
}

/**
 * Rechaza una transferencia pendiente (nunca llegó el comprobante, o el
 * monto no coincidía): repone el stock reservado y anula la venta.
 */
function rechazarPagoPendiente(db, io, venta_id) {
  const venta = db.prepare('SELECT * FROM ventas WHERE id = ?').get(venta_id);
  if (!venta) throw new Error('Pedido no encontrado.');
  if (venta.estado_pago !== 'pendiente_transferencia') throw new Error('Este pedido no está pendiente de confirmación.');

  const items = db.prepare('SELECT producto_id, cantidad FROM venta_items WHERE venta_id = ?').all(venta_id);
  const productosActualizados = [];

  const tx = db.transaction(() => {
    db.prepare("UPDATE ventas SET estado_pago = 'rechazado', estado = 'anulada' WHERE id = ?").run(venta_id);
    for (const it of items) {
      db.prepare('UPDATE productos SET stock = stock + ? WHERE id = ?').run(it.cantidad, it.producto_id);
      const producto = db.prepare('SELECT stock FROM productos WHERE id = ?').get(it.producto_id);
      if (producto) productosActualizados.push({ id: it.producto_id, stock: producto.stock });
    }
  });

  tx();
  io.emit('productos:actualizados', productosActualizados);
  io.emit('venta:nueva', { id: venta_id, estado_pago: 'rechazado' });
  return { id: venta_id };
}

module.exports = { realizarVenta, confirmarPagoPendiente, rechazarPagoPendiente, StockInsuficienteError };
