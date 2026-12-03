// lib/ajustes.js — lectura/escritura de la tabla ajustes (clave -> JSON)
const { db } = require('../database');

function leer(claves) {
  const filas = claves
    ? db.prepare(`SELECT clave, valor FROM ajustes WHERE clave IN (${claves.map(() => '?').join(',')})`).all(...claves)
    : db.prepare('SELECT clave, valor FROM ajustes').all();
  const out = {};
  for (const f of filas) {
    try { out[f.clave] = JSON.parse(f.valor); } catch { /* fila corrupta: se ignora */ }
  }
  return out;
}

const upsert = db.prepare(`
  INSERT INTO ajustes (clave, valor) VALUES (?, ?)
  ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor
`);
const guardar = db.transaction((obj) => {
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) upsert.run(k, JSON.stringify(v));
});

module.exports = { leer, guardar };
