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
const fs = require('fs');
const Database = require('better-sqlite3');
const { hashPassword } = require('./lib/auth');

// ---------------------------------------------------------------------------
// UBICACIÓN DEL ARCHIVO .db — detecta si corre en un hosting con disco
// persistente (Railway, Render con disk, etc.) o en tu PC local.
// - Local: guarda en ./data/maryola.db (junto al código).
// - Producción (Railway): guarda en /app/data, que es donde se monta el
//   Volume persistente — así los datos sobreviven a cada redeploy.
// Si tu proveedor usa otra ruta de disco persistente, cámbiala sólo aquí.
// ---------------------------------------------------------------------------
const ES_PRODUCCION = Boolean(process.env.RAILWAY_ENVIRONMENT_NAME || process.env.RENDER || process.env.PRODUCTION_DATA_DIR);
const FOLDER_PATH = process.env.PRODUCTION_DATA_DIR
  ? process.env.PRODUCTION_DATA_DIR
  : (ES_PRODUCCION ? '/app/data' : path.join(__dirname, 'data'));

const DB_PATH = path.join(FOLDER_PATH, 'maryola.db');
fs.mkdirSync(FOLDER_PATH, { recursive: true });

// Respaldo inicial: si el volumen persistente está vacío (primer deploy) pero
// el repo trae una data/maryola.db de referencia, se copia una sola vez.
const DB_BASE_EN_REPO = path.join(__dirname, 'data', 'maryola.db');
if (ES_PRODUCCION && !fs.existsSync(DB_PATH) && fs.existsSync(DB_BASE_EN_REPO)) {
  fs.copyFileSync(DB_BASE_EN_REPO, DB_PATH);
  console.log('✔ Base de datos base importada desde el repositorio.');
}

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
    activo        INTEGER NOT NULL DEFAULT 1,
    creado_en     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Clientes de la tienda online (cuenta propia, separada de "usuarios" del
  -- equipo). Sólo un cliente CON cuenta acumula puntos.
  CREATE TABLE IF NOT EXISTS clientes (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre                TEXT NOT NULL,
    email                 TEXT UNIQUE NOT NULL,
    password_hash         TEXT NOT NULL,
    rut                   TEXT UNIQUE,             -- para identificarlo en el POS físico
    telefono              TEXT DEFAULT '',
    direccion             TEXT DEFAULT '',         -- se mantiene por compatibilidad; las direcciones nuevas van en direcciones_cliente
    comuna                TEXT DEFAULT '',
    fecha_nacimiento_dia  INTEGER,                 -- 1-31, sin año (privacidad) — para saludos de cumpleaños
    fecha_nacimiento_mes  INTEGER,                 -- 1-12
    puntos                INTEGER NOT NULL DEFAULT 0,
    activo                INTEGER NOT NULL DEFAULT 1,
    creado_en             TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Direcciones guardadas del cliente (puede tener varias: "Casa", "Trabajo",
  -- etc.) para no tener que escribirla de nuevo en cada compra.
  CREATE TABLE IF NOT EXISTS direcciones_cliente (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_id         INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    etiqueta           TEXT DEFAULT '',    -- "Casa", "Trabajo"...
    direccion          TEXT NOT NULL,
    comuna             TEXT DEFAULT '',
    telefono_contacto  TEXT DEFAULT '',
    predeterminada     INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS puntos_movimientos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_id  INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    venta_id    INTEGER REFERENCES ventas(id),
    puntos      INTEGER NOT NULL,          -- positivo = ganados, negativo = canjeados
    motivo      TEXT DEFAULT '',
    fecha       TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS codigos_descuento (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo           TEXT UNIQUE NOT NULL,
    tipo             TEXT NOT NULL CHECK (tipo IN ('porcentaje','monto_fijo')),
    valor            INTEGER NOT NULL,     -- % (0-100) o CLP según 'tipo'
    usos_maximos     INTEGER,              -- NULL = ilimitado
    usos_actuales    INTEGER NOT NULL DEFAULT 0,
    vigente_desde    TEXT,                 -- YYYY-MM-DD, NULL = sin inicio
    vigente_hasta    TEXT,                 -- YYYY-MM-DD, NULL = sin fin
    activo           INTEGER NOT NULL DEFAULT 1,
    creado_en        TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Etiquetas = las categorías "de verdad" que usa la tienda para filtrar
  -- (Pet Lover, Tentaciones, Palma, Soya...), independientes de la
  -- categoría/departamento interno que ya usa el POS para organizarse.
  -- Un producto puede tener varias etiquetas a la vez.
  CREATE TABLE IF NOT EXISTS etiquetas (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre  TEXT UNIQUE NOT NULL,
    tipo    TEXT NOT NULL DEFAULT 'coleccion' CHECK (tipo IN ('material','coleccion'))
  );

  CREATE TABLE IF NOT EXISTS producto_etiquetas (
    producto_id  INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    etiqueta_id  INTEGER NOT NULL REFERENCES etiquetas(id) ON DELETE CASCADE,
    PRIMARY KEY (producto_id, etiqueta_id)
  );

  CREATE TABLE IF NOT EXISTS productos (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo_barras      TEXT UNIQUE,
    nombre             TEXT NOT NULL,
    descripcion        TEXT DEFAULT '',
    precio             INTEGER NOT NULL,           -- CLP, sin decimales
    precio_mayorista   INTEGER,                    -- NULL = sin precio al por mayor para este producto
    cantidad_mayorista INTEGER,                    -- cantidad mínima en el carrito para que aplique precio_mayorista
    stock              INTEGER NOT NULL DEFAULT 0,
    categoria          TEXT NOT NULL,              -- ej: "Velas de Postre" (organización interna/POS)
    departamento       TEXT NOT NULL CHECK (departamento IN ('decoarte','candeleria')),
    aroma              TEXT DEFAULT '',            -- ej: "Vainilla Bourbon" — para seguimiento de aromas
    descuento_frasco   INTEGER NOT NULL DEFAULT 0, -- descuento CLP por unidad si el cliente trae su propio envase
    imagen_url         TEXT DEFAULT '',
    activo             INTEGER NOT NULL DEFAULT 1,
    creado_en          TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  -- Variantes de un producto: mismo producto "base" (ej. "Fragancia Vainilla"
  -- o "Pabilo de madera"), pero con distintos gramajes/metrajes/presentaciones,
  -- cada una con SU PROPIO precio, precio al por mayor y stock. Si un producto
  -- no tiene variantes, se sigue vendiendo con productos.precio/stock como
  -- siempre (esto es 100% opcional, no rompe nada existente).
  CREATE TABLE IF NOT EXISTS producto_variantes (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    producto_id        INTEGER NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    nombre             TEXT NOT NULL,              -- "30gr", "100gr", "5 metros"...
    precio             INTEGER NOT NULL,
    precio_mayorista   INTEGER,
    cantidad_mayorista INTEGER,
    stock              INTEGER NOT NULL DEFAULT 0,
    codigo_barras      TEXT UNIQUE,
    orden              INTEGER NOT NULL DEFAULT 0,
    activo             INTEGER NOT NULL DEFAULT 1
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
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha                   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    total                   INTEGER NOT NULL,
    metodo_pago             TEXT NOT NULL CHECK (metodo_pago IN ('mercadopago','efectivo_transferencia')),
    tipo                    TEXT NOT NULL CHECK (tipo IN ('online','fisica')),
    canal                   TEXT NOT NULL CHECK (canal IN ('store','admin')),
    departamento            TEXT CHECK (departamento IN ('decoarte','candeleria')), -- obligatorio en ventas físicas; NULL en online (catálogo mixto)
    vendedor_id             INTEGER REFERENCES usuarios(id),
    cierre_id               INTEGER REFERENCES cierres_caja(id), -- NULL = todavía no incluida en un cierre de caja
    cliente_id              INTEGER REFERENCES clientes(id),     -- NULL = compra como invitado, sin puntos
    codigo_descuento_id     INTEGER REFERENCES codigos_descuento(id),
    descuento_codigo_monto  INTEGER NOT NULL DEFAULT 0,
    metodo_entrega          TEXT CHECK (metodo_entrega IN ('retiro','despacho')),
    nombre_contacto         TEXT DEFAULT '',
    direccion_entrega       TEXT DEFAULT '',
    comuna_entrega          TEXT DEFAULT '',
    telefono_contacto       TEXT DEFAULT '',
    estado                  TEXT NOT NULL DEFAULT 'pagada' CHECK (estado IN ('pagada','anulada')),
    estado_pago             TEXT NOT NULL DEFAULT 'confirmado' -- 'confirmado' | 'pendiente_transferencia' | 'rechazado' (sin CHECK: se valida en la app, ver lib/ventas.js)
  );

  CREATE TABLE IF NOT EXISTS venta_items (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    venta_id          INTEGER NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
    producto_id       INTEGER NOT NULL REFERENCES productos(id),
    variante_id       INTEGER REFERENCES producto_variantes(id), -- NULL si el producto no tiene variantes
    variante_nombre   TEXT DEFAULT '',           -- copia histórica de la variante vendida (ej. "100gr")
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
migrarColumna('ventas', 'departamento', 'TEXT');
migrarColumna('ventas', 'cierre_id', 'INTEGER REFERENCES cierres_caja(id)');
migrarColumna('ventas', 'cliente_id', 'INTEGER REFERENCES clientes(id)');
migrarColumna('ventas', 'codigo_descuento_id', 'INTEGER REFERENCES codigos_descuento(id)');
migrarColumna('ventas', 'descuento_codigo_monto', 'INTEGER NOT NULL DEFAULT 0');
migrarColumna('ventas', 'metodo_entrega', 'TEXT');
migrarColumna('ventas', 'nombre_contacto', "TEXT DEFAULT ''");
migrarColumna('ventas', 'direccion_entrega', "TEXT DEFAULT ''");
migrarColumna('ventas', 'comuna_entrega', "TEXT DEFAULT ''");
migrarColumna('ventas', 'telefono_contacto', "TEXT DEFAULT ''");
migrarColumna('venta_items', 'aroma', "TEXT DEFAULT ''");
migrarColumna('venta_items', 'descuento_unitario', 'INTEGER NOT NULL DEFAULT 0');
migrarColumna('venta_items', 'descuento_motivo', "TEXT DEFAULT ''");
migrarColumna('clientes', 'fecha_nacimiento_dia', 'INTEGER');
migrarColumna('clientes', 'fecha_nacimiento_mes', 'INTEGER');
migrarColumna('ventas', 'estado_pago', "TEXT NOT NULL DEFAULT 'confirmado'");
migrarColumna('usuarios', 'activo', 'INTEGER NOT NULL DEFAULT 1');
migrarColumna('productos', 'precio_mayorista', 'INTEGER');
migrarColumna('productos', 'cantidad_mayorista', 'INTEGER');
migrarColumna('venta_items', 'variante_id', 'INTEGER REFERENCES producto_variantes(id)');
migrarColumna('venta_items', 'variante_nombre', "TEXT DEFAULT ''");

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
  CREATE INDEX IF NOT EXISTS idx_ventas_cliente ON ventas(cliente_id);
  CREATE INDEX IF NOT EXISTS idx_clientes_rut ON clientes(rut);
  CREATE INDEX IF NOT EXISTS idx_direcciones_cliente ON direcciones_cliente(cliente_id);
  CREATE INDEX IF NOT EXISTS idx_variantes_producto ON producto_variantes(producto_id);
`);

// ---------------------------------------------------------------------------
// SEED (sólo si la tabla productos está vacía, para no duplicar datos en cada
// reinicio del servidor)
// ---------------------------------------------------------------------------
const yaHayProductos = db.prepare('SELECT COUNT(*) AS n FROM productos').get().n > 0;

if (!yaHayProductos) {
  const insertUsuario = db.prepare(`
    INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES (?, ?, ?, ?)
  `);
  const insertProducto = db.prepare(`
    INSERT INTO productos (codigo_barras, nombre, descripcion, precio, stock, categoria, departamento, aroma, descuento_frasco, imagen_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertEtiqueta = db.prepare('INSERT INTO etiquetas (nombre, tipo) VALUES (?, ?)');
  const vincularEtiqueta = db.prepare('INSERT OR IGNORE INTO producto_etiquetas (producto_id, etiqueta_id) VALUES (?, ?)');

  const seedTx = db.transaction(() => {
    // Usuarios de prueba (equipo Mar y Ola) — CAMBIAR ESTAS CONTRASEÑAS antes
    // de usar el sistema con clientes reales.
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
      // Talleres en 3 niveles — mismo producto "tipo", nivel indicado en el nombre.
      ['7801234600066', 'Taller Sábado — Nivel Básico', 'Primer acercamiento a la candelería: fundamentos, materiales y tu primera vela.', 17990, 8, 'Talleres', 'candeleria', '', 0],
      ['7801234600073', 'Taller Sábado — Nivel Intermedio', 'Para quienes ya vertieron su primera vela: nuevas técnicas y mayor personalización.', 21990, 8, 'Talleres', 'candeleria', '', 0],
      ['7801234600090', 'Taller Sábado — Nivel Avanzado', 'Técnicas más elaboradas para llevar tus creaciones al siguiente nivel.', 25990, 6, 'Talleres', 'candeleria', '', 0],
    ];

    for (const p of [...decoarte, ...candeleria]) insertProducto.run(...p, '');

    // --- Etiquetas: las categorías de la tienda (recuadros del wireframe) -----
    const materiales = ['Palma', 'Soya', 'Ceras', 'Aromas'];
    const colecciones = ['Cursos', 'Todas las Velas', 'Pet Lover', 'Tentaciones', 'Hora del Brindis', 'Ecológicas', 'Deluxe', 'Figuras'];
    const idsEtiqueta = {};
    for (const nombre of materiales) idsEtiqueta[nombre] = insertEtiqueta.run(nombre, 'material').lastInsertRowid;
    for (const nombre of colecciones) idsEtiqueta[nombre] = insertEtiqueta.run(nombre, 'coleccion').lastInsertRowid;

    // Enlaces de ejemplo, sólo para que las categorías no aparezcan vacías en
    // la primera prueba — ajústalos libremente desde "Productos" en el admin.
    const idPorNombre = (nombre) => db.prepare('SELECT id FROM productos WHERE nombre = ?').get(nombre)?.id;
    const enlazar = (nombreProducto, ...nombresEtiqueta) => {
      const pid = idPorNombre(nombreProducto);
      if (!pid) return;
      for (const et of nombresEtiqueta) if (idsEtiqueta[et]) vincularEtiqueta.run(pid, idsEtiqueta[et]);
    };
    enlazar('Vela Cupcake Vainilla', 'Tentaciones', 'Todas las Velas');
    enlazar('Vela Torta de Frutilla', 'Tentaciones', 'Todas las Velas');
    enlazar('Vela Macaron Trío', 'Tentaciones', 'Todas las Velas');
    enlazar('Vela Cera de Palma — Vainilla', 'Ecológicas', 'Palma', 'Todas las Velas');
    enlazar('Vela Cera de Palma — Sándalo', 'Ecológicas', 'Palma', 'Todas las Velas');
    enlazar('Vela Cera de Palma — Flor de Naranjo', 'Ecológicas', 'Palma', 'Todas las Velas');
    enlazar('Vela Escultural Ola', 'Deluxe', 'Todas las Velas');
    enlazar('Cera de Soya 1kg', 'Soya');
    enlazar('Taller Sábado — Nivel Básico', 'Cursos');
    enlazar('Taller Sábado — Nivel Intermedio', 'Cursos');
    enlazar('Taller Sábado — Nivel Avanzado', 'Cursos');

    // Código de descuento de ejemplo, para probar el flujo de checkout/POS.
    db.prepare(`
      INSERT INTO codigos_descuento (codigo, tipo, valor, usos_maximos, activo)
      VALUES ('BIENVENIDA10', 'porcentaje', 10, NULL, 1)
    `).run();
  });

  seedTx();
  console.log('✔ Base de datos inicializada con datos de prueba (usuarios, productos, etiquetas).');
}

module.exports = { db };
