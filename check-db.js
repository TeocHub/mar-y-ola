const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Usamos la librería nativa de Node.js. Al venir integrada, NUNCA dará error de módulo faltante.
const crypto = require('crypto'); 

const DB_DIR = path.join('/app', 'data');
const DB_PATH = path.join(DB_DIR, 'maryola.db'); 

console.log('--- Intentando conectar a la base de datos en:', DB_PATH);

try {
    if (!fs.existsSync(DB_PATH)) {
        console.log(`❌ El archivo no existe en la ruta especificada.`);
        console.log(`Contenido actual de la carpeta ${DB_DIR}:`, fs.readdirSync(DB_DIR));
        process.exit(1);
    }

    const db = new Database(DB_PATH, { fileMustExist: true });
    console.log('✅ ¡Conexión exitosa al Volume!');
    
    // =========================================================================
    // CONFIGURACIÓN DE LOS 3 USUARIOS A MODIFICAR
    // Reemplaza los correos y las contraseñas por los valores que necesites:
    // =========================================================================
    const usuariosAActualizar = [
        { email: 'mramirez@aghoteleria.cl', nuevaPassword: 'Tati2026' },
        { email: 'test@test.test', nuevaPassword: 'Aquilitos2026' },
        { email: 'test1@test.test', nuevaPassword: 'BotaItalia' }
    ];
    // =========================================================================

    console.log(`\n[Procesando] Iniciando actualización automática de ${usuariosAActualizar.length} usuarios con SHA256...`);

    const updateStmt = db.prepare('UPDATE Usuarios SET password_hash = ? WHERE email = ?');

    for (const usuario of usuariosAActualizar) {
        console.log(`\n-> Procesando: ${usuario.email}`);
        
        // Generamos el hash SHA256 puro en formato hexadecimal (letras y números al azar)
        const nuevoHash = crypto.createHash('sha256').update(usuario.nuevaPassword).digest('hex');
        
        const resultado = updateStmt.run(nuevoHash, usuario.email);

        if (resultado.changes > 0) {
            console.log(`   🎉 ¡ÉXITO! Contraseña actualizada.`);
            console.log(`   Nueva clave plano: [ ${usuario.nuevaPassword} ]`);
            console.log(`   Hash guardado (hex):  ${nuevoHash}`);
        } else {
            console.log(`   ⚠️ ADVERTENCIA: No se encontró ningún usuario con el correo: ${usuario.email}`);
        }
    }

    console.log('\n=== ESTADO FINAL DE LOS USUARIOS ===');
    const usuariosFinales = db.prepare('SELECT id, nombre, email, rol FROM Usuarios').all();
    console.table(usuariosFinales);

    db.close();
    console.log('\n--- Conexión cerrada correctamente ---');

} catch (error) {
    console.error('\n❌ Error crítico:', error.message);
}
