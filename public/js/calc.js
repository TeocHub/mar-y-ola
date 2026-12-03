// js/calc.js — cómo se calcula el costo y el precio de un producto.
// Se usa en Costeo, en Inicio y en el Cotizador, para que todos den lo mismo.
(function () {
  const IVA = 0.19;

  // Costo de UNA unidad de medida del insumo (1 g, 1 ml, 1 unidad o 1 cm).
  // Si la compra incluía IVA y se costea en neto, se le saca el IVA.
  // La merma encarece: si se pierde el 10 %, cada gramo útil cuesta 1/0,9.
  function costoUnidad(ins, aj) {
    if (!ins || !(ins.compra_cantidad > 0)) return 0;
    let precio = Number(ins.compra_precio) || 0;
    if (aj.costear_neto && ins.precio_con_iva) precio = precio / (1 + IVA);
    const merma = Math.min(0.9, Math.max(0, (Number(ins.merma) || 0) / 100));
    return precio / ins.compra_cantidad / (1 - merma);
  }

  const arriba = (v, paso) => (paso > 1 ? Math.ceil(v / paso) * paso : Math.round(v));

  // Precio final con IVA para lograr el margen pedido (margen = parte del
  // precio neto que queda como ganancia), redondeado hacia arriba.
  function precioPara(costo, margenPct, aj) {
    const m = Math.min(0.95, Math.max(0, margenPct / 100));
    const bruto = arriba((costo / (1 - m)) * (1 + IVA), aj.redondeo || 1);
    return { bruto, neto: Math.round(bruto / (1 + IVA)) };
  }

  function costear(prod, insumosPorId, aj) {
    const rend = Math.max(1, Number(prod.rendimiento) || 1);
    const lineas = (prod.items || []).map((it) => {
      const ins = insumosPorId.get(Number(it.insumo_id));
      const cu = costoUnidad(ins, aj);
      return { ...it, ins, cu, sub: cu * (Number(it.cantidad) || 0), sinPrecio: !ins || !(ins.compra_precio > 0) };
    });
    const materiales = lineas.reduce((s, l) => s + l.sub, 0) / rend;
    const mano = ((Number(prod.minutos) || 0) / 60) * (Number(aj.valor_hora) || 0) / rend;
    const otros = Number(prod.otros_costos) || 0;
    const costo = materiales + mano + otros;
    const margen = prod.margen ?? aj.margen;
    const margenMay = prod.margen_mayorista ?? aj.margen_mayorista;
    const sugerido = precioPara(costo, margen, aj);
    const mayorista = precioPara(costo, margenMay, aj);
    const fijado = prod.precio_fijado > 0 ? { bruto: prod.precio_fijado, neto: Math.round(prod.precio_fijado / (1 + IVA)) } : null;
    const venta = fijado || sugerido;
    const margenReal = venta.neto > 0 ? (1 - costo / venta.neto) * 100 : 0;
    return {
      lineas, materiales, mano, otros, costo, margen, margenMay, sugerido, mayorista, fijado, venta,
      margenReal, ganancia: venta.neto - costo, incompleto: lineas.some((l) => l.sinPrecio) || lineas.length === 0,
    };
  }

  const UNIDAD = { g: 'g', ml: 'ml', unidad: 'u.', cm: 'cm' };
  const UNIDAD_LARGA = { g: 'gramo', ml: 'ml', unidad: 'unidad', cm: 'cm' };

  window.CALC = { IVA, costoUnidad, costear, precioPara, UNIDAD, UNIDAD_LARGA };
})();
