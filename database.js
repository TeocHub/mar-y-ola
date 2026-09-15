// database.js
// -----------------------------------------------------------------------------
// Conexión única a SQLite (better-sqlite3 = síncrono, ideal para POS + Socket.io
// porque evita condiciones de carrera al descontar stock: cada operación de
// venta corre dentro de una transacción atómica antes de emitir el evento).
//
// Portabilidad a MySQL/IONOS: todas las consultas usan SQL estándar (sin
// funciones propietarias de SQLite salvo `datetime('now','localtime')`), por
// lo que migrar sólo implica cambiar el driver en este archivo y mantener
// igual el resto del sistema (routes/, sockets).
// -----------------------------------------------------------------------------

const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const fs = require('fs'); // Importamos fs completo para facilitar el manejo

// 1. Detectar si el entorno es Railway (producción) o tu PC local
const ES_PRODUCTION = process.env.RAILWAY_ENVIRONMENT_NAME || process.env.PORT;

// 2. Definir la ruta según el entorno (/app/data es la ruta del disco persistente en Railway)
const FOLDER_PATH = ES_PRODUCTION 
  ? '/app/data' 
  : path.join(__dirname, 'data');

const DB_PATH = path.join(FOLDER_PATH, 'maryola.db');

// 3. Asegurar que la carpeta exista en el disco correspondiente
fs.mkdirSync(FOLDER_PATH, { recursive: true });

// 4. SCRIPT DE RESPALDO INICIAL (Opcional pero recomendado):
// Si el archivo en el volumen persistente no existe (primera vez), pero subiste un 
// archivo 'maryola.db' base en tu GitHub dentro de la carpeta 'data', lo copia al volumen.
const GITHUB_DB_PATH = path.join(__dirname, 'data', 'maryola.db');
if (ES_PRODUCTION && !fs.existsSync(DB_PATH) && fs.existsSync(GITHUB_DB_PATH)) {
  fs.copyFileSync(GITHUB_DB_PATH, DB_PATH);
  console.log('✔ Base de datos base importada desde el repositorio de GitHub.');
}

// 5. Conexión nativa a la base de datos persistente
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ---------------------------------------------------------------------------
// ESQUEMA BASE (tablas nuevas — no rompe nada si ya existían de una versión
// anterior, porque CREATE TABLE IF NOT EXISTS no toca tablas existentes)
// ---------------------------------------------------------------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre        TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    rol           TEXT NOT NULL CHECK (rol IN ('admin','vendedor','cliente')),
    creado_en     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS productos (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_barras    TEXT UNIQUE,
    nombre           TEXT NOT NULL,
    descripcion      TEXT DEFAULT '',
    precio           INTEGER NOT NULL,           -- CLP, sin decimales
    stock            INTEGER NOT NULL DEFAULT 0,
    categoria        TEXT NOT NULL,              -- ej: "Velas de Postre"
    departamento     TEXT NOT NULL CHECK (departamento IN ('decoarte','candeleria')),
    aroma            TEXT DEFAULT '',            -- ej: "Vainilla Bourbon" — para seguimiento de aromas
    descuento_frasco INTEGER NOT NULL DEFAULT 0, -- descuento CLP por unidad si el cliente trae su propio envase
    imagen_url       TEXT DEFAULT '',
    activo           INTEGER NOT NULL DEFAULT 1,
    creado_en        TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS cierres_caja (
    id                            INTEGER PRIMARY KEY AUTOINCREMENT,
    departamento                  TEXT NOT NULL CHECK (departamento IN ('decoarte','candeleria')),
    fecha                         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    total                         INTEGER NOT NULL,
    total_mercadopago             INTEGER NOT NULL,
    total_efectivo_transferencia  INTEGER NOT NULL,
    cantidad_ventas               INTEGER NOT NULL,
    cerrado_por                   INTEGER REFERENCES usuarios(id),
    notas                         TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS ventas (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    total         INTEGER NOT NULL,
    metodo_pago   TEXT NOT NULL CHECK (metodo_pago IN ('mercadopago','efectivo_transferencia')),
    tipo          TEXT NOT NULL CHECK (tipo IN ('online','fisica')),
    canal         TEXT NOT NULL CHECK (canal IN ('store','admin')),
    departamento  TEXT CHECK (departamento IN ('decoarte','candeleria')), -- obligatorio para ventas físicas; NULL en ventas online (catálogo mixto)
    vendedor_id   INTEGER REFERENCES usuarios(id),
    cierre_id     INTEGER REFERENCES cierres_caja(id), -- NULL = todavía no incluida en un cierre de caja
    estado        TEXT NOT NULL DEFAULT 'pagada' CHECK (estado IN ('pagada','anulada'))
  );

  CREATE TABLE IF NOT EXISTS venta_items (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    venta_id          INTEGER NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
    producto_id       INTEGER NOT NULL REFERENCES productos(id),
    nombre_producto   TEXT NOT NULL,             -- copia histórica: si el producto cambia de nombre después, la boleta no se altera
    aroma             TEXT DEFAULT '',           -- copia histórica del aroma vendido, para reportes aunque el producto cambie después
    cantidad          INTEGER NOT NULL,
    precio_unitario   INTEGER NOT NULL,
    descuento_unitario INTEGER NOT NULL DEFAULT 0, -- CLP descontados por unidad (ej. trae su frasco)
    descuento_motivo   TEXT DEFAULT ''
  );
`);

// ---------------------------------------------------------------------------
// MIGRACIONES SEGURAS — por si ya tenías una data/maryola.db de una versión
// anterior del sistema (sin estas columnas). ALTER TABLE ADD COLUMN sólo se
// ejecuta si la columna todavía no existe, así nunca duplica ni borra datos.
// ---------------------------------------------------------------------------
function columnaExiste(tabla, columna) {
  return db.prepare(`PRAGMA table_info(${tabla})`).all().some((c) => c.name === columna);
}
function migrarColumna(tabla, columna, definicionSQL) {
  if (!columnaExiste(tabla, columna)) {
    db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicionSQL}`);
    console.log(`✔ Migración aplicada: ${tabla}.${columna}`);
  }
}

