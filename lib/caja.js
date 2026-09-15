// lib/caja.js
// -----------------------------------------------------------------------------
// Cuadre / cierre de caja INDEPENDIENTE por departamento. Cerrar la caja de
// Decoarte (tienda, La Bota) nunca toca ni cierra las ventas de Candelería
// (Atelier), y viceversa — cada cierre sólo suma y marca las ventas físicas
// de ESE departamento que todavía no pertenecen a un cierre anterior.
// -----------------------------------------------------------------------------

function resumenCajaAbierta(db, departamento) {
  const resumen = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN metodo_pago = 'mercadopago' THEN total END), 0) AS total_mercadopago,
      COALESCE(SUM(CASE WHEN metodo_pago = 'efectivo_transferencia' THEN total END), 0) AS total_efectivo_transferencia,
      COALESCE(SUM(total), 0) AS total,
      COUNT(*) AS cantidad_ventas
    FROM ventas
    WHERE tipo = 'fisica'
      AND departamento = ?
      AND cierre_id IS NULL
      AND estado = 'pagada'
  `).get(departamento);

  const ventas = db.prepare(`
    SELECT id, fecha, total, metodo_pago
    FROM ventas
    WHERE tipo = 'fisica' AND departamento = ? AND cierre_id IS NULL AND estado = 'pagada'
    ORDER BY id DESC
  `).all(departamento);

  return { ...resumen, ventas };
}

/**
 * @param {import('better-sqlite3').Database} db
 * @param {import('socket.io').Server} io
 * @param {{departamento: 'decoarte'|'candeleria', cerrado_por?: number, notas?: string}} payload
 */
function cerrarCaja(db, io, { departamento, cerrado_por = null, notas = '' }) {
  if (!['decoarte', 'candeleria'].includes(departamento)) {
    throw new Error('Departamento inválido para cierre de caja.');
  }

  const tx = db.transaction(() => {
    const resumen = resumenCajaAbierta(db, departamento);
    if (resumen.cantidad_ventas === 0) {
      throw new Error(`No hay ventas pendientes por cerrar en ${departamento}.`);
    }

    const insertCierre = db.prepare(`
      INSERT INTO cierres_caja (departamento, total, total_mercadopago, total_efectivo_transferencia, cantidad_ventas, cerrado_por, notas)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const info = insertCierre.run(
      departamento,
      resumen.total,
      resumen.total_mercadopago,
      resumen.total_efectivo_transferencia,
      resumen.cantidad_ventas,
      cerrado_por,
      notas
    );
    const cierre_id = info.lastInsertRowid;

    db.prepare(`
      UPDATE ventas SET cierre_id = ?
      WHERE tipo = 'fisica' AND departamento = ? AND cierre_id IS NULL AND estado = 'pagada'
    `).run(cierre_id, departamento);

    return { id: cierre_id, departamento, ...resumen, fecha: new Date().toISOString() };
  });

  const cierre = tx();
  io.emit('caja:cerrada', cierre); // refresca dashboards de ambos departamentos en vivo
  return cierre;
}

module.exports = { resumenCajaAbierta, cerrarCaja };
