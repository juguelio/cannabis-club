import { esperadoDelPedido } from "./comprobante-rules";

export const importesPaquete = { aporteEstimado: true, deliveryCostoArs: true, grams: true } as const;
type Importe = { aporteEstimado: unknown; deliveryCostoArs: unknown; grams: unknown };

export function totalDelGrupo(pedido: Importe & { deliveryMode: string }, paquetes: Importe[]) {
  const filas = paquetes.length ? paquetes : [pedido];
  const aporte = filas.every((p) => p.aporteEstimado != null)
    ? filas.reduce((n, p) => n + Number(p.aporteEstimado), 0) : null;
  const envio = filas.some((p) => p.deliveryCostoArs != null)
    ? filas.reduce((n, p) => n + Number(p.deliveryCostoArs), 0) : null;
  return esperadoDelPedido({ aporte, envio, modo: pedido.deliveryMode });
}
