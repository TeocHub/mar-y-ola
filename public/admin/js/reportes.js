// public/admin/js/reportes.js
// -----------------------------------------------------------------------------
// Calcula los rangos de fecha de cada preset de período en el navegador
// (semana/mes/temporada/semestre/año) y se los pasa a /api/admin/reportes/*.
// Todo el cálculo de calendario vive aquí, en un solo lugar.
// -----------------------------------------------------------------------------

const clp = (n) => `$${Number(n).toLocaleString('es-CL')}`;
const fmt = (d) => d.toISOString().slice(0, 10); // YYYY-MM-DD

function inicioSemana(base) {
  const d = new Date(base);
  const dia = d.getDay(); // 0=domingo
  const diff = dia === 0 ? -6 : 1 - dia; // lleva al lunes
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function rangoPeriodo(preset) {
  const hoy = new Date();
  let desde, hasta;

  switch (preset) {
    case 'semana': {
      desde = inicioSemana(hoy);
      hasta = new Date(desde); hasta.setDate(hasta.getDate() + 6);
      break;
    }
    case 'mes': {
      desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
      hasta = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0);
      break;
    }
    case 'temporada': {
      // Aproximación por meses de calendario (Chile, hemisferio sur):
      // Verano: Dic-Feb · Otoño: Mar-May · Invierno: Jun-Ago · Primavera: Sep-Nov
      const mes = hoy.getMonth(); // 0-11
      const temporadas = [
        { meses: [11, 0, 1], inicioMes: 11 },  // verano (dic cae en el año anterior)
        { meses: [2, 3, 4], inicioMes: 2 },    // otoño
        { meses: [5, 6, 7], inicioMes: 5 },    // invierno
        { meses: [8, 9, 10], inicioMes: 8 },   // primavera
      ];
      const actual = temporadas.find((t) => t.meses.includes(mes));
      const anio = mes === 11 ? hoy.getFullYear() : (actual.inicioMes === 11 ? hoy.getFullYear() - 1 : hoy.getFullYear());
      desde = new Date(anio, actual.inicioMes, 1);
      hasta = new Date(anio, actual.inicioMes + 3, 0);
      break;
    }
    case 'semestre': {
      const inicioMes = hoy.getMonth() < 6 ? 0 : 6;
      desde = new Date(hoy.getFullYear(), inicioMes, 1);
      hasta = new Date(hoy.getFullYear(), inicioMes + 6, 0);
      break;
    }
    case 'anio': {
      desde = new Date(hoy.getFullYear(), 0, 1);
      hasta = new Date(hoy.getFullYear(), 11, 31);
      break;
    }
    default:
      return null;
  }
  return { desde: fmt(desde), hasta: fmt(hasta) };
}

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------
const chips = document.querySelectorAll('#periodoChips .chip');
const rangoPersonalizado = document.getElementById('rangoPersonalizado');
const fDesde = document.getElementById('fDesde');
const fHasta = document.getElementById('fHasta');
const fDepartamento = document.getElementById('fDepartamento');
const fAgrupar = document.getElementById('fAgrupar');
const rangoTexto = document.getElementById('rangoTexto');

let periodoActivo = 'semana';

chips.forEach((chip) => {
  chip.addEventListener('click', () => {
    chips.forEach((c) => c.classList.remove('is-active'));
    chip.classList.add('is-active');
    periodoActivo = chip.dataset.periodo;
    rangoPersonalizado.hidden = periodoActivo !== 'personalizado';
    if (periodoActivo !== 'personalizado') cargarReportes();
  });
});
[fDesde, fHasta].forEach((el) => el.addEventListener('change', () => { if (periodoActivo === 'personalizado') cargarReportes(); }));
[fDepartamento, fAgrupar].forEach((el) => el.addEventListener('change', cargarReportes));

function obtenerRango() {
  if (periodoActivo === 'personalizado') {
    if (!fDesde.value || !fHasta.value) return null;
    return { desde: fDesde.value, hasta: fHasta.value };
  }
  return rangoPeriodo(periodoActivo);
}

// ---------------------------------------------------------------------------
// Carga y render
// ---------------------------------------------------------------------------
async function cargarReportes() {
  const rango = obtenerRango();
  if (!rango) return;

  rangoTexto.textContent = `Del ${rango.desde} al ${rango.hasta}`;
  const departamento = fDepartamento.value;
  const agrupar_por = fAgrupar.value;

  document.getElementById('rankingTitulo').textContent = agrupar_por === 'aroma' ? 'Ranking de aromas' : 'Ranking de productos';
  mostrarErrorReportes('');
  // Feedback inmediato: así se nota al toque si el clic se registró, aunque
  // la respuesta del servidor tarde o falle.
  document.getElementById('rankingBody').innerHTML = '<tr><td colspan="6">Cargando…</td></tr>';
  document.getElementById('tendenciaBody').innerHTML = '<tr><td colspan="3">Cargando…</td></tr>';

  try {
    const [resRanking, resTendencia] = await Promise.all([
      fetch(`/api/admin/reportes/ranking?desde=${rango.desde}&hasta=${rango.hasta}&departamento=${departamento}&agrupar_por=${agrupar_por}`),
      fetch(`/api/admin/reportes/tendencia?desde=${rango.desde}&hasta=${rango.hasta}&departamento=${departamento}&agrupacion=mes`),
    ]);

    const ranking = await resRanking.json();
    const tendencia = await resTendencia.json();

    if (!resRanking.ok || !resTendencia.ok) {
      const error = (ranking && ranking.error) || (tendencia && tendencia.error) || 'Ocurrió un error al pedir el reporte.';
      throw new Error(error);
    }

    pintarRanking(ranking);
    pintarTendencia(tendencia);
  } catch (err) {
    console.error('[reportes] error al cargar:', err);
    mostrarErrorReportes(err.message || 'No se pudo cargar el reporte. Revisa la consola del navegador (F12) para más detalle.');
  }
}

function mostrarErrorReportes(mensaje) {
  let banner = document.getElementById('reportesError');
  if (!mensaje) {
    if (banner) banner.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement('p');
    banner.id = 'reportesError';
    banner.className = 'reportes-error';
    rangoTexto.insertAdjacentElement('afterend', banner);
  }
  banner.textContent = mensaje;
}

function pintarRanking(filas) {
  const body = document.getElementById('rankingBody');
  body.innerHTML = filas.length
    ? filas.map((f, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${f.etiqueta}</td>
          <td>${f.departamento === 'decoarte' ? 'Decoarte' : 'Candelería'}</td>
          <td><strong>${f.unidades_vendidas}</strong></td>
          <td>${f.cantidad_boletas}</td>
          <td>${clp(f.total_vendido)}</td>
        </tr>`).join('')
    : '<tr><td colspan="6">No hay ventas registradas en este período.</td></tr>';
}

function pintarTendencia(filas) {
  const body = document.getElementById('tendenciaBody');
  body.innerHTML = filas.length
    ? filas.map((f) => `
        <tr>
          <td>${f.periodo}</td>
          <td>${f.unidades_vendidas}</td>
          <td>${clp(f.total_vendido)}</td>
        </tr>`).join('')
    : '<tr><td colspan="3">No hay ventas registradas en este período.</td></tr>';
}

cargarReportes();
