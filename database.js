// database.js
// -----------------------------------------------------------------------------
// Base de datos de la herramienta interna de Mar y Ola (Candelería + Decoarte).
// SQLite vía better-sqlite3, en un archivo propio: taller.db.
//
// La antigua maryola.db (tienda web, POS, caja) NO se toca ni se borra: sólo
// se lee una vez, la primera vez que arranca la herramienta, para traer las
// cuentas del equipo con rol "admin" (las dueñas) con su misma contraseña.
// -----------------------------------------------------------------------------
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// Local: ./data   ·   Railway: /app/data (volumen persistente)
const ES_PRODUCCION = Boolean(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RENDER || process.env.PRODUCTION_DATA_DIR);
const FOLDER_PATH = process.env.PRODUCTION_DATA_DIR
  ? process.env.PRODUCTION_DATA_DIR
  : (ES_PRODUCCION ? '/app/data' : path.join(__dirname, 'data'));
fs.mkdirSync(FOLDER_PATH, { recursive: true });

const DB_PATH = path.join(FOLDER_PATH, 'taller.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre        TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    activo        INTEGER NOT NULL DEFAULT 1,
    creado_en     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Ajustes generales (valor hora, márgenes por defecto, redondeo, datos de
  -- cada departamento para las cotizaciones, etc.) como clave -> JSON.
  CREATE TABLE IF NOT EXISTS ajustes (
    clave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );

  -- Insumos: lo que se compra para fabricar (cera, fragancias, pabilos,
  -- frascos, colorantes, empaques...). El costo por unidad de medida se
  -- calcula desde la última compra: compra_precio / compra_cantidad.
  CREATE TABLE IF NOT EXISTS insumos (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre           TEXT NOT NULL,
    categoria        TEXT NOT NULL DEFAULT 'Otro',
    unidad           TEXT NOT NULL DEFAULT 'g' CHECK (unidad IN ('g','ml','unidad','cm')),
    compra_cantidad  REAL NOT NULL DEFAULT 1,      -- ej: 20000 (g) en un saco de 20 kg
    compra_precio    INTEGER NOT NULL DEFAULT 0,   -- CLP pagados por esa cantidad
    precio_con_iva   INTEGER NOT NULL DEFAULT 1,   -- 1 = la boleta/factura incluía IVA
    merma            REAL NOT NULL DEFAULT 0,      -- % que se pierde al usarlo
    proveedor        TEXT DEFAULT '',
    notas            TEXT DEFAULT '',
    activo           INTEGER NOT NULL DEFAULT 1,
    actualizado_en   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Productos costeados: la "receta" de cada producto, de Candelería o
  -- Decoarte, con su mano de obra y márgenes.
  CREATE TABLE IF NOT EXISTS productos (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre            TEXT NOT NULL,
    departamento      TEXT NOT NULL CHECK (departamento IN ('candeleria','decoarte')),
    categoria         TEXT DEFAULT '',
    descripcion       TEXT DEFAULT '',              -- texto que se lleva a la cotización
    rendimiento       REAL NOT NULL DEFAULT 1,      -- unidades que salen de una tanda
    minutos           REAL NOT NULL DEFAULT 0,      -- mano de obra por tanda
    otros_costos      INTEGER NOT NULL DEFAULT 0,   -- CLP por unidad (etiqueta, despacho, etc.)
    margen            REAL,                         -- % sobre el precio de venta; NULL = el por defecto
    margen_mayorista  REAL,
    precio_fijado     INTEGER,                      -- precio neto decidido a mano (opcional)
    foto              TEXT DEFAULT '',              -- data: URL JPEG pequeña
    notas             TEXT DEFAULT '',
    activo            INTEGER NOT NULL DEFAULT 1,
    actualizado_en    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS receta_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    insumo_id   INTEGER NOT NULL REFERENCES insumos(id),
    cantidad    REAL NOT NULL DEFAULT 0,
    orden       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS cotizaciones (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    numero           INTEGER UNIQUE NOT NULL,
    departamento     TEXT NOT NULL DEFAULT 'candeleria',
    cliente_empresa  TEXT DEFAULT '',
    cliente_contacto TEXT DEFAULT '',
    total            INTEGER NOT NULL DEFAULT 0,
    datos            TEXT NOT NULL,
    creado_por       TEXT DEFAULT '',
    creado_en        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    actualizado_por  TEXT DEFAULT '',
    actualizado_en   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE INDEX IF NOT EXISTS idx_receta_producto ON receta_items(producto_id);
  CREATE INDEX IF NOT EXISTS idx_receta_insumo ON receta_items(insumo_id);
  CREATE INDEX IF NOT EXISTS idx_productos_depto ON productos(departamento);
`);

// ---------------------------------------------------------------------------
// Primera vez: traer las cuentas de las dueñas desde la antigua maryola.db
// (si existe), con su mismo correo y contraseña.
// ---------------------------------------------------------------------------
const hayUsuarios = db.prepare('SELECT COUNT(*) AS n FROM usuarios').get().n > 0;
if (!hayUsuarios) {
  const candidatas = [path.join(FOLDER_PATH, 'maryola.db'), path.join(__dirname, 'data', 'maryola.db')];
  const vieja = candidatas.find((p) => fs.existsSync(p));
  if (vieja) {
    try {
      const old = new Database(vieja, { readonly: true, fileMustExist: true });
      const cols = old.prepare('PRAGMA table_info(usuarios)').all().map((c) => c.name);
      const filtroActivo = cols.includes('activo') ? ' AND activo = 1' : '';
      const filas = old.prepare(`SELECT nombre, email, password_hash FROM usuarios WHERE rol = 'admin'${filtroActivo}`).all();
      old.close();
      const ins = db.prepare('INSERT OR IGNORE INTO usuarios (nombre, email, password_hash) VALUES (?, ?, ?)');
      for (const f of filas) ins.run(f.nombre, f.email, f.password_hash);
      if (filas.length) console.log(`✔ ${filas.length} cuenta(s) de las dueñas importadas desde ${path.basename(vieja)}.`);
    } catch (err) {
      console.warn('No se pudieron importar cuentas desde la base anterior:', err.message);
    }
  }
}

module.exports = { db, DB_PATH };
