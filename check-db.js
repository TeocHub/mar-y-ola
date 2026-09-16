const Database = require('better-sqlite3');
const path = require('path');

// ¡IMPORTANTE! Asegúrate de que esta ruta coincida con el montaje de tu Volume en Railway
// Si tu volumen está montado en /app/data, la ruta debe ser '/app/data/base_de_datos.db'
const DB_PATH = path.join('/app', 'data', 'base_de_datos.db'); 

console.log('--- Intentando conectar a la base de datos en:', DB_PATH);

try {
    const db = new Database(DB_PATH, { fileMustExist: true });
    
    // --- ACCIÓN 1: LEER LOS USUARIOS ACTUALES ---
    console.log('\n=== LISTA DE USUARIOS EN LA BASE DE DATOS ===');
    const usuarios = db.prepare('SELECT id, username, email FROM usuarios').all(); // Ajusta los campos si se llaman distinto
    console.table(usuarios);

    // --- ACCIÓN 2: MODIFICAR / SOLUCIONAR (Descomenta lo que necesites) ---
    
    // Ejemplo A: Si quieres eliminar un usuario que está rompiendo algo
    /*
    const userIdAEliminar = 2;
    const deleteStmt = db.prepare('DELETE FROM usuarios WHERE id = ?');
    const infoDelete = deleteStmt.run(userIdAEliminar);
    console.log(`\n[OK] Usuario eliminado. Filas afectadas: ${infoDelete.changes}`);
    */

    // Ejemplo B: Si necesitas resetearle la contraseña o actualizar un dato a un usuario
    /*
    const updateStmt = db.prepare('UPDATE usuarios SET password = ? WHERE username = ?');
    const infoUpdate = updateStmt.run('nueva_contrasena_aqui', 'admin');
    console.log(`\n[OK] Usuario actualizado. Filas afectadas: ${infoUpdate.changes}`);
    */

    // Volvemos a listar para confirmar los cambios en la terminal de Railway
    /*
    console.log('\n=== LISTA ACTUALIZADA ===');
    const usuariosActualizados = db.prepare('SELECT id, username, email FROM usuarios').all();
    console.table(usuariosActualizados);
    */

    db.close();
    console.log('\n--- Conexión cerrada correctamente ---');

} catch (error) {
    console.error('❌ Error al acceder a la base de datos:', error.message);
}
