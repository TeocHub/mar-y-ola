// middleware/subdomain.js
// -----------------------------------------------------------------------------
// Resuelve a qué "entorno" pertenece cada request: main | store | admin.
//
// EN PRODUCCIÓN (IONOS): cada subdominio real (maryola.cl, store.maryola.cl,
// admin.maryola.cl) apunta al mismo servidor Node. Este middleware lee
// req.hostname y separa el tráfico sin que el navegador note diferencia
// alguna con "subdominios nativos".
//
// EN DESARROLLO LOCAL (Lubuntu, sin DNS real): dos opciones documentadas en
// README.md:
//   1) Editar /etc/hosts para simular subdominios reales:
//        127.0.0.1  maryola.local store.maryola.local admin.maryola.local
//      y visitar http://store.maryola.local:3000
//   2) Usar directamente el prefijo de ruta /store o /admin sobre localhost,
//      que este middleware también entiende como fallback (útil para probar
//      rápido sin tocar /etc/hosts).
// -----------------------------------------------------------------------------

function resolverEntorno(req, res, next) {
  const host = (req.hostname || '').toLowerCase();

  if (host.startsWith('store.')) {
    req.entorno = 'store';
  } else if (host.startsWith('admin.')) {
    req.entorno = 'admin';
  } else if (req.path.startsWith('/store')) {
    req.entorno = 'store';
    req.rutaFallback = true;
  } else if (req.path.startsWith('/admin')) {
    req.entorno = 'admin';
    req.rutaFallback = true;
  } else {
    req.entorno = 'main';
  }

  next();
}

module.exports = { resolverEntorno };
