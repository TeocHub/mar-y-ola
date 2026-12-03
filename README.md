# Mar y Ola · herramienta interna

Herramienta de trabajo para las dueñas de Mar y Ola: **cotizaciones en PDF** y
**costeo de productos**, para Candelería y Decoarte. Ya no incluye tienda web,
POS ni caja (las ventas se manejan con otra herramienta).

| Página | Para qué |
|---|---|
| `/` Inicio | Accesos rápidos, últimas cotizaciones y productos para revisar (bajo su margen, insumos sin precio o con precio viejo). |
| `/cotizador.html` | Cotizaciones como Candelería o Decoarte, con fotos y anexo fotográfico. Descarga en PDF A4 vertical. Historial compartido. |
| `/costeo.html` | Insumos (lo que se compra), recetas de productos, costo real por unidad, precio sugerido y mayorista según margen. |
| `/cuentas.html` | Cuentas con acceso y respaldo de la base de datos. |

Todas las cuentas tienen acceso completo.

## Cómo se calcula un precio

1. **Costo de cada insumo** por gramo / ml / unidad / cm = lo que pagaste ÷ lo
   que compraste. Si la compra incluía IVA y en Ajustes está «Costear sin IVA»,
   se le saca el 19 %. La merma lo encarece (10 % de merma → ÷ 0,9).
2. **Costo por unidad** = (insumos de la tanda + minutos × valor hora) ÷
   unidades que rinde la tanda + otros costos por unidad.
3. **Precio sugerido** = costo ÷ (1 − margen), más IVA, redondeado hacia
   arriba. El margen es la parte del precio neto que queda como ganancia.
4. Si se fija un precio a mano, se muestra el margen real que deja.

El cálculo vive en `public/js/calc.js` y lo usan Costeo, Inicio y el Cotizador.

## Correr en local

```bash
npm install
npm start          # http://localhost:3000
```

La base queda en `data/taller.db`. Si no hay ninguna cuenta, `/login.html`
ofrece crear la primera.

## Producción (Railway)

- Volumen persistente en `/app/data` (o la ruta de `PRODUCTION_DATA_DIR`).
- Define `SESSION_SECRET` con un valor propio.
- La primera vez que arranca, si en el volumen está la antigua `maryola.db`,
  copia desde ahí las cuentas con rol admin (las dueñas), con su misma
  contraseña. La base antigua no se modifica.

## Estructura

```
server.js                  servidor y protección de páginas
database.js                esquema de taller.db e importación de cuentas
lib/auth.js, lib/ajustes.js
routes/auth.routes.js      ingreso, primera cuenta, cuentas
routes/cotizaciones.routes.js
routes/costeo.routes.js
public/                    páginas, css/app.css, js/app.js, js/calc.js
```
