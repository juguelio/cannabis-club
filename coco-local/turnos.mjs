import { resolve } from "./socios.mjs";
import { portalLink } from "./dialogo.mjs";
import { normalize } from "../src/lib/coco/rules.ts";
import { visitPreference, visitFollowUp, visitTime, visitDate, visitHour } from "../src/lib/coco/visits.ts";

const link = portalLink("turnos");
const fallback = "Para reservar una visita, elegí el día y el horario en tu portal privado.\n" + link;
const expired =
  "Para reservar por acá necesito verificar tu número y la disponibilidad. Pedime «turnos» de nuevo o entrá a tu portal.\n" +
  link;
const packet = (answer, visit) => ({ answer, visit, category: "turnos", topic: "turnos" });
const count = 4;
const more = /^(?:mas|mas horarios|otros horarios|ver mas|otras opciones|siguientes?)$/;
const number =
  /^(?:(?:quiero|elijo|reservame|agendame|prefiero|me quedo con|dame) )?(?:(?:la|el) )?(?:(?:opcion|numero|turno) )?([1-4])(?: por favor| porfa| gracias)?$/;
const time =
  /^(?:(?:quiero|elijo|reservame|agendame|prefiero|me quedo con|dame) )?(?:el de |el turno de |a )?(?:las? )?(?:[01]?\d|2[0-3])(?::[0-5]\d)?(?: ?(?:hs?|horas?))?(?: por favor| porfa| gracias)?$/;

