/**
 * Cómo se explica el tope de una reserva en el portal.
 *
 * El portal calcula `tope = min(cupo del mes, tope por pedido, stock libre)` y devuelve el motivo
 * (`topeMotivo`), pero las pantallas mostraban un solo número: un socio con 400 g de cupo veía
 * «20 g» y creía que ese era su saldo (issue #52). El texto vive acá, sin Prisma ni JSX, para
 * poder testearlo sin base ni navegador.
 *
 * Reglas de redacción:
 * - Si el que limita es el stock, se dice que es stock del club y **no** el cupo del socio.
 * - Sin stock libre, se dice explícitamente que no se puede reservar; nunca se presenta el cupo
 *   mensual como si fuera pedible.
 */
export type TopeMotivo = "mes" | "dia" | "stock";

export type TopeTexto = {
  /** Frase corta para la franja o el resumen: «hasta 20 g · stock disponible». */
  corto: string;
  /** Frase completa que explica de dónde sale el número. */
  detalle: string;
  /** Lo que limita es el stock del club, no el cupo del socio. */
  porStock: boolean;
  /** No se puede reservar nada ahora (sin stock libre, sin cupo o sin tope configurado). */
  bloqueado: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const g = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")} g`;

export function explicarTope(input: {
  tope: number;
  motivo: TopeMotivo;
  /** Gramos que le quedan del cupo del mes (sin contar lo que ya tiene en el basket). */
  disponibleMes: number;
  perOrderLimitG: number;
  /** Gramos de stock físico menos lo reservado por pedidos abiertos de todo el club. */
  stock: number;
}): TopeTexto {
  const tope = Math.max(0, r2(input.tope));
  const stock = Math.max(0, r2(input.stock));
  const disponibleMes = Math.max(0, r2(input.disponibleMes));
  const porPedido = Math.max(0, r2(input.perOrderLimitG));

  if (stock <= 0) {
    return {
      corto: "Sin stock para reservar ahora",
      detalle:
        `El club no tiene stock libre para reservar ahora: lo disponible ya está reservado en otros pedidos. ` +
        `Tu cupo del mes sigue siendo ${g(disponibleMes)}.`,
      porStock: true,
      bloqueado: true,
    };
  }

  if (tope <= 0) {
    if (input.motivo === "mes") {
      return {
        corto: "Sin cupo este mes",
        detalle: "Ya usaste todo tu cupo del mes.",
        porStock: false,
        bloqueado: true,
      };
    }
    return {
      corto: "Sin gramos disponibles",
      detalle: `El club no está tomando reservas ahora (tope por pedido: ${g(porPedido)}).`,
      porStock: false,
      bloqueado: true,
    };
  }

  if (input.motivo === "stock") {
    return {
      corto: `hasta ${g(tope)} · stock disponible`,
      detalle:
        `Hoy podés reservar hasta ${g(tope)}: es el stock libre del club, no tu cupo del mes ` +
        `(te quedan ${g(disponibleMes)}).`,
      porStock: true,
      bloqueado: false,
    };
  }

  if (input.motivo === "dia") {
    return {
      corto: `hasta ${g(tope)} · tope por pedido`,
      detalle: `El tope por pedido es de ${g(tope)}. Si necesitás más, armá otro pedido.`,
      porStock: false,
      bloqueado: false,
    };
  }

  return {
    corto: `hasta ${g(tope)} · cupo del mes`,
    detalle: `Te quedan ${g(tope)} de cupo este mes.`,
    porStock: false,
    bloqueado: false,
  };
}
