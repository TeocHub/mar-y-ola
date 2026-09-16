const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// 1. Ruta absoluta de tu Volume en Railway (Asegúrate de que coincida con tu archivo .db)
const DB_DIR = path.join('/app', 'data');
const DB_PATH = path.join(DB_DIR, 'maryola.db'); 

console.log('--- Intentando conectar a la base de datos en:', DB_PATH);

try {
    // Verificación previa de seguridad para confirmar que el archivo está ahí
    if (!fs.existsSync(DB_PATH)) {
        console.log(`❌ El archivo no existe en la ruta especificada.`);
        console.log(`Contenido actual de la carpeta ${DB_DIR}:`, fs.readdirSync(DB_DIR));
        process.exit(1);
    }

    // Abrimos la base de datos asegurando que use el archivo existente
    const db = new Database(DB_PATH, { fileMustExist: true });
    console.log('✅ ¡Conexión exitosa al Volume!');
    
    // --- ACCIÓN 1: LEER LOS USUARIOS ACTUALES ---
    console.log('\n=== LISTA DE USUARIOS EN LA BASE DE DATOS ===');
    // Usamos el nombre de la Tabla (Usuarios) y columnas exactas que confirmaste
    const usuarios = db.prepare('SELECT id, nombre, email, password_hash, rol FROM Usuarios').all();
    
    if (usuarios.length === 0) {
        console.log('⚠️ La tabla Usuarios existe, pero está completamente vacía.');
    } else {
        console.table(usuarios);
    }

    // --- ACCIÓN 2: MODIFICACIONES (Descomenta el bloque que necesites usar) ---
    
    /*
    // CASO A: Cambiar el rol de un usuario usando su email
    console.log('\n--- Ejecutando actualización de Rol... ---');
    const updateRol = db.prepare('UPDATE Usuarios SET rol = ? WHERE email = ?');
    const infoRol = updateRol.run('admin', 'ejemplo@correo.com'); // Cambia los valores aquí
    console.log(`[OK] Rol modificado. Filas afectadas: ${infoRol.changes}`);
    */

    /*
    // CASO B: Eliminar un usuario específico por su ID
    console.log('\n--- Ejecutando eliminación de Usuario... ---');
    const userIdAEliminar = 1; // Cambia el ID que quieras borrar
    const deleteStmt = db.prepare('DELETE FROM Usuarios WHERE id = ?');
    const infoDelete = deleteStmt.run(userIdAEliminar);
    console.log(`[OK] Usuario eliminado. Filas afectadas: ${infoDelete.changes}`);
    */

    /*
    // CASO C: Verificar la lista de nuevo tras hacer una modificación
    console.log('\n=== LISTA ACTUALIZADA DE USUARIOS ===');
    const usuariosActualizados = db.prepare('SELECT id, nombre, email, password_hash, rol FROM Usuarios').all();
    console.table(usuariosActualizados);
    */

    // Cerramos la conexión limpiamente
    db.close();
    console.log('\n--- Conexión cerrada correctamente ---');

} catch (error) {
    console.error('\n❌ Error crítico de SQLite:', error.message);
}
