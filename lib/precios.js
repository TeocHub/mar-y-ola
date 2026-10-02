// lib/precios.js
// -----------------------------------------------------------------------------
// Resuelve qué precio unitario corresponde según la cantidad comprada. Se usa
// tanto para productos simples (productos.precio_mayorista/cantidad_mayorista)
// como para variantes (producto_variantes.precio_mayorista/cantidad_mayorista)
// — misma regla en los dos casos, por eso vive en un solo lugar.
// -----------------------------------------------------------------------------
function resolverPrecioUnitario(precio, precioMayorista, cantidadMayorista, cantidad) {
  if (precioMayorista && cantidadMayorista && cantidad >= cantidadMayorista) {
    return precioMayorista;
  }
  return precio;
}

module.exports = { resolverPrecioUnitario };
