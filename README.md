# Mar y Ola — Sistema Web + POS en tiempo real

Sistema Node.js/Express/Socket.io con base de datos SQLite que sirve tres
entornos desde un único servidor:

| Entorno | Propósito | Carpeta |
|---|---|---|
| `maryola.cl` | Landing corporativa pública | `public/main/` |
| `store.maryola.cl` | Tienda online de clientes | `public/store/` |
| `admin.maryola.cl` | POS físico + panel del dueño | `public/admin/` |

Los tres comparten la misma base SQLite (`data/maryola.db`) y el mismo bus de
eventos Socket.io, así que una venta en el POS físico descuenta stock que se
ve al instante en la tienda online, y cualquier venta (online o física)
actualiza el panel del dueño en tiempo real.

## 1. Instalación (en el servidor Lubuntu)

Requiere Node.js 18 o superior.

```bash
cd mar-y-ola
npm install
npm start
```

Verás en consola las URLs disponibles. Por defecto el servidor queda en el
puerto 3000.

> **Nota sobre la instalación de dependencias:** este proyecto fue generado y
> revisado por sintaxis en un entorno sin acceso a internet, por lo que
> `npm install` no pudo ejecutarse aquí. Todo el código fue verificado con
> `node --check` (sin errores de sintaxis), pero **debes correr `npm install`
> y probar el flujo completo tú mismo** antes de usarlo en producción, por si
> alguna versión de `better-sqlite3` requiere herramientas de compilación
> (`build-essential python3`) en tu Lubuntu — instálalas con:
> `sudo apt install build-essential python3` si `npm install` falla al
> compilar el módulo nativo.

## 2. Probar los tres entornos en local

### Opción A — subdominios reales simulados (recomendado)

Edita `/etc/hosts` (con `sudo nano /etc/hosts`) y agrega:

```
127.0.0.1  maryola.test store.maryola.test admin.maryola.test
```

> Usa `.test` (reservado oficialmente para pruebas) y **no** `.local` — en
> Ubuntu/Lubuntu `.local` está reservado para mDNS/Bonjour y puede causar
> resoluciones raras. Tampoco uses tu dominio real (`maryola.cl`) para esto.

Luego visita, escribiendo la URL completa con `http://`:
- http://maryola.test:3000/
- http://store.maryola.test:3000/
- http://admin.maryola.test:3000/

El middleware `middleware/subdomain.js` detecta el prefijo del hostname
(`store.` / `admin.`) exactamente como lo hará en producción con los
subdominios reales.

> **Si el navegador muestra un error de "conexión segura" o
> `SSL_ERROR_RX_RECORD_TOO_LONG`:** el servidor sólo habla HTTP, sin
> certificado. Eso pasa cuando el navegador intenta HTTPS igual — revisa que
> la barra de direcciones diga `http://` (no `https://`) y, si usas
> LibreWolf/Firefox, desactiva "Modo HTTPS únicamente" en
> `about:preferences#privacy` para este sitio.

### Opción B — rutas de fallback (sin tocar /etc/hosts)

- http://localhost:3000/ → landing
- http://localhost:3000/store/ → tienda
- http://localhost:3000/admin/ → administración

Útil para pruebas rápidas; el mismo middleware entiende ambos modos sin
cambiar nada en el código de las páginas.

## 3. Usuarios y datos de prueba

Al iniciar por primera vez, `database.js` crea automáticamente:
- 3 usuarios del equipo (`Mariola Ramírez`, `Carla Ramírez`, `Vendedor
  Atelier` — ver credenciales de prueba en la sección 10)
- ~19 productos de prueba repartidos entre Decoarte y Candelería, incluida la
  categoría **"Velas de Postre"** y los 3 niveles de taller
- Las etiquetas de tu wireframe (Palma, Soya, Ceras, Aromas, Cursos, Todas
  las Velas, Pet Lover, Tentaciones, Hora del Brindis, Ecológicas, Deluxe,
  Figuras), con algunos productos ya enlazados de ejemplo
- Un código de descuento de prueba: `BIENVENIDA10` (10%)
- Las tablas `ventas`, `venta_items`, `clientes` y `puntos_movimientos`
  (vacías hasta la primera venta/registro)

Si quieres reiniciar los datos desde cero, borra el archivo
`data/maryola.db` (o el de tu Volume en Railway) y vuelve a iniciar el servidor.

## 4. Flujo de venta física (POS)

1. En `admin.maryola.cl`, selecciona el vendedor de turno **y el punto de
   venta** (Decoarte — Tienda / Candelería — Atelier) → **Abrir Punto de
   Venta**. El POS sólo muestra el catálogo de ese punto de venta, y cada
   venta queda etiquetada con ese departamento automáticamente.