// Solo la oferta que salió por el mismo chat, en la misma sesión de automático.
// No se interpreta un número citado en un mensaje, borrador o respuesta manual.
export function previousOffer(store, c, field="visit") {
  const prev = c[field];
  if (!prev || prev.device !== c.device || prev.enabledAt !== c.enabledAt) return;
  const row = store.db
    .prepare(
      "SELECT id,status FROM msg WHERE chat=? AND seq < (SELECT seq FROM msg WHERE id=? AND chat=?) ORDER BY seq DESC LIMIT 1",
    )
    .get(c.id, c.last, c.id);
  if (row?.id !== prev.id || !["sent", "delivered", "read"].includes(row.status)) return;
  return prev;
}
export function visitContinuation(body, prev) {
  if (!prev) return false;
  const q = normalize(body);
  return (
    more.test(q) ||
    visitFollowUp(body) ||
    number.test(q) ||
    time.test(body.toLowerCase().trim()) ||
    /^(?:si|dale|ok|confirmo|la primera|la segunda|la tercera|la cuarta|otro dia|otro horario|por la tarde|por la manana)$/.test(
      q,
    )
  );
}
function selection(body, prev) {
  if (!prev || /[?¿]/.test(body) || !body.trim()) return;
  const q = normalize(body);
  if (!/^[\p{L}\d :,!.]+$/u.test(body.trim())) return;
  const index = number.exec(q);
  if (index && !body.includes(":")) return prev.slots[Number(index[1]) - 1];
  const ordinal = ["la primera", "la segunda", "la tercera", "la cuarta"].indexOf(q);
  if (ordinal !== -1) return prev.slots[ordinal];
  if (!time.test(body.trim().toLowerCase().replace(/[.!]$/, ""))) return;
  const minute = visitTime(
    body.trim().replace(/^(?:quiero|elijo|reservame|agendame|prefiero|me quedo con|dame) /i, ""),
  );
  return prev.slots.find((s) => s.startMin === minute);
}
export async function visitReply(store, c, body, prev, active, auto, voice=false) {
  if (!auto || c.test || !store.channel.real) return packet(fallback);
  const q = normalize(body);
  const choose = selection(body, prev);
  const fresh = prev?.expires > Date.now();
  if(voice && choose && fresh){
    return packet("Para asegurarme de reservar el horario correcto, escribime el número de la opción que elegiste.",prev);
  }
  let prefix = "";
  try {
    if (choose && fresh) {
      if (!active()) return;
      const result = await resolve(
        store,
        c,
        { action: "reservar", confirmed: true, expires: prev.expires, ...choose },
        active,
      );
      if (!active()) return;
      if (result === "publico") return packet(expired);
      if (result !== "ocupado") {
        if (
          !result ||
          result.date !== choose.date ||
          result.time !== visitHour(choose.startMin) ||
          !["PENDIENTE", "CONFIRMADO"].includes(result.status)
        )
          throw Error("Resultado de agenda inválido");
        return packet(
          (result.existing ? "Ya tenías ese turno." : "¡Listo! Reservé tu turno.") +
            " Te esperamos en la sede el " +
            visitDate(result.date) +
            " a las " +
            result.time +
            " (hora argentina). " +
            (result.status === "PENDIENTE" ? "Quedó pendiente de confirmación del Club." : "Está confirmado.") +
            "\n" +
            link,
        );
      }
      prefix = "Ese horario ya no está libre. No te asigné otro.\n";
    } else if (prev && !fresh) prefix = "Venció la lista anterior. Te paso los horarios actualizados.\n";
    const data = await resolve(store, c, { action: "agenda" }, active);
    if (!active()) return;
    if (data === "publico")
      return packet(
        "Para sacar turno necesitás una cuenta activa y verificada con este número. Si ya sos socio, podés entrar a tu portal.\n" +
          link,
      );
    if (!data?.days?.length || !Array.isArray(data.offers) || !(data.expires > Date.now())) return packet(fallback);
    const repeat = prev && (more.test(q) || number.test(q) || choose || /^(si|dale|ok|confirmo)$/.test(q));
    const pref = visitPreference(repeat ? "" : body, data.days, prev?.date);
    const own = data.days.filter((d) => d.mine && ["PENDIENTE", "CONFIRMADO"].includes(d.mine.status));
    if (own.length)
      prefix +=
        "Tus turnos de esta semana\n" +
        own.map((d) => d.label + " · " + d.mine.time + " · " + d.mine.status.toLowerCase()).join("\n") +
        "\n";
    let { day, slots } = pref;
    if (!slots.length) {
      prefix +=
        day.label +
        (day.mine
          ? " · Ya tenés un turno ese día."
          : day.state === "closed"
            ? " · La sede está cerrada."
            : " · No quedan horarios libres.") +
        "\n";
      day = data.days.find((d) => d.slots.length);
      if (!day) return packet(prefix + "Por ahora no hay turnos libres en los próximos 7 días.\n" + link);
      slots = day.slots;
    } else if (pref.unavailable) prefix += pref.unavailable + "\n";
    if (pref.at !== undefined && slots.includes(pref.at)) slots = [pref.at, ...slots.filter((m) => m !== pref.at)];
    let earlier = [];
    if (prev && more.test(q) && prev.date === day.date) {
      const rest = slots.filter((m) => !prev.seen.includes(m));
      if (rest.length) {
        slots = rest;
        earlier = prev.seen;
      } else prefix += "Ya te mostré los horarios de ese día. Podés pedirme otro día.\n";
    }
    const start = data.days.slice(0, data.days.indexOf(day)).reduce((n, d) => n + d.slots.length, 0);
    const choices = slots
      .slice(0, count)
      .map((startMin) => ({ date: day.date, startMin, offer: data.offers[start + day.slots.indexOf(startMin)] }));
    if (choices.some((s) => !s.offer)) return packet(fallback);
    const seen = [...new Set([...earlier, ...choices.map((s) => s.startMin)])];
    const answer =
      prefix +
      "Visita a la sede · " +
      day.label +
      " (hora argentina)\n" +
      choices.map((s, i) => i + 1 + ". " + visitHour(s.startMin)).join("\n") +
      "\nPara reservar, respondé con el número de la opción o la hora exacta en los próximos 15 minutos. " +
      (day.slots.length > seen.length
        ? "Podés pedir «más horarios» o elegir otro día."
        : "También podés pedirme otro día.");
    return packet(answer, { date: day.date, expires: data.expires, slots: choices, seen });
  } catch {
    return packet(
      choose && fresh
        ? "No pude comprobar si quedó reservado. Revisá Mis turnos antes de volver a intentar.\n" + link
        : fallback,
    );
  }
}
