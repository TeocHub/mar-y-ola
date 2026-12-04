// js/store.js
// -----------------------------------------------------------------------------
// Todo se guarda EN ESTE DISPOSITIVO, en el almacenamiento del navegador
// (IndexedDB), sin servidor. Aguanta fotos sin problema (cientos de MB).
//
// Para no reescribir las páginas, este archivo responde a las mismas rutas
// que tenía la versión con servidor (/api/costeo/..., /api/cotizaciones/...):
// MYO.api(ruta, opciones) llega acá y se resuelve localmente.
//
// Respaldo: exportar() arma un JSON con todo; importar(json) lo restaura.
// Sirve para pasar los datos a otro equipo o por si se borra el navegador.
// -----------------------------------------------------------------------------
(function () {
  const DB_NAME = 'maryola-taller';
  let dbp = null;

  function abrir() {
    if (dbp) return dbp;
    dbp = new Promise((ok, no) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error || new Error('Este navegador no permite guardar datos (¿modo incógnito?).'));
    });
    // Pide al navegador que no borre estos datos por falta de espacio.
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* opcional */ }
    return dbp;
  }

  async function tx(modo, fn) {
    const db = await abrir();
    return new Promise((ok, no) => {
      const t = db.transaction('kv', modo), s = t.objectStore('kv');
      let res;
      Promise.resolve(fn(s, (v) => { res = v; })).catch(no);
      t.oncomplete = () => ok(res);
      t.onerror = () => no(t.error);
      t.onabort = () => no(t.error || new Error('No se pudo guardar (¿sin espacio?).'));
    });
  }
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const get = (k) => tx('readonly', async (s, set) => set(await req(s.get(k))));
  const put = (k, v) => tx('readwrite', (s) => { s.put(v, k); });
  const del = (k) => tx('readwrite', (s) => { s.delete(k); });
  const keys = () => tx('readonly', async (s, set) => set(await req(s.getAllKeys())));

  // ---------------------------------------------------------------------------
  // Costeo
  // ---------------------------------------------------------------------------
  const AJ_DEF = { valor_hora: 5000, margen: 60, margen_mayorista: 45, redondeo: 100, costear_neto: true };
  const UNIDADES = ['g', 'ml', 'unidad', 'cm'];
  const ahora = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const txt = (v, max = 300) => String(v ?? '').trim().slice(0, max);
  const n = (v, def = 0) => { const x = Number(v); return Number.isFinite(x) ? x : def; };
  const opc = (v) => (v === null || v === undefined || v === '' ? null : n(v, null));

  async function costeo() {
    const c = (await get('costeo')) || {};
    return { ajustes: { ...AJ_DEF, ...(c.ajustes || {}) }, insumos: c.insumos || [], productos: c.productos || [], sig: c.sig || 1 };
  }
  const guardarCosteo = (c) => put('costeo', c);

  function limpiarInsumo(b) {
    const nombre = txt(b.nombre, 120);
    if (!nombre) throw new Error('El insumo necesita un nombre.');
    const cant = n(b.compra_cantidad);
    if (cant <= 0) throw new Error('La cantidad comprada debe ser mayor que cero.');
    return {
      nombre, categoria: txt(b.categoria, 60) || 'Otro', unidad: UNIDADES.includes(b.unidad) ? b.unidad : 'g',
      compra_cantidad: cant, compra_precio: Math.max(0, Math.round(n(b.compra_precio))),
      precio_con_iva: b.precio_con_iva === false || b.precio_con_iva === 0 ? 0 : 1,
      merma: Math.min(90, Math.max(0, n(b.merma))), proveedor: txt(b.proveedor, 120), notas: txt(b.notas, 1000),
    };
  }
  function limpiarProducto(b, insumos) {
    const nombre = txt(b.nombre, 160);
    if (!nombre) throw new Error('El producto necesita un nombre.');
    const ids = new Set(insumos.map((i) => i.id));
    return {
      nombre, departamento: b.departamento === 'decoarte' ? 'decoarte' : 'candeleria',
      categoria: txt(b.categoria, 80), descripcion: txt(b.descripcion, 2000),
      rendimiento: Math.max(1, n(b.rendimiento, 1)), minutos: Math.max(0, n(b.minutos)),
      otros_costos: Math.max(0, Math.round(n(b.otros_costos))),
      margen: opc(b.margen), margen_mayorista: opc(b.margen_mayorista),
      precio_fijado: opc(b.precio_fijado) === null ? null : Math.round(n(b.precio_fijado)),
      foto: typeof b.foto === 'string' && b.foto.startsWith('data:image/') ? b.foto : '',
      notas: txt(b.notas, 2000),
      items: (Array.isArray(b.items) ? b.items : [])
        .map((it) => ({ insumo_id: Number(it.insumo_id), cantidad: Math.max(0, n(it.cantidad)) }))
        .filter((it) => ids.has(it.insumo_id)),
    };
  }
  const usos = (c, id) => c.productos.filter((p) => p.items.some((it) => it.insumo_id === id));

  // ---------------------------------------------------------------------------
  // Cotizaciones: la lista (resumen) va en 'cot_list'; cada una completa,
  // con sus fotos, en 'cot_<id>'.
  // ---------------------------------------------------------------------------
  const NUM_INICIAL = 122; // la última hecha en Excel fue la N° 121
  async function cotList() { return (await get('cot_list')) || []; }
  async function siguiente() {
    const cfg = (await get('cot_cfg')) || {}, l = await cotList();
    const max = l.reduce((m, c) => Math.max(m, c.numero), 0);
    return Math.max(Number(cfg.inicio) || NUM_INICIAL, max + 1);
  }
  function resumen(datos) {
    const c = datos.c || {};
    return {
      departamento: datos.depto === 'decoarte' ? 'decoarte' : 'candeleria',
      cliente_empresa: String(c.emp || '').slice(0, 200), cliente_contacto: String(c.cont || '').slice(0, 200),
      total: Math.round(Number(datos.total) || 0),
    };
  }
  const autor = () => { try { return localStorage.getItem('myo_nombre') || ''; } catch (e) { return ''; } };

  // ---------------------------------------------------------------------------
  // Rutas
  // ---------------------------------------------------------------------------
  class E extends Error {}
  async function api(url, opt = {}) {
    const metodo = (opt.method || 'GET').toUpperCase();
    const body = opt.body ? JSON.parse(opt.body) : {};
    const u = new URL(url, 'http://x'), p = u.pathname.replace(/\/+$/, ''), m = p.match(/\/(\d+)$/), id = m ? Number(m[1]) : null;

    // ---- costeo ----
    if (p === '/api/costeo/todo') {
      const c = await costeo();
      const insumos = c.insumos.map((i) => ({ ...i, usos: usos(c, i.id).length }));
      return { ok: true, ajustes: c.ajustes, insumos, productos: c.productos };
    }
    if (p === '/api/costeo/ajustes' && metodo === 'PUT') {
      const c = await costeo(), a = c.ajustes;
      c.ajustes = {
        valor_hora: Math.max(0, Math.round(n(body.valor_hora, a.valor_hora))),
        margen: Math.min(95, Math.max(0, n(body.margen, a.margen))),
        margen_mayorista: Math.min(95, Math.max(0, n(body.margen_mayorista, a.margen_mayorista))),
        redondeo: [1, 10, 50, 100, 500, 1000].includes(Number(body.redondeo)) ? Number(body.redondeo) : a.redondeo,
        costear_neto: body.costear_neto === undefined ? a.costear_neto : Boolean(body.costear_neto),
      };
      await guardarCosteo(c); return { ok: true, ajustes: c.ajustes };
    }
    if (p.startsWith('/api/costeo/insumos')) {
      const c = await costeo();
      if (metodo === 'POST') {
        const i = { id: c.sig++, ...limpiarInsumo(body), actualizado_en: ahora() };
        c.insumos.push(i); await guardarCosteo(c); return { ok: true, insumo: { ...i, usos: 0 } };
      }
      const k = c.insumos.findIndex((x) => x.id === id);
      if (k < 0) throw new E('Insumo no encontrado.');
      if (metodo === 'PUT') {
        c.insumos[k] = { ...c.insumos[k], ...limpiarInsumo(body), actualizado_en: ahora() };
        await guardarCosteo(c); return { ok: true, insumo: { ...c.insumos[k], usos: usos(c, id).length } };
      }
      if (metodo === 'DELETE') {
        const u2 = usos(c, id);
        if (u2.length) throw new E(`Lo usan: ${u2.slice(0, 5).map((x) => x.nombre).join(', ')}. Quítalo de esas recetas primero.`);
        c.insumos.splice(k, 1); await guardarCosteo(c); return { ok: true };
      }
    }
    if (p.startsWith('/api/costeo/productos')) {
      const c = await costeo();
      if (metodo === 'POST') {
        const pr = { id: c.sig++, ...limpiarProducto(body, c.insumos), actualizado_en: ahora() };
        c.productos.push(pr); await guardarCosteo(c); return { ok: true, producto: pr };
      }
      const k = c.productos.findIndex((x) => x.id === id);
      if (k < 0) throw new E('Producto no encontrado.');
      if (metodo === 'PUT') {
        c.productos[k] = { id, ...limpiarProducto(body, c.insumos), actualizado_en: ahora() };
        await guardarCosteo(c); return { ok: true, producto: c.productos[k] };
      }
      if (metodo === 'DELETE') { c.productos.splice(k, 1); await guardarCosteo(c); return { ok: true }; }
    }

    // ---- cotizaciones ----
    if (p === '/api/cotizaciones/config') {
      if (metodo === 'PUT') {
        const cfg = (await get('cot_cfg')) || {};
        for (const k of ['emp', 'cond', 'cat', 'inicio']) if (body[k] !== undefined) cfg[k] = body[k];
        await put('cot_cfg', cfg); return { ok: true, siguiente: await siguiente() };
      }
      return { ok: true, config: (await get('cot_cfg')) || {}, siguiente: await siguiente() };
    }
    if (p === '/api/cotizaciones') {
      if (metodo === 'POST') {
        const datos = body.datos; if (!datos) throw new E('Faltan los datos de la cotización.');
        const l = await cotList(), numero = await siguiente(), nid = l.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        datos.num = numero;
        const fila = { id: nid, numero, ...resumen(datos), creado_por: autor(), creado_en: ahora(), actualizado_en: ahora() };
        await put('cot_' + nid, datos); l.push(fila); await put('cot_list', l);
        return { ok: true, id: nid, numero };
      }
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const l = (await cotList()).slice().sort((a, b) => b.numero - a.numero)
        .filter((c) => !q || (c.cliente_empresa + ' ' + c.cliente_contacto + ' ' + c.numero).toLowerCase().includes(q));
      return { ok: true, cotizaciones: l };
    }
    if (p.startsWith('/api/cotizaciones/') && id) {
      const l = await cotList(), k = l.findIndex((x) => x.id === id);
      if (k < 0) throw new E('Cotización no encontrada.');
      if (metodo === 'GET') return { ok: true, cotizacion: { ...l[k], datos: (await get('cot_' + id)) || {} } };
      if (metodo === 'PUT') {
        const datos = body.datos; datos.num = l[k].numero;
        l[k] = { ...l[k], ...resumen(datos), actualizado_en: ahora() };
        await put('cot_' + id, datos); await put('cot_list', l); return { ok: true, id, numero: l[k].numero };
      }
      if (metodo === 'DELETE') { l.splice(k, 1); await put('cot_list', l); await del('cot_' + id); return { ok: true }; }
    }
    throw new E('Acción no disponible.');
  }

  // ---------------------------------------------------------------------------
  // Respaldo
  // ---------------------------------------------------------------------------
  async function exportar() {
    const out = { app: 'mar-y-ola-taller', version: 1, exportado: ahora(), datos: {} };
    for (const k of await keys()) out.datos[k] = await get(k);
    return out;
  }
  async function importar(obj) {
    if (!obj || obj.app !== 'mar-y-ola-taller' || typeof obj.datos !== 'object') throw new Error('Ese archivo no es un respaldo de esta herramienta.');
    await tx('readwrite', (s) => { s.clear(); for (const [k, v] of Object.entries(obj.datos)) s.put(v, k); });
  }
  async function resumenDatos() {
    const c = await costeo(), l = await cotList();
    let uso = null;
    try { const e = await navigator.storage.estimate(); uso = e.usage; } catch (e) { /* no disponible */ }
    return { insumos: c.insumos.length, productos: c.productos.length, cotizaciones: l.length, uso };
  }

  window.STORE = { api, exportar, importar, resumenDatos, kv: { get, put, del } };
})();
