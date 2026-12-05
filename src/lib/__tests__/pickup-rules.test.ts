import { describe, expect, it } from "vitest";
import { evaluateEnvio, evaluatePickup, type EnvioRulesInput, type PickupRulesInput } from "../pickup-rules";

const base: PickupRulesInput = {
  grams: 10,
  memberActive: true,
  reprocannOk: true,
  monthLimitG: 50,
  monthUsedG: 10,
  pendingGrams: 0,
  perOrderLimitG: 25,
  dayUsedG: 0,
  stockG: 500,
};

describe("reserva de retiro", () => {
  it("acepta una reserva dentro del saldo del mes", () => {
    const r = evaluatePickup(base);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.remainingAfterG).toBe(30);
  });

  it("descuenta lo ya reservado y no retirado", () => {
    // 50 de tope - 10 retirados - 30 reservados = 10 disponibles: justo entra
    const justo = evaluatePickup({ ...base, grams: 10, pendingGrams: 30 });
    expect(justo.ok).toBe(true);
    if (justo.ok) expect(justo.remainingAfterG).toBe(0);

    // un gramo más ya no entra
    expect(evaluatePickup({ ...base, grams: 11, pendingGrams: 30 })).toMatchObject({ ok: false, code: "MONTHLY_LIMIT" });
  });

  it("respeta el tope mensual", () => {
    const r = evaluatePickup({ ...base, grams: 41 });
    expect(r).toMatchObject({ ok: false, code: "MONTHLY_LIMIT" });
    if (!r.ok) expect(r.message).toContain("40");
  });

  it("el tope es por pedido: una entrega por encima rebota", () => {
    const r = evaluatePickup({ ...base, grams: 26 });
    expect(r).toMatchObject({ ok: false, code: "ORDER_LIMIT" });
    if (!r.ok) expect(r.message).toContain("25");
  });

  it("no hay tope diario: un segundo pedido el mismo día pasa", () => {
    // El caso del club: dos envíos el mismo día, uno por cada REPROCANN de la pareja.
    expect(evaluatePickup({ ...base, grams: 25 })).toMatchObject({ ok: true });
    expect(evaluatePickup({ ...base, grams: 25 })).toMatchObject({ ok: true });
  });

  it("bloquea sin REPROCANN vigente", () => {
    expect(evaluatePickup({ ...base, reprocannOk: false })).toMatchObject({ ok: false, code: "REPROCANN" });
  });

  it("bloquea ficha inactiva y montos inválidos", () => {
    expect(evaluatePickup({ ...base, memberActive: false })).toMatchObject({ ok: false, code: "MEMBER_INACTIVE" });
    expect(evaluatePickup({ ...base, grams: 0 })).toMatchObject({ ok: false, code: "INVALID_AMOUNT" });
    expect(evaluatePickup({ ...base, grams: -3 })).toMatchObject({ ok: false, code: "INVALID_AMOUNT" });
  });

  it("no reserva más de lo que hay en stock", () => {
    const r = evaluatePickup({ ...base, stockG: 4 });
    expect(r).toMatchObject({ ok: false, code: "NO_STOCK" });
  });
});

// El club pidió que el AMBA tenga «costo a confirmar según distancia»: el delivery propio no tiene una
// tarifa fija. Sin la marca, la app mostraría un precio que el club no sostiene o un $0 que se lee como
// envío gratis, y el pedido se cobraría mal.
describe("envío a domicilio", () => {
  const envio: EnvioRulesInput = {
    grams: 10,
    direccion: "Av. Siempreviva 742, CABA, 1425",
    zona: "CABA y Gran Buenos Aires",
    topeEnvioG: 25,
    zonas: [
      { zona: "CABA y Gran Buenos Aires", precioArs: 0, demora: "Costo a confirmar según distancia", transportista: "Delivery", aConfirmar: true },
      { zona: "Interior del país", precioArs: 30000, demora: "5 días hábiles", transportista: "Andreani" },
    ],
  };

  it("una zona a confirmar viaja sin costo fijo y lo declara", () => {
    const r = evaluateEnvio(envio);
    expect(r).toMatchObject({ ok: true, costoArs: 0, aConfirmar: true, transportista: "Delivery" });
  });

  it("una zona con precio cobra el precio y no queda a confirmar", () => {
    const r = evaluateEnvio({ ...envio, zona: "Interior del país" });
    expect(r).toMatchObject({ ok: true, costoArs: 30000, aConfirmar: false, transportista: "Andreani" });
  });

  it("sin dirección completa no hay envío, ni con zona a confirmar", () => {
    expect(evaluateEnvio({ ...envio, direccion: "CABA" })).toMatchObject({ ok: false, code: "ENVIO_SIN_DIRECCION" });
  });
});
