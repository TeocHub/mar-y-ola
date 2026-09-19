// lib/busqueda.js
// -----------------------------------------------------------------------------
// Distancia de Levenshtein escrita a mano (sin dependencias externas) para
// sugerir "¿quisiste decir...?" cuando una búsqueda de texto no encuentra
// nada exacto. No pretende ser un motor de búsqueda sofisticado — sólo evita
// el callejón sin salida de "no hay resultados" cuando el cliente escribió
// "velacumpcake" en vez de "vela cupcake".
// -----------------------------------------------------------------------------

function distanciaLevenshtein(a, b) {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const filas = a.length + 1;
  const columnas = b.length + 1;
  const dp = Array.from({ length: filas }, () => new Array(columnas).fill(0));

  for (let i = 0; i < filas; i++) dp[i][0] = i;
  for (let j = 0; j < columnas; j++) dp[0][j] = j;

  for (let i = 1; i < filas; i++) {
    for (let j = 1; j < columnas; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,      // borrar
        dp[i][j - 1] + 1,      // insertar
        dp[i - 1][j - 1] + costo // sustituir
      );
    }
  }
  return dp[filas - 1][columnas - 1];
}

/**
 * Busca, entre nombre/aroma/categoría de todos los productos activos, el más
 * parecido al término buscado. Devuelve null si nada se acerca lo suficiente
 * (para no sugerir algo absurdo cuando de verdad no hay nada relacionado).
 */
function sugerirProducto(db, termino) {
  const productos = db.prepare("SELECT * FROM productos WHERE activo = 1").all();
  if (productos.length === 0) return null;

  const q = termino.toLowerCase().trim();
  if (!q) return null;

  let mejor = null;
  let mejorDistancia = Infinity;

  for (const p of productos) {
    // Compara contra cada palabra relevante del producto, no sólo el nombre
    // completo, para que "postre" encuentre "Vela Cupcake Vainilla" (postre
    // no aparece literal, pero si el término se parece a alguna palabra del
    // nombre/aroma/categoría sí lo detecta).
    const candidatos = `${p.nombre} ${p.aroma} ${p.categoria}`.toLowerCase().split(/\s+/);
    for (const palabra of candidatos) {
      if (!palabra) continue;
      const distancia = distanciaLevenshtein(q, palabra);
      // Umbral relativo al largo del término: tolera ~40% de diferencia.
      const tolerancia = Math.max(2, Math.ceil(Math.max(q.length, palabra.length) * 0.4));
      if (distancia <= tolerancia && distancia < mejorDistancia) {
        mejorDistancia = distancia;
        mejor = p;
      }
    }
  }

  return mejor;
}

module.exports = { distanciaLevenshtein, sugerirProducto };
