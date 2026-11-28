export const MAX_GRAMOS_PAQUETE = 40;

type Item = { strainId: string; grams: number };

export function pesosDePaquetes(gramos: number, capacidad = MAX_GRAMOS_PAQUETE): number[] {
  const total = Math.round(gramos * 100);
  const maximo = Math.round(capacidad * 100);
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(maximo) || maximo <= 0) return [];
  return Array.from({ length: Math.ceil(total / maximo) }, (_, i) => Math.min(maximo, total - i * maximo) / 100);
}

/** Los pesos y las cantidades por variedad se distribuyen en centésimas de gramo. */
export function armarPaquetes(gramos: number, items: Item[], capacidad = MAX_GRAMOS_PAQUETE) {
  let indice = 0;
  let saldo = Math.round((items[0]?.grams ?? 0) * 100);
  return pesosDePaquetes(gramos, capacidad).map((grams) => {
    const detalle: Item[] = [];
    let libre = Math.round(grams * 100);
    while (libre > 0 && indice < items.length) {
      const usado = Math.min(libre, saldo);
      if (usado > 0) detalle.push({ strainId: items[indice].strainId, grams: usado / 100 });
      libre -= usado;
      saldo -= usado;
      if (saldo === 0) {
        indice += 1;
        saldo = Math.round((items[indice]?.grams ?? 0) * 100);
      }
    }
    return { grams, items: detalle };
  });
}

export function avisoDePaquetes(gramos: number, capacidad: number) {
  const pesos = pesosDePaquetes(gramos, capacidad);
  if (pesos.length < 2) return null;
  const detalle = pesos.map((peso) => peso.toLocaleString("es-AR") + " g").join(" + ");
  return `Para envío se crearán ${pesos.length} pedidos (${detalle}). Cada paquete se despacha por separado.`;
}
