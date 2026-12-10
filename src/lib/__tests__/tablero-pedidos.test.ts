import { describe, expect, it } from "vitest";
import {
  columnaDelPedido,
  diasDeEspera,
  esperaDelPedido,
  ordenarPorFecha,
  type EntradaColumna,
} from "../tablero-pedidos";

const base: EntradaColumna = {
  status: "SOLICITADA",
  pago: "PENDIENTE",
  salio: false,
  traslado: null,
  cerradoHoy: false,
};

describe("tablero de pedidos: en qué columna cae cada uno", () => {
  it("sin comprobante va a «falta pago»", () => {
    expect(columnaDelPedido(base)).toBe("FALTA_PAGO");
  });

  it("con el comprobante rechazado vuelve a «falta pago»: el socio tiene que subir otro", () => {
    expect(columnaDelPedido({ ...base, pago: "RECHAZADO" })).toBe("FALTA_PAGO");
  });

  it("con el comprobante en revisión va a «a revisar»", () => {
    expect(columnaDelPedido({ ...base, pago: "EN_REVISION" })).toBe("A_REVISAR");
  });

  it("aprobado y sin salir va a «a preparar»", () => {
    expect(columnaDelPedido({ ...base, status: "CONFIRMADA", pago: "APROBADO" })).toBe("A_PREPARAR");
  });

  it("aprobado y ya despachado está «listo o en camino»", () => {
    expect(columnaDelPedido({ ...base, status: "CONFIRMADA", pago: "APROBADO", traslado: "DESPACHADO" })).toBe("LISTO");
  });

  it("un retiro ya dispensado pero sin cerrar está «listo»", () => {
    expect(columnaDelPedido({ ...base, status: "CONFIRMADA", pago: "APROBADO", salio: true })).toBe("LISTO");
  });

  it("un envío entregado hoy va a «entregados hoy»", () => {
    expect(columnaDelPedido({ ...base, status: "RETIRADA", pago: "APROBADO", traslado: "ENTREGADO", cerradoHoy: true })).toBe("ENTREGADO");
  });

  it("lo retirado hoy va a «entregados hoy», y lo retirado antes no está en el tablero", () => {
    expect(columnaDelPedido({ ...base, status: "RETIRADA", pago: "APROBADO", salio: true, cerradoHoy: true })).toBe("ENTREGADO");
    expect(columnaDelPedido({ ...base, status: "RETIRADA", pago: "APROBADO", salio: true, cerradoHoy: false })).toBeNull();
  });

  it("cancelado o vencido no es trabajo de nadie: no aparece", () => {
    expect(columnaDelPedido({ ...base, status: "CANCELADA" })).toBeNull();
    expect(columnaDelPedido({ ...base, status: "VENCIDA" })).toBeNull();
  });

  it("un envío entregado ayer no ensucia «entregados hoy»", () => {
    expect(columnaDelPedido({ ...base, status: "CONFIRMADA", pago: "APROBADO", traslado: "ENTREGADO", cerradoHoy: false })).toBeNull();
  });
});

describe("tablero de pedidos: la fecha de realización manda el orden", () => {
  const pedido = (id: string, createdAt: string) => ({ id, createdAt });

  const lista = [
    pedido("medio", "2026-12-09T12:00:00.000Z"),
    pedido("viejo", "2026-12-01T12:00:00.000Z"),
    pedido("nuevo", "2026-12-10T12:00:00.000Z"),
  ];

  it("ordena del más viejo al más nuevo, para armar en el orden en que llegaron", () => {
    expect(ordenarPorFecha(lista, "ANTIGUOS").map((p) => p.id)).toEqual(["viejo", "medio", "nuevo"]);
  });

  it("y al revés, para ver lo último que entró", () => {
    expect(ordenarPorFecha(lista, "RECIENTES").map((p) => p.id)).toEqual(["nuevo", "medio", "viejo"]);
  });

  it("no toca la lista del servidor", () => {
    const copia = [...lista];
    ordenarPorFecha(lista, "RECIENTES");
    expect(lista).toEqual(copia);
  });

  it("con la misma fecha conserva el orden en que llegaron", () => {
    const empate = [pedido("a", "2026-12-10T12:00:00.000Z"), pedido("b", "2026-12-10T12:00:00.000Z")];
    expect(ordenarPorFecha(empate, "ANTIGUOS").map((p) => p.id)).toEqual(["a", "b"]);
    expect(ordenarPorFecha(empate, "RECIENTES").map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("una fecha ilegible no rompe el orden: cuenta como la más vieja", () => {
    const rota = [pedido("ok", "2026-12-10T12:00:00.000Z"), pedido("rota", "no-es-fecha")];
    expect(ordenarPorFecha(rota, "ANTIGUOS").map((p) => p.id)).toEqual(["rota", "ok"]);
  });
});

describe("tablero de pedidos: hace cuánto espera", () => {
  it("cuenta días de calendario del club, no horas corridas", () => {
    // 09/12 23:30 en Buenos Aires → 10/12 10:00: es de ayer, aunque pasaron 10 h y media.
    expect(diasDeEspera("2026-12-10T02:30:00.000Z", new Date("2026-12-10T13:00:00.000Z"))).toBe(1);
  });

  it("un pedido de hoy dice «hoy»", () => {
    expect(esperaDelPedido("2026-12-10T22:00:00.000Z", new Date("2026-12-10T23:30:00.000Z"))).toBe("hoy");
  });

  it("ayer y hace N días se dicen en palabras", () => {
    const ahora = new Date("2026-12-10T13:00:00.000Z");
    expect(esperaDelPedido("2026-12-09T13:00:00.000Z", ahora)).toBe("ayer");
    expect(esperaDelPedido("2026-12-07T13:00:00.000Z", ahora)).toBe("hace 3 días");
  });

  it("un reloj adelantado no da días negativos", () => {
    expect(diasDeEspera("2026-12-11T13:00:00.000Z", new Date("2026-12-10T13:00:00.000Z"))).toBe(0);
  });

  it("una fecha ilegible no rompe la pantalla", () => {
    expect(diasDeEspera("no-es-fecha", new Date("2026-12-10T13:00:00.000Z"))).toBe(0);
    expect(esperaDelPedido("", new Date("2026-12-10T13:00:00.000Z"))).toBe("hoy");
  });
});