2. Toca una categoría (celda grande) → toca los productos para agregarlos.
3. Ajusta cantidades con `+`/`−`. Si el producto tiene descuento por traer
   frasco propio configurado, aparece un botón "Trae su frasco (−$X)" junto
   a esa línea; también puedes escribir cualquier otro descuento manual por
   unidad en el campo de al lado.
4. Presiona **Cobrar**: se muestra el monto exacto (ya con descuentos
   aplicados) a digitar en la máquina Mercado Pago Point Smart 2, o a cobrar
   en efectivo/transferencia. Ahí mismo puedes buscar al socio por **RUT**
   (suma puntos a su cuenta) y aplicar un **código de descuento** si
   corresponde — ambos opcionales.
5. Sólo cuando el pago ya esté **recibido de verdad**, presiona **Confirmar
   pago recibido** — ahí recién se descuenta stock y se registra la venta.

## 5. Cuadre de caja independiente por departamento

En **Panel del dueño** (`dashboard.html`) hay dos tarjetas separadas: una
para Decoarte y otra para Candelería. Cada una muestra el total abierto
(sin cerrar todavía), desglosado por Mercado Pago vs. Efectivo/Transferencia,
con su propio botón **"Cerrar caja"**.

- Cerrar la caja de Decoarte sólo suma y marca las ventas físicas de
  Decoarte que aún no pertenecían a un cierre anterior; las de Candelería
  quedan intactas, y viceversa.
- Cada cierre queda guardado en la tabla `cierres_caja` con su fecha, total y
  desglose por método de pago — visible en el historial desplegable de cada
  tarjeta, para contrastar después con la app de Mercado Pago o la cartola
  de Banco Estado.
- Las ventas online (tienda) no entran en este cuadre físico — se ven aparte
  en los KPIs generales del panel, ya que su dinero se concilia distinto
  (pasarela de pago, no caja física).

## 6. Gestión de productos e inventario (sin tocar código)

Desde **Productos** puedes:
- Agregar un producto nuevo (nombre, departamento, categoría, aroma, precio,
  stock inicial, descuento por frasco propio, código de barras, imagen,
  descripción).
- Editar cualquier campo de un producto existente.
- Ajustar el stock directamente desde la tabla (escribe el número nuevo y
  presiona Tab/Enter — se guarda solo). Ideal para cargar tu inventario real
  por primera vez o hacer un recuento y corregir diferencias.
- Desactivar un producto (deja de aparecer en tienda/POS, pero sus ventas
  históricas se conservan) y reactivarlo cuando quieras.

Todos los cambios se reflejan al instante en la tienda online y en el POS
gracias a Socket.io — no hace falta recargar nada manualmente.

## 7. Descuentos

Dos mecanismos, para dos casos distintos:

