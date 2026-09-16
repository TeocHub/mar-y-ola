const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// 1. Usa la ruta exacta que te dio el comando 'find'
// Si tu volumen se monta en /app/data, usa esta estructura:
const DB_DIR = path.join('/app', 'data');
const DB_PATH = path.join(DB_DIR, 'maryola.db'); // Asegúrate de poner el nombre real de tu archivo

console.log('--- Intentando conectar a:', DB_PATH);

try {
    // Verificación previa de seguridad
    if (!fs.existsSync(DB_PATH)) {
        console.log(`❌ El archivo no existe en esa ruta.`);
        console.log(`Contenido actual de ${DB_DIR}:`, fs.readdirSync(DB_DIR));
        process.exit(1);
    }

    // Si existe, intentamos abrirlo
    const db = new Database(DB_PATH, { fileMustExist: true });
    console.log('✅ ¡Conexión exitosa al Volume!');
    
    // Tu consulta de usuarios aquí...
    const usuarios = db.prepare('SELECT id, username, email FROM usuarios').all();
    console.table(usuarios);

    db.close();
} catch (error) {
    console.error('❌ Error crítico de SQLite:', error.message);
}
