"use client";

import { useState } from "react";
import { ThumbsDown, ThumbsUp, ArrowRight } from "lucide-react";
import { api, errMsg } from "@/lib/client";
import { destinations, names, type Evaluation, type Destination } from "@/lib/coco/quality";

type Props = {
  ticket: string;
  memberId?: string;
  unknown?: boolean;
  suggestion?: Destination;
  disabled: boolean;
  consult: (topic: Destination) => void;
};
export function WebRating({ ticket, memberId, unknown, suggestion, disabled, consult }: Props) {
  const [value, setValue] = useState<Evaluation>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const choices = destinations(memberId ? "SOCIO" : "ADMIN");
  const submit = async (next: Evaluation, open = false) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await api(memberId ? "/api/portal/coco/calidad" : "/api/coco/interno/calidad", {
        body: { action: "rate", ticket, expectedAccount: memberId, ...next },
      });
      setValue(next);
    } catch (error) {
      setError(errMsg(error));
    } finally {
      setSaving(false);
    }
    if (open && next.wanted) consult(next.wanted);
  };
  const target = value?.wanted ?? suggestion;
  return (
    <div className="cw-rate" role="group" aria-label="Evaluar esta respuesta">
      {!unknown && (
        <div>
          <span>{value ? "Gracias por avisar" : "¿Te sirvió?"}</span>
          <button
            type="button"
            disabled={saving}
            aria-pressed={value?.vote === "good"}
            onClick={() => submit({ vote: "good" })}
            aria-label="Me sirvió"
            title="Me sirvió"
          >
            <ThumbsUp />
          </button>
          <button
            type="button"
            disabled={saving}
            aria-pressed={value?.vote === "bad"}
            onClick={() => submit({ vote: "bad" })}
            aria-label="No me sirvió"
            title="No me sirvió"
          >
            <ThumbsDown />
          </button>
        </div>
      )}
      {(unknown || value?.vote === "bad") && (
        <>
          <select
            className="input"
            aria-label="Qué querías consultar"
            value={value?.wanted ?? ""}
            disabled={saving || disabled}
            onChange={(e) => void submit({ vote: "bad", wanted: e.target.value as Destination }, true)}
          >
            <option value="" disabled>
              ¿Qué querías consultar?
            </option>
            {choices.map((t) => (
              <option key={t} value={t}>
                {names[t]}
              </option>
            ))}
          </select>
          {target && !value?.wanted && (
            <button
              className="cw-try"
              type="button"
              disabled={saving || disabled}
              onClick={() => submit({ vote: "bad", wanted: target }, true)}
            >
              Consultar {names[target].toLowerCase()} <ArrowRight />
            </button>
          )}
          {value?.wanted && <small>Gracias. El equipo puede revisar esta sugerencia.</small>}
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