migrarColumna('productos', 'aroma', "TEXT DEFAULT ''");
migrarColumna('productos', 'descuento_frasco', 'INTEGER NOT NULL DEFAULT 0');
migrarColumna('ventas', 'departamento', "TEXT");
migrarColumna('ventas', 'cierre_id', 'INTEGER REFERENCES cierres_caja(id)');
migrarColumna('venta_items', 'aroma', "TEXT DEFAULT ''");
migrarColumna('venta_items', 'descuento_unitario', 'INTEGER NOT NULL DEFAULT 0');
migrarColumna('venta_items', 'descuento_motivo', "TEXT DEFAULT ''");

// Los índices se crean recién aquí, DESPUÉS de las migraciones: si se
// crearan junto con las tablas, en una base de datos ya existente (donde
// CREATE TABLE IF NOT EXISTS no hace nada porque la tabla ya está) fallarían
// por apuntar a columnas que todavía no existían en ese momento.
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_productos_departamento ON productos(departamento);
  CREATE INDEX IF NOT EXISTS idx_productos_aroma ON productos(aroma);
  CREATE INDEX IF NOT EXISTS idx_ventas_fecha ON ventas(fecha);
  CREATE INDEX IF NOT EXISTS idx_ventas_departamento ON ventas(departamento);
  CREATE INDEX IF NOT EXISTS idx_ventas_cierre ON ventas(cierre_id);
