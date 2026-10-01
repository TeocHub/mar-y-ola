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

  const palabrasQuery = termino.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (palabrasQuery.length === 0) return null;

  let mejor = null;
  let mejorDistancia = Infinity;

  for (const p of productos) {
    const candidatos = `${p.nombre} ${p.aroma} ${p.categoria}`.toLowerCase().split(/\s+/).filter(Boolean);
    // Compara CADA palabra de la búsqueda contra CADA palabra del producto
    // (antes se comparaba la frase completa "chonca chica" contra una sola
    // palabra como "concha", y como difieren mucho en largo nunca calzaban).
    for (const palabraQuery of palabrasQuery) {
      for (const palabraProducto of candidatos) {
        const distancia = distanciaLevenshtein(palabraQuery, palabraProducto);
        const tolerancia = Math.max(2, Math.ceil(Math.max(palabraQuery.length, palabraProducto.length) * 0.4));
        if (distancia <= tolerancia && distancia < mejorDistancia) {
          mejorDistancia = distancia;
          mejor = p;
        }
      }
    }
  }

  return mejor;
}

module.exports = { distanciaLevenshtein, sugerirProducto };
