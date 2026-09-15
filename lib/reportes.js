// lib/reportes.js
// -----------------------------------------------------------------------------
// Reportes de ventas para proyectar qué productos/aromas venden más o menos.
// El front-end (public/admin/js/reportes.js) arma los presets de "semana
// actual / mes actual / temporada / semestre / año" como rangos de fecha
// (desde/hasta) y se los pasa a estas consultas — así toda la lógica de
// calendario vive en un solo lugar, fácil de ajustar.
// -----------------------------------------------------------------------------

function rankingVentas(db, { desde, hasta, departamento = null, agruparPor = 'producto' }) {
  const columnaEtiqueta = agruparPor === 'aroma'
    ? `COALESCE(NULLIF(vi.aroma, ''), NULLIF(p.aroma, ''), 'Sin aroma')`
    : `vi.nombre_producto`;

  return db.prepare(`
    SELECT
      ${columnaEtiqueta} AS etiqueta,
      p.departamento AS departamento,
      SUM(vi.cantidad) AS unidades_vendidas,
      SUM((vi.precio_unitario - vi.descuento_unitario) * vi.cantidad) AS total_vendido,
      COUNT(DISTINCT vi.venta_id) AS cantidad_boletas
    FROM venta_items vi
    JOIN ventas v ON v.id = vi.venta_id
    JOIN productos p ON p.id = vi.producto_id
    WHERE v.estado = 'pagada'
      AND date(v.fecha) BETWEEN date(?) AND date(?)
      AND (? IS NULL OR p.departamento = ?)
    GROUP BY etiqueta, p.departamento
    ORDER BY unidades_vendidas DESC
  `).all(desde, hasta, departamento, departamento);
}

function tendencia(db, { desde, hasta, departamento = null, agrupacion = 'mes' }) {
  // 'semana' -> ISO año-semana, 'mes' -> año-mes
  const formato = agrupacion === 'semana' ? '%Y-W%W' : '%Y-%m';

  return db.prepare(`
    SELECT
      strftime('${formato}', v.fecha) AS periodo,
      SUM((vi.precio_unitario - vi.descuento_unitario) * vi.cantidad) AS total_vendido,
      SUM(vi.cantidad) AS unidades_vendidas
    FROM venta_items vi
    JOIN ventas v ON v.id = vi.venta_id
    JOIN productos p ON p.id = vi.producto_id
    WHERE v.estado = 'pagada'
      AND date(v.fecha) BETWEEN date(?) AND date(?)
      AND (? IS NULL OR p.departamento = ?)
    GROUP BY periodo
    ORDER BY periodo ASC
  `).all(desde, hasta, departamento, departamento);
}

module.exports = { rankingVentas, tendencia };