`);

// ---------------------------------------------------------------------------
// SEED (sólo si la tabla productos está vacía, para no duplicar datos en cada
// reinicio del servidor)
// ---------------------------------------------------------------------------
function hashPassword(plain) {
  // Hash simple con salt fijo por entorno de demo. Para producción real,
  // reemplazar por bcrypt/argon2 antes de salir del servidor local.
  return crypto.createHash('sha256').update(plain).digest('hex');
}

const yaHayProductos = db.prepare('SELECT COUNT(*) AS n FROM productos').get().n > 0;

if (!yaHayProductos) {
  const insertUsuario = db.prepare(`
    INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)
  `);
  const insertProducto = db.prepare(`
    INSERT INTO productos (codigo_barras, nombre, descripcion, precio, stock, categoria, departamento, aroma, descuento_frasco, imagen_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const seedTx = db.transaction(() => {
    // Usuarios de prueba
    insertUsuario.run('Mariola Ramírez', 'mariola@maryola.cl', hashPassword('decoarte2026'), 'admin');
    insertUsuario.run('Carla Ramírez', 'carla@maryola.cl', hashPassword('candeleria2026'), 'admin');
    insertUsuario.run('Vendedor Atelier', 'vendedor@maryola.cl', hashPassword('atelier2026'), 'vendedor');

    // --- Decoarte: velas, home spray, mikados ---------------------------------
    // [codigo_barras, nombre, descripcion, precio, stock, categoria, departamento, aroma, descuento_frasco]
    const decoarte = [
      ['7801234500011', 'Vela Cupcake Vainilla', 'Vela de postre hiperrealista, aroma vainilla', 8990, 14, 'Velas de Postre', 'decoarte', 'Vainilla', 0],
      ['7801234500028', 'Vela Torta de Frutilla', 'Vela decorativa en forma de torta individual', 10990, 9, 'Velas de Postre', 'decoarte', 'Frutilla', 0],
      ['7801234500035', 'Vela Macaron Trío', 'Set de 3 velas macaron aroma frutos rojos', 12990, 4, 'Velas de Postre', 'decoarte', 'Frutos Rojos', 0],
      ['7801234500042', 'Vela Pilar Ámbar', 'Vela pilar lisa aroma ámbar y sándalo', 7990, 20, 'Velas Decorativas', 'decoarte', 'Ámbar y Sándalo', 0],
      ['7801234500059', 'Vela Escultural Ola', 'Vela escultórica inspirada en el oleaje', 13990, 6, 'Velas Decorativas', 'decoarte', 'Brisa Marina', 0],
      // Colección Cera de Palma: varios aromas, con descuento si el cliente trae su propio frasco
      ['7801234500106', 'Vela Cera de Palma — Vainilla', 'Vela en frasco de vidrio, cera de palma', 13900, 12, 'Cera de Palma', 'decoarte', 'Vainilla', 3900],
      ['7801234500113', 'Vela Cera de Palma — Sándalo', 'Vela en frasco de vidrio, cera de palma', 13900, 10, 'Cera de Palma', 'decoarte', 'Sándalo', 3900],
      ['7801234500120', 'Vela Cera de Palma — Flor de Naranjo', 'Vela en frasco de vidrio, cera de palma', 13900, 8, 'Cera de Palma', 'decoarte', 'Flor de Naranjo', 3900],
      ['7801234500066', 'Home Spray Lino Fresco', 'Aromatizador de ambiente 250ml', 9990, 15, 'Home Spray', 'decoarte', 'Lino Fresco', 0],
      ['7801234500073', 'Home Spray Flor de Naranjo', 'Aromatizador de ambiente 250ml', 9990, 11, 'Home Spray', 'decoarte', 'Flor de Naranjo', 0],
      ['7801234500080', 'Mikado Eucalipto 200ml', 'Difusor de varillas de larga duración', 14990, 3, 'Mikados y Ramos', 'decoarte', 'Eucalipto', 0],
      ['7801234500097', 'Ramo Seco Decorativo', 'Ramo de flores secas para ambientar', 11990, 8, 'Mikados y Ramos', 'decoarte', '', 0],
    ];

    // --- Candelería: insumos y kits para taller --------------------------------
    const candeleria = [
      ['7801234600011', 'Cera de Soya 1kg', 'Cera de soya premium para velas', 6990, 25, 'Insumos de Velas', 'candeleria', '', 0],
      ['7801234600028', 'Set Pabilos de Madera (10u)', 'Pabilos de madera crepitante', 3990, 30, 'Insumos de Velas', 'candeleria', '', 0],
      ['7801234600035', 'Fragancia Vainilla Bourbon 30ml', 'Esencia concentrada para velas', 4990, 18, 'Insumos de Velas', 'candeleria', 'Vainilla Bourbon', 0],
      ['7801234600042', 'Molde Silicona Cupcake', 'Molde reutilizable para velas de postre', 5990, 12, 'Moldes', 'candeleria', '', 0],
      ['7801234600059', 'Kit Iniciación Candelería', 'Kit completo para primer taller en casa', 24990, 7, 'Kits', 'candeleria', '', 0],
      ['7801234600066', 'Cupo Taller Sábado — Velas de Postre', 'Cupo para taller presencial en el Atelier', 19990, 8, 'Talleres', 'candeleria', '', 0],
      ['7801234600073', 'Cupo Taller Sábado — Iniciación', 'Cupo para taller presencial en el Atelier', 17990, 8, 'Talleres', 'candeleria', '', 0],
    ];

    for (const p of [...decoarte, ...candeleria]) insertProducto.run(...p, '');
  });

  seedTx();
  console.log('✔ Base de datos inicializada con datos de prueba (usuarios + productos).');
}

module.exports = { db, hashPassword };
