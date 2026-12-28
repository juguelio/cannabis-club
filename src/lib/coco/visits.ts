// Datos que pueden salir del servidor. Nunca se incluyen identificadores,
// capacidad total ni horarios ocupados por otras personas.
export type VisitChoice = { date: string; startMin: number };
export type VisitDay = {
  date: string;
  label: string;
  state: "open" | "closed" | "full" | "mine";
  slots: number[];
  mine?: { time: string; status: string };
};
export type VisitWeek = { days: VisitDay[] };
export type VisitReceipt = { date: string; time: string; status: "PENDIENTE" | "CONFIRMADO"; existing: boolean };

const weekdays = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const clean = (raw: string) =>
  raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9:/]+/g, " ")
    .trim();
export const visitHour = (m: number) =>
  String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
export const visitDate = (date: string) => date.slice(8) + "/" + date.slice(5, 7);
export function visitDay(raw: string, days: VisitDay[]) {
  const text = clean(raw).replace(/\b(?:por|a|de) la manana\b/g, "");
  if (/\bpasado manana\b/.test(text)) return days[2]?.date;
  if (/\bmanana\b/.test(text)) return days[1]?.date;
  if (/\bhoy\b/.test(text)) return days[0]?.date;
  const requested = weekdays.findIndex((w) => text.split(" ").includes(w));
  if (requested !== -1) return days.find((d) => new Date(d.date + "T12:00:00Z").getUTCDay() === requested)?.date;
  const date = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/.exec(text);
  if (date)
    return (
      days.find(
        (d) =>
          visitDate(d.date) === date[1].padStart(2, "0") + "/" + date[2].padStart(2, "0") &&
          (!date[3] || d.date.startsWith(date[3])),
      )?.date ?? "outside"
    );
}
export function visitTime(raw: string) {
  const q = clean(raw);
  const h =
    /(?:^|\b(?=\d{1,2}:)|\b(?:a las?|las?|tipo|de las?|para las?) )([01]?\d|2[0-3])(?::([0-5]\d))?(?: ?(?:hs?|horas?))?(?=$| )/.exec(
      q,
    );
  if (!h) return;
  let hour = Number(h[1]);
  if (hour < 12 && /\b(tarde|noche)\b/.test(q)) hour += 12;
  return hour * 60 + Number(h[2] ?? 0);
}
export function visitPreference(raw: string, days: VisitDay[], previous?: string) {
  const requested = visitDay(raw, days);
  const at = visitTime(raw);
  const range = clean(raw);
  const part = /\b(?:a|por|de) la tarde\b/.test(range)
    ? "afternoon"
    : /\b(?:a|por|de) la manana\b/.test(range)
      ? "morning"
      : undefined;
  const day = days.find((d) => d.date === (requested ?? previous)) ?? days.find((d) => d.slots.length) ?? days[0];
  const matching = day.slots.filter((m) => (part === "morning" ? m < 720 : part === "afternoon" ? m >= 720 : true));
  const slots = matching.length ? matching : day.slots;
  return {
    day,
    slots,
    at,
    unavailable:
      requested === "outside"
        ? "Solo puedo ofrecerte los próximos 7 días."
        : at !== undefined && !slots.includes(at)
          ? "No tengo ese horario disponible."
          : part && !matching.length && slots.length
            ? "En esa franja no quedan turnos."
            : "",
  };
}

export function visitFollowUp(raw: string) {
  return (
    /^(?:y |mejor |para |el |quiero |prefiero |puedo |me sirve |reservame |el de )*(?:(?:pasado manana|hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|\d{1,2}\/\d{1,2})(?: |$))?(?:(?:a |por |de )?la (?:manana|tarde)(?: |$))?(?:(?:(?:a )?las? )?\d{1,2}(?::[0-5]\d)?(?: ?(?:hs?|horas?))?)?$/.test(
      clean(raw),
    ) && /\d|manana|tarde|hoy|lunes|martes|miercoles|jueves|viernes|sabado/.test(clean(raw))
  );
}
