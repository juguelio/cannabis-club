"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, Clock3, RefreshCw } from "lucide-react";
import { api, errMsg, ApiError } from "@/lib/client";
import { visitPreference, visitDate, visitHour, type VisitReceipt, type VisitWeek } from "@/lib/coco/visits";
import type { Answer } from "@/lib/coco/web";
import "./visits.css";

type Props = {
  week: VisitWeek;
  question: string;
  memberId: string;
  previous?: string;
  busy: boolean;
  onDay: (date: string) => void;
  onBusy: (busy: boolean) => void;
  onReceipt: (answer: Answer) => void;
};
export function WebVisits({ week, question, memberId, previous, busy, onDay, onBusy, onReceipt }: Props) {
  const [plan, setPlan] = useState(() => visitPreference(question, week.days, previous));
  const [days, setDays] = useState(week.days);
  const { day, slots, at, unavailable } = plan;
  const [selected, pick] = useState<number | undefined>(() =>
    at !== undefined && slots.includes(at) && !unavailable ? at : undefined,
  );
  const [all, expand] = useState(() => selected !== undefined && slots.indexOf(selected) > 5);
  const [failure, setFailure] = useState("");
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected === undefined) return;
    const id = requestAnimationFrame(() => {
      const button = confirm.current;
      const log = button?.closest(".cw-thread");
      if (!button || !log) return;
      const diff = button.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom + 12;
      if (diff > 0) log.scrollTop += diff;
    });
    return () => cancelAnimationFrame(id);
  }, [selected]);
  function chooseDay(date: string, updated = days) {
    setPlan(visitPreference("", updated, date));
    onDay(date);
    pick(undefined);
    expand(false);
    setFailure("");
  }
  async function refresh() {
    const answer = await api<Answer>("/api/portal/coco", { body: { topic: "turnos", expectedAccount: memberId } });
    if (!answer.week) throw Error("No pude actualizar la agenda.");
    setDays(answer.week.days);
    chooseDay(day.date, answer.week.days);
    setStale(false);
  }
  async function submit(reload = false) {
    if (lock.current || busy) return;
    lock.current = true;
    onBusy(true);
    setFailure("");
    try {
      if (reload) {
        await refresh();
        return;
      }
      if (selected === undefined || !slots.includes(selected) || stale) return;
      const booking = await api<VisitReceipt>("/api/portal/coco/turnos", {
        body: { date: day.date, startMin: selected, confirmed: true, expectedAccount: memberId },
      });
      onReceipt({
        title: booking.existing ? "Ya tenías ese turno" : "¡Listo! Reservé tu turno",
        text: "Te esperamos en la sede el " + visitDate(booking.date) + " a las " + booking.time + " (hora argentina).",
        rows: [
          {
            label: "Estado",
            value: booking.status === "CONFIRMADO" ? "Confirmado" : "Pendiente de confirmación del Club",
          },
        ],
      });
    } catch (error) {
      pick(undefined);
      setStale(true);
      const known = error instanceof ApiError && [409, 422].includes(error.status);
      if (known) {
        try {
          await refresh();
        } catch {
          /* Queda la opción de actualizar manualmente. */
        }
      }
      setFailure(
        known || reload || (error instanceof ApiError && error.status === 403)
          ? errMsg(error)
          : "No pude comprobar la reserva. Actualizá la agenda antes de volver a intentar.",
      );
    } finally {
      lock.current = false;
      onBusy(false);
    }
  }
  const options = all ? day.slots : slots.slice(0, 6);
  return (
    <div className="cv-visit">
      <label>
        <CalendarDays />
        Visita a la sede
        <select
          className="input"
          aria-label="Día de visita"
          value={day.date}
          disabled={busy || stale}
          onChange={(e) => chooseDay(e.target.value)}
        >
          {days.map((d) => (
            <option key={d.date} value={d.date}>
              {d.label}
              {d.mine
                ? " · Tu turno " + d.mine.time
                : d.state === "closed"
                  ? " · Cerrado"
                  : d.state === "full"
                    ? " · Sin cupo"
                    : ""}
            </option>
          ))}
        </select>
      </label>
      {failure && <p role="alert">{failure}</p>}
      {unavailable && <p>{unavailable}</p>}
      {day.mine ? (
        <p>Ya tenés un turno ese día a las {day.mine.time}. Solo se admite uno por día.</p>
      ) : !slots.length ? (
        <p>
          {day.state === "closed" ? "La sede está cerrada ese día." : "No quedan horarios libres ese día."} Podés elegir
          otra fecha.
        </p>
      ) : (
        !stale && (
          <>
            <div className="cv-hours">
              <Clock3 />
              Horarios de Argentina
            </div>
            <div className="cv-grid" role="group" aria-label="Horarios disponibles">
              {options.map((m) => (
                <button
                  type="button"
                  key={m}
                  disabled={busy}
                  aria-pressed={selected === m}
                  onClick={() => {
                    pick(m);
                    setFailure("");
                    onDay(day.date);
                  }}
                >
                  {selected === m && <Check />}
                  {visitHour(m)}
                </button>
              ))}
            </div>
            {selected !== undefined && (
              <button ref={confirm} type="button" className="btn cv-book" disabled={busy} onClick={() => submit()}>
                Reservar el {visitDate(day.date)} a las {visitHour(selected)}
              </button>
            )}
            {(slots.length > 6 || day.slots.length > slots.length) && (
              <button
                type="button"
                className="cv-more"
                disabled={busy}
                aria-expanded={all}
                onClick={() => {
                  expand(!all);
                  if (all && selected !== undefined && !slots.slice(0, 6).includes(selected)) pick(undefined);
                }}
              >
                {all ? "Ver menos horarios" : "Ver todos los horarios"}
              </button>
            )}
          </>
        )
      )}
      {stale && (
        <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => submit(true)}>
          <RefreshCw />
          Actualizar agenda
        </button>
      )}
    </div>
  );
}
