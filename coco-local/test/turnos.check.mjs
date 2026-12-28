import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Store } from "../store.mjs";
import { visitHour } from "../../src/lib/coco/visits.ts";
const line = "5491199999999",
  sender = "5491100000000",
  peer = sender + "@s.whatsapp.net";
function fixture(mode = "auto") {
  const store = new Store(":memory:", randomBytes(32).toString("base64"));
  let verified = true,
    taken = false;
  const sent = [],
    calls = [];
  store.channel = {
    real: true,
    state: "connected",
    own: line,
    device: "prueba",
    send: async (_, body) => {
      sent.push(body);
      return randomUUID();
    },
  };
  store.cfg.options.delay = 0;
  store.accounts = {
    visits: async (l, p, cmd, active) => {
      assert.equal(l, line);
      assert.equal(p, sender);
      assert.equal(active(), true);
      calls.push(cmd);
      if (!verified) return "publico";
      if (cmd.action === "reservar")
        return taken ? "ocupado" : { date: cmd.date, time: visitHour(cmd.startMin), status: "PENDIENTE" };
      const days = [
        { date: "2027-02-08", state: "closed", label: "Hoy 08/02", slots: [] },
        { date: "2027-02-09", state: "open", label: "Mañana 09/02", slots: [600, 620, 640, 660, 850, 870] },
        { date: "2027-02-10", state: "open", label: "mié 10/02", slots: [800] },
      ];
      return { days, expires: Date.now() + 900000, offers: days.flatMap((d) => d.slots.map((m) => "oferta" + m)) };
    },
  };
  const receive = (body) => store.receive({ id: randomUUID(), body, target: peer, peer, at: Date.now() }, line);
  const c = store.chats.get(receive("hola"));
  store.selectMode(c, mode);
  const ask = async (body) => {
    receive(body);
    await store.generate(async () => null);
    return sent.at(-1) ?? c.draft;
  };
  return { store, c, ask, calls, unverify: () => (verified = false), occupy: () => (taken = true) };
}
test("una opción de la oferta del último mensaje usa línea y remitente reales, sin duplicarse", async () => {
  const { ask, calls } = fixture();
  const list = await ask("Che, ¿puedo pasar mañana por la sede?");
  assert.match(list, /Mañana 09\/02/);
  assert.match(list, /2\. 10:20/);
  assert.equal(calls.length, 1);
  assert.match(await ask("la 2"), /09\/02 a las 10:20.*pendiente/);
  assert.deepEqual(calls[1], {
    action: "reservar",
    date: "2027-02-09",
    startMin: 620,
    offer: "oferta620",
    expires: calls[1].expires,
    confirmed: true,
  });
  await ask("2");
  assert.equal(calls.filter((x) => x.action === "reservar").length, 1);
});
test("pedir más horarios y elegir la hora exacta solo usa la segunda lista", async () => {
  const { ask, calls } = fixture();
  assert.match(await ask("Quiero ir a la cede"), /1\. 10:00/);
  assert.match(await ask("más horarios"), /1\. 14:10/);
  assert.match(await ask("14:30"), /Reservé tu turno/);
  assert.equal(calls.at(-1).startMin, 870);
});
test("la oferta es personal, vence y se invalida al pausar o cambiar de tema", async () => {
  for (const situation of [
    "caduca",
    "otra cuenta",
    "pausa",
    "otro tema",
    "interviene",
    "ambigua",
    "pregunta",
    "desactivado",
  ]) {
    const { store, c, ask, calls, unverify } = fixture();
    await ask("Mis turnos");
    assert.ok(c.visit);
    if (situation === "caduca") c.visit.expires = Date.now() - 1;
    if (situation === "otra cuenta") unverify();
    if (situation === "pausa") {
      store.selectMode(c, "off");
      store.selectMode(c, "auto");
    }
    if (situation === "otro tema") await ask("Gracias");
    if (situation === "interviene") c.ownerId = "x";
    if (situation === "desactivado") store.cfg.options.disabled = ["turnos"];
    const result = await ask(situation === "ambigua" ? "sí" : situation === "pregunta" ? "¿la 2?" : "2");
    if (situation === "otra cuenta") assert.match(result, /verificar/);
    else
      assert.equal(
        calls.some((x) => x.action === "reservar"),
        false,
        situation,
      );
  }
});
test("ante cupo completo vuelve a ofrecer, la cuenta no verificada no ve la agenda y el borrador no reserva", async () => {
  const { ask, calls, occupy } = fixture();
  await ask("quiero sacar un turno");
  occupy();
  assert.match(await ask("1"), /ya no está libre/);
  assert.deepEqual(
    calls.map((x) => x.action),
    ["agenda", "reservar", "agenda"],
  );
  const guest = fixture();
  guest.unverify();
  assert.match(await guest.ask("¿cuándo puedo ir al club?"), /cuenta activa y verificada/);
  const draft = fixture("draft");
  assert.match(await draft.ask("¿Puedo pasar?"), /portal/);
  assert.equal(draft.calls.length, 0);
});
