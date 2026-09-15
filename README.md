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
- 3 usuarios (`Mariola Ramírez`, `Carla Ramírez`, `Vendedor Atelier`)
- ~16 productos de prueba repartidos entre Decoarte y Candelería, incluida la
  categoría **"Velas de Postre"**
- Las tablas `ventas` y `venta_items` (vacías hasta la primera venta)

Si quieres reiniciar los datos desde cero, borra el archivo
`data/maryola.db` y vuelve a iniciar el servidor.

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
   en efectivo/transferencia.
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

- **Por línea, en el POS**: cualquier producto admite un descuento manual por
  unidad al momento de la venta (campo numérico en el carrito).
- **Preset "trae su frasco"**: cada producto puede tener configurado un
  `descuento_frasco` (por ejemplo, $3.900 en una vela de $13.900). Cuando
  está configurado, aparece un botón de un clic en el carrito del POS. En la
  tienda online se muestra como aviso informativo ("Trae tu frasco y paga
  $X en tienda") — el descuento en sí sólo se aplica en el POS físico,
  porque requiere verificar el frasco en persona.
- Cada línea de venta guarda el monto descontado y el motivo, así los
  reportes reflejan el precio real cobrado, no el de lista.

> Esto cubre el caso que describiste (colecciones con varios aromas y
> descuento por envase propio). Un sistema más amplio de **códigos de
> descuento/cupones** (con vigencia, usos máximos, etc.) es un paso más —
> quedó fuera de este alcance para no sobre-construir algo que quizás no
> necesites todavía; avísame si lo quieres y lo agregamos.

## 8. Reportes y proyecciones

En **Reportes** eliges un período (semana actual, mes actual, temporada,
semestre, año, o un rango personalizado) y un departamento, y ves:
- Ranking de productos **o de aromas** por unidades vendidas y total, para
  decidir qué reponer o priorizar.
- Tendencia mes a mes del período elegido.

Las "temporadas" se calculan por meses de calendario para el hemisferio sur
(verano: dic-feb, otoño: mar-may, invierno: jun-ago, primavera: sep-nov) —
si prefieres otro criterio, se ajusta fácil en `public/admin/js/reportes.js`
(función `rangoPeriodo`).

## 9. Migración a producción (IONOS + subdominios reales)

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

## 10. Lector de código de barras

`public/admin/js/scanner.js` deja listo un input oculto que detecta ráfagas
de tecleo típicas de un lector de mano (que actúa como teclado). Al escanear
un código válido llama a `window.onCodigoEscaneado(codigo)`, que busca el
producto vía `GET /api/productos/codigo/:codigo` y lo agrega al carrito (si
pertenece al departamento activo del POS). Si en el futuro usas una
cámara/app de escaneo, sólo necesitas llamar a esa misma función.

## 11. Pendientes conocidos (a definir contigo)

- **Autenticación real**: hoy el selector de vendedor en `admin/index.html`
  es sólo identificación para la boleta, no login con contraseña. La tabla
  `usuarios` ya tiene `password_hash` lista para conectar un login real.
- **Pasarela de pago real**: tanto la tienda como el POS *simulan* la
  aprobación del pago. Integrar el SDK/webhook real de Mercado Pago o Webpay
  reemplaza sólo el bloque marcado como "simulación" en
  `routes/api.routes.js` y `public/store/js/store.js`.
- **Fotografías de producto**: los campos `imagen_url` están listos; hoy
  muestran un placeholder "Foto próximamente" cuando están vacíos.
- **Códigos de descuento/cupones**: hoy el descuento es manual por línea o
  el preset "trae su frasco" por producto. Un sistema de códigos con
  vigencia y usos máximos es una extensión posible más adelante.
