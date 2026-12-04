# Mar y Ola · Taller

Herramienta de trabajo de Mar y Ola para **Candelería** y **Decoarte**:
cotizaciones en PDF y costeo de productos. Es un sitio **100 % estático**: no
hay servidor ni base de datos en internet.

| Página | Para qué |
|---|---|
| `index.html` | Inicio: accesos, últimas cotizaciones y cosas para revisar. |
| `cotizador.html` | Cotizaciones como Candelería o Decoarte, con fotos y anexo fotográfico. PDF A4 vertical. Historial. |
| `costeo.html` | Insumos, recetas, costo real por unidad, precio sugerido y mayorista según margen. |
| `datos.html` | Respaldo: descargar y recuperar todos los datos en un archivo. |

## Dónde quedan los datos

En el navegador del dispositivo que se usa (IndexedDB), fotos incluidas. Cada
tablet, teléfono o computador tiene los suyos. Para pasarlos a otro equipo o
protegerlos, se usa **Respaldo** (`datos.html`), que descarga un `.json` con
todo y lo puede recuperar.

Ojo: si se borran los datos del navegador o se usa modo incógnito, se pierde
lo que no esté respaldado.

## Publicar

Cualquier hosting estático sirve: se suben estos archivos tal cual, sin
compilar nada (GitHub Pages, Cloudflare Pages, Netlify…). Debe ser con
**https** para que funcione sin conexión y se pueda instalar como app
(«Agregar a pantalla de inicio»).

Para probar en local: `python3 -m http.server` y abrir http://localhost:8000.

## Cómo se calcula un precio

1. **Costo de cada insumo** por g / ml / unidad / cm = lo pagado ÷ lo
   comprado. Si la compra incluía IVA y está activo «Costear sin IVA», se le
   saca el 19 %. La merma lo encarece (10 % → ÷ 0,9).
2. **Costo por unidad** = (insumos de la tanda + minutos × valor hora) ÷
   unidades que rinde + otros costos por unidad.
3. **Precio sugerido** = costo ÷ (1 − margen), más IVA, redondeado hacia
   arriba. El margen es la parte del precio neto que queda como ganancia.

El cálculo está en `js/calc.js`.

## Estructura

```
index.html, cotizador.html, costeo.html, datos.html
css/app.css
js/store.js     guardado local (IndexedDB) y respaldo
js/app.js       barra superior y utilidades
js/calc.js      costeo
js/vendor/      jsPDF y jsPDF-AutoTable (copiados, para funcionar sin conexión)
sw.js, manifest.json, img/
```
