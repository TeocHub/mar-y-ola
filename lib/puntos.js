// lib/puntos.js
// -----------------------------------------------------------------------------
// Sistema de puntos — a propósito muy simple por ahora ("queda pendiente ver
// beneficios"), pero ya deja la base de datos lista: cada compra de un
// cliente registrado (online o en el POS dando su RUT) suma puntos, con
// historial auditable en puntos_movimientos.
// -----------------------------------------------------------------------------

// Regla actual: 1 punto por cada $1.000 CLP gastados (redondeado hacia abajo).
// Cambiar sólo este número ajusta la tasa de acumulación en todo el sistema.
const CLP_POR_PUNTO = 1000;

function calcularPuntos(totalVenta) {
  return Math.floor(Math.max(0, totalVenta) / CLP_POR_PUNTO);
}

/**
 * Suma puntos a un cliente por una venta y deja registro histórico.
 * Se debe llamar SIEMPRE dentro de la misma transacción que registra la venta
 * (ver lib/ventas.js), para que puntos y venta queden siempre consistentes.
 */
function otorgarPuntos(db, { cliente_id, venta_id, totalVenta, motivo = 'Compra' }) {
  const puntos = calcularPuntos(totalVenta);
  if (puntos <= 0) return 0;

  db.prepare('UPDATE clientes SET puntos = puntos + ? WHERE id = ?').run(puntos, cliente_id);
  db.prepare(`
    INSERT INTO puntos_movimientos (cliente_id, venta_id, puntos, motivo)
    VALUES (?, ?, ?, ?)
  `).run(cliente_id, venta_id, puntos, motivo);

  return puntos;
}

module.exports = { CLP_POR_PUNTO, calcularPuntos, otorgarPuntos };