- **Por línea, en el POS**: cualquier producto admite un descuento manual por
  unidad al momento de la venta (campo numérico en el carrito). El preset
  **"trae su frasco"** (`descuento_frasco` del producto, ej. $3.900 en una
  vela de $13.900) aparece como un botón de un clic junto a esa línea. En la
  tienda online se muestra sólo como aviso informativo ("Trae tu frasco y
  paga $X en tienda") — el descuento en sí sólo se aplica en el POS físico,
  porque requiere verificar el frasco en persona.
- **Códigos de descuento** (ej. `BIENVENIDA10`): se crean y desactivan desde
  **Descuentos** en el admin — porcentaje o monto fijo, con tope de usos y
  vigencia opcionales. El mismo código sirve tanto en la tienda online
  (paso de pago del checkout) como en el POS (campo junto al RUT del socio).
  Se valida y se "consume" (usos_actuales += 1) dentro de la misma
  transacción de la venta, así dos ventas simultáneas no pueden agotar un
  código de un solo uso por una condición de carrera.

Cada línea de venta guarda el monto descontado y el motivo, y cada venta
guarda el código usado y cuánto descontó — así los reportes reflejan el
precio real cobrado, no el de lista.

## 8. Sistema de puntos (socios)

- Un **cliente de la tienda** (tabla `clientes`, separada de `usuarios` del
  equipo) puede crear una cuenta desde el botón **"Mi cuenta"** en
  store.maryola.cl. Sólo clientes con cuenta acumulan puntos — las compras
  como invitado no suman.
- Regla actual (en `lib/puntos.js`, función `calcularPuntos`): **1 punto por
  cada $1.000 CLP** gastados, redondeado hacia abajo. Cambiar esa constante
  ajusta la tasa en todo el sistema (tienda y POS).
- En el POS, el vendedor puede escribir el **RUT** del socio antes de cobrar
  para sumarle puntos por una compra física (el RUT se guarda al crear la
  cuenta, opcionalmente).
- Cada movimiento de puntos queda en `puntos_movimientos` (positivo =
  ganados, negativo = canjeados) para tener historial completo.
- **Qué falta a propósito**: todavía no hay forma de *canjear* puntos por
  algo (según dijiste, "los beneficios se irán viendo poco a poco"). La base
  de datos ya está lista para eso — sólo falta definir la regla de canje y
  agregar el botón cuando la tengan decidida.

## 9. Cuentas de clientes y pedidos (para despacho y contacto)

- El checkout de la tienda ahora pasa por dos pasos: **entrega** (retiro en
  tienda o despacho con dirección/comuna/teléfono) y **pago** (código de
  descuento + método de pago), antes de confirmar — ya no es "llegar y
  pagar" directo.
- En **Clientes** (admin) hay dos tablas: los **pedidos** de la tienda
  online con su dirección de despacho y teléfono de contacto (para
  coordinar envío o escribirles), y los **socios registrados** con sus
  datos y puntos. Hay un botón para descargar el listado de socios en CSV.

## 10. Autenticación y seguridad

**Esto es importante si tu sistema ya está accesible desde internet
(Railway, Render, etc.):**

- `admin.maryola.cl` ahora exige inicio de sesión (`login.html`) para
  cualquier página — POS, panel del dueño, productos, clientes, descuentos,
  reportes — y para toda la API bajo `/api/admin/*`. Sin sesión válida, el
  servidor redirige al login (páginas) o responde 401 (API).
- Las contraseñas se guardan con **scrypt** (nativo de Node, sin
  dependencias externas) — reemplaza el hash sha256 simple de la versión
  anterior. Si ya tenías usuarios creados con el sistema viejo, sus
  contraseñas dejarán de funcionar: bórralos y créalos de nuevo, o pide y te
  paso un script de migración si prefieres no perder esos registros.
- **Contraseñas de prueba que vienen en el seed — CÁMBIALAS antes de usar
  el sistema en serio:**
  | Usuario | Correo | Contraseña |
  |---|---|---|
  | Mariola Ramírez (admin) | mariola@maryola.cl | `decoarte2026` |
  | Carla Ramírez (admin) | carla@maryola.cl | `candeleria2026` |
  | Vendedor Atelier (vendedor) | vendedor@maryola.cl | `atelier2026` |
- Define la variable de entorno **`SESSION_SECRET`** en Railway/Render con
  un valor propio y secreto (una cadena larga al azar) — si no la defines,
  el servidor usa un valor por defecto y te avisa por consola en producción.
- El rol `vendedor` puede operar el POS y ver el dashboard/productos; sólo
  el rol `admin` puede crear/editar códigos de descuento, exportar el CSV de
  clientes o descargar la base de datos completa.
- **Limitación conocida**: las sesiones se guardan en memoria
  (`express-session` con su store por defecto). Funciona bien para un solo
  servidor, pero se pierden todas las sesiones activas si el proceso se
  reinicia (cada redeploy en Railway, por ejemplo) — a nadie se le borran
  datos, sólo tendrían que volver a iniciar sesión. Si más adelante quieres
  que sobrevivan a reinicios, se puede guardar la sesión en la misma SQLite
  con el paquete `connect-sqlite3`.
- La tienda (`store.maryola.cl`) **no** exige login para navegar o comprar
  como invitado — el login ahí es opcional y sólo habilita los puntos.

## 11. Categorías reales de la tienda (etiquetas)

La `categoria` interna de cada producto (la que usa el POS para organizar
las celdas) es distinta de las categorías que verá el cliente en la tienda
(Pet Lover, Palma, Deluxe, etc.). Para eso existe un sistema de
**etiquetas**, independiente:

- Un producto puede tener **varias etiquetas a la vez** (ej. una vela puede
  ser "Ecológicas" + "Palma" + "Todas las Velas" al mismo tiempo).
- Se asignan desde **Productos** → al editar o crear un producto, marca las
  etiquetas que correspondan (checkboxes), o crea una etiqueta nueva ahí
  mismo si no existe todavía.
- El seed ya viene con las etiquetas de tu wireframe (`Palma`, `Soya`,
  `Ceras`, `Aromas` como material; `Cursos`, `Todas las Velas`, `Pet Lover`,
  `Tentaciones`, `Hora del Brindis`, `Ecológicas`, `Deluxe`, `Figuras` como
  colección) y algunos productos de ejemplo ya enlazados — ajústalo
  libremente.
- La API pública `GET /api/productos/etiqueta/:nombre` es la que va a usar
  el rediseño de la tienda (próximo paso) para pintar los recuadros de
  categoría y filtrar por ellos.

## 12. Exportar/respaldar la base de datos

Desde **Clientes** (o directamente en `/api/admin/sistema/exportar-db`) hay
un botón para descargar el archivo `.db` completo tal como está en ese
momento (sólo rol `admin`). Antes de generar la descarga, el servidor fuerza
un *checkpoint* del WAL para asegurarse de incluir los cambios más
recientes, no sólo lo que ya estaba escrito en el archivo principal.

## 13. Desplegado en Railway con disco persistente

Ya integré tu lógica de detección de entorno en `database.js`:
- En tu PC local, la base sigue viviendo en `./data/maryola.db`.
- En Railway (detecta `RAILWAY_ENVIRONMENT_NAME`) usa `/app/data/maryola.db`
  — la ruta de tu Volume persistente — para que los datos sobrevivan a cada
  redeploy.
- Si tu proveedor usa otra ruta de disco persistente, defínela con la
  variable de entorno `PRODUCTION_DATA_DIR` en vez de tocar el código.
- Si el Volume está vacío en el primer deploy pero el repo trae una
  `data/maryola.db` de referencia, se copia una sola vez automáticamente.

## 14. Reportes y proyecciones

En **Reportes** eliges un período (semana actual, mes actual, temporada,
semestre, año, o un rango personalizado) y un departamento, y ves:
- Ranking de productos **o de aromas** por unidades vendidas y total, para
  decidir qué reponer o priorizar.
- Tendencia mes a mes del período elegido.

Las "temporadas" se calculan por meses de calendario para el hemisferio sur
(verano: dic-feb, otoño: mar-may, invierno: jun-ago, primavera: sep-nov) —
si prefieres otro criterio, se ajusta fácil en `public/admin/js/reportes.js`
(función `rangoPeriodo`).

## 15. Migración a producción (IONOS + subdominios reales)

1. En el DNS de IONOS, crea registros A (o CNAME) para `maryola.cl`,
   `store.maryola.cl` y `admin.maryola.cl` apuntando al mismo servidor.
2. Ejecuta el proceso Node con un gestor como `pm2` y ponlo detrás de un
   proxy inverso (Nginx) con HTTPS (Let's Encrypt) para los tres subdominios.
3. Define la variable de entorno `COOKIE_DOMAIN=.maryola.cl` para que la
   cookie de sesión se comparta entre los tres subdominios reales.
4. Para migrar de SQLite a MySQL: todo el SQL en `database.js`,
   `lib/ventas.js` y `routes/api.routes.js` usa sintaxis estándar; sólo hace
   falta cambiar el driver (`better-sqlite3` → `mysql2`) y ajustar las
   funciones `datetime('now','localtime')` a su equivalente `NOW()`.
5. Restringe `cors: { origin: '*' }` en `server.js` a los tres dominios reales.

## 16. Lector de código de barras

`public/admin/js/scanner.js` deja listo un input oculto que detecta ráfagas
de tecleo típicas de un lector de mano (que actúa como teclado). Al escanear
un código válido llama a `window.onCodigoEscaneado(codigo)`, que busca el
producto vía `GET /api/productos/codigo/:codigo` y lo agrega al carrito (si
pertenece al departamento activo del POS). Si en el futuro usas una
cámara/app de escaneo, sólo necesitas llamar a esa misma función.

## 17. Pendientes conocidos (a definir contigo)

- **Rediseño visual — YA IMPLEMENTADO**: landing (`index.html`), `decoarte.html`
  y `candeleria.html` en `public/main/`, y el rebranding completo de
  `public/store/index.html` (recuadros de cera, destacados, categorías) según
  tus wireframes. Quedan marcados con `[Placeholder — ...]` los textos que
  todavía no están definidos (la frase de portada, la historia corta, textos
  de aromas/formato de cada colección, horarios, dirección exacta del
  Atelier) — búscalos con `grep -rn "Placeholder" public/main` para
  encontrarlos todos rápido y reemplazarlos cuando los tengan listos.
- **"Historia Mar y Ola"**: sección completa pendiente de definir contigo y
  la dueña antes de maquetarla (hoy la landing sólo tiene el resumen corto
  como placeholder, enlazando a nada todavía).
- **Fotos reales**: todos los `.foto-placeholder` (foto de la dueña,
  carrusel, cada colección de Decoarte, Ceras/Pabilos/Aromas de Candelería)
  están listos para reemplazarse por `<img>` reales apenas tengan el
  material fotográfico — el diseño y los tamaños ya están pensados para eso.
- **Nuevos endpoints públicos usados por el rebranding de la tienda**:
  `GET /api/productos/destacados` (más vendidos en 30 días, con respaldo a
  "más recientes" si la tienda es nueva) y `GET /api/productos/buscar?q=`
  (buscador del header).
- **Pasarela de pago real**: tanto la tienda como el POS *simulan* la
  aprobación del pago. Integrar el SDK/webhook real de Mercado Pago o Webpay
  reemplaza sólo el bloque marcado como "simulación" en
  `routes/api.routes.js` y `public/store/js/store.js`.
- **Canje de puntos**: la acumulación ya funciona; falta definir y construir
  qué se puede canjear.
- **Sesiones en memoria**: ver limitación conocida en la sección 10.
