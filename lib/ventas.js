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
    metodo_entrega = null, direccion_entrega = '', comuna_entrega = '', telefono_contacto = '',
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
  if (metodo_entrega === 'despacho' && !direccion_entrega.trim()) {
    throw new Error('Falta la dirección de despacho.');
  }

  const getProducto = db.prepare('SELECT * FROM productos WHERE id = ? AND activo = 1');
  const updateStock = db.prepare('UPDATE productos SET stock = stock - ? WHERE id = ?');
  const insertVenta = db.prepare(`
    INSERT INTO ventas (
      total, metodo_pago, tipo, canal, departamento, vendedor_id, cliente_id,
      codigo_descuento_id, descuento_codigo_monto, metodo_entrega, direccion_entrega, comuna_entrega, telefono_contacto
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO venta_items (venta_id, producto_id, nombre_producto, aroma, cantidad, precio_unitario, descuento_unitario, descuento_motivo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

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

    const ventaInfo = insertVenta.run(
      total, metodo_pago, tipo, canal, departamento, vendedor_id, cliente_id,
      descuentoCodigo ? descuentoCodigo.id : null, descuentoCodigoMonto,
      metodo_entrega, direccion_entrega, comuna_entrega, telefono_contacto
    );
    const venta_id = ventaInfo.lastInsertRowid;
    for (const it of itemsParaBoleta) {
      insertItem.run(venta_id, it.producto_id, it.nombre_producto, it.aroma, it.cantidad, it.precio_unitario, it.descuento_unitario, it.descuento_motivo);
    }

    if (descuentoCodigo) consumirCodigo(db, descuentoCodigo.id);

    // --- Puntos (sólo si la venta está asociada a un cliente registrado) ----
    let puntosGanados = 0;
    if (cliente_id) {
      puntosGanados = otorgarPuntos(db, { cliente_id, venta_id, totalVenta: total, motivo: `Venta #${venta_id}` });
    }

    return {
      venta: {
        id: venta_id, total, subtotal, metodo_pago, tipo, canal, departamento,
        cliente_id, descuento_codigo: descuentoCodigo ? descuentoCodigo.codigo : null, descuento_codigo_monto: descuentoCodigoMonto,
        metodo_entrega, puntos_ganados: puntosGanados,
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

module.exports = { realizarVenta, StockInsuficienteError };
