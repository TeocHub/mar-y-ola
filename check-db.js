const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Recuerda que requiere tener 'bcrypt' o 'bcryptjs' en el proyecto
const bcrypt = require('bcrypt'); 

const DB_DIR = path.join('/app', 'data');
const DB_PATH = path.join(DB_DIR, 'maryola.db'); 

console.log('--- Intentando conectar a la base de datos en:', DB_PATH);

try {
    if (!fs.existsSync(DB_PATH)) {
        console.log(`❌ El archivo no existe en la ruta especificada.`);
        process.exit(1);
    }

    const db = new Database(DB_PATH, { fileMustExist: true });
    console.log('✅ ¡Conexión exitosa al Volume!');
    
    // =========================================================================
    // CONFIGURACIÓN DE LOS 3 USUARIOS A MODIFICAR
    // Cambia los correos y las contraseñas por los que tú quieras establecer:
    // =========================================================================
    const usuariosAActualizar = [
        { email: 'mramirez@aghoteleria.cl', nuevaPassword: 'Tati2026' },
        { email: 'test@test.test', nuevaPassword: 'Aquilitos2026' },
        { email: 'test1@test.test', nuevaPassword: 'BotaItalia' }
    ];
    const ROUNDS = 10; 
    // =========================================================================

    console.log(`\n[Procesando] Iniciando actualización automática de ${usuariosAActualizar.length} usuarios...`);

    // Preparamos la consulta SQL una sola vez por eficiencia
    const updateStmt = db.prepare('UPDATE Usuarios SET password_hash = ? WHERE email = ?');

    // Recorremos los usuarios uno por uno automáticamente
    for (const usuario of usuariosAActualizar) {
        console.log(`\n-> Procesando: ${usuario.email}`);
        
        // Generamos el hash único para esta contraseña
        const nuevoHash = bcrypt.hashSync(usuario.nuevaPassword, ROUNDS);
        
        // Ejecutamos la actualización en la base de datos
        const resultado = updateStmt.run(nuevoHash, usuario.email);

        if (resultado.changes > 0) {
            console.log(`   🎉 ¡ÉXITO! Contraseña actualizada. Nueva clave: [ ${usuario.nuevaPassword} ]`);
        } else {
            console.log(`   ⚠️ ADVERTENCIA: No se encontró ningún usuario con el correo: ${usuario.email}`);
        }
    }

    // Listamos el estado final para confirmar que todo quedó en orden
    console.log('\n=== ESTADO ACTUAL DE LOS USUARIOS ===');
    const usuariosFinales = db.prepare('SELECT id, nombre, email, rol FROM Usuarios').all();
    console.table(usuariosFinales);

    db.close();
    console.log('\n--- Conexión cerrada correctamente ---');

} catch (error) {
    console.error('\n❌ Error crítico:', error.message);
}
