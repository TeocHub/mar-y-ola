// lib/descuentos.js
// -----------------------------------------------------------------------------
// Códigos de descuento (distintos del descuento "trae su frasco", que vive en
// el producto). Un código puede ser porcentaje o monto fijo, con vigencia y
// tope de usos opcionales. Se valida y se "consume" (usos_actuales += 1)
// dentro de la misma transacción de la venta para evitar que dos ventas
// simultáneas exploten un código con usos_maximos: 1.
// -----------------------------------------------------------------------------

class CodigoInvalidoError extends Error {}

function validarYCalcularDescuento(db, codigo, subtotal) {
  const fila = db.prepare('SELECT * FROM codigos_descuento WHERE codigo = ? COLLATE NOCASE').get(codigo);
  if (!fila) throw new CodigoInvalidoError('Ese código de descuento no existe.');
  if (!fila.activo) throw new CodigoInvalidoError('Ese código ya no está activo.');

  const hoy = new Date().toISOString().slice(0, 10);
  if (fila.vigente_desde && hoy < fila.vigente_desde) throw new CodigoInvalidoError('Ese código todavía no está vigente.');
  if (fila.vigente_hasta && hoy > fila.vigente_hasta) throw new CodigoInvalidoError('Ese código ya venció.');
  if (fila.usos_maximos !== null && fila.usos_actuales >= fila.usos_maximos) {
    throw new CodigoInvalidoError('Ese código ya alcanzó su máximo de usos.');
  }

  const monto = fila.tipo === 'porcentaje'
    ? Math.round(subtotal * (fila.valor / 100))
    : Math.min(fila.valor, subtotal);

  return { id: fila.id, codigo: fila.codigo, tipo: fila.tipo, valor: fila.valor, monto: Math.max(0, monto) };
}

function consumirCodigo(db, id) {
  db.prepare('UPDATE codigos_descuento SET usos_actuales = usos_actuales + 1 WHERE id = ?').run(id);
}

module.exports = { validarYCalcularDescuento, consumirCodigo, CodigoInvalidoError };
