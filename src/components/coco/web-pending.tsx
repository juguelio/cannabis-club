"use client";

import { useEffect, useState } from "react";
import { Globe, MessagesSquare, ShieldCheck } from "lucide-react";
import { api, errMsg } from "@/lib/client";
import { groupTitle, webGroups, type Group, type Scope, type Summary } from "@/lib/coco/quality";
import { orderReview, privateReview } from "@/lib/coco/web-review";
import { Option } from "./center-ui";

export const defaultDays = 30;
export const endpoint = "/api/coco/aprendizaje";
export const profile = { ADMIN: "Administración", SOCIO: "Portal de socios" };

export function useWebReport(enabled: boolean, scope: Scope | "" = "", days = defaultDays) {
  const [report, setReport] = useState<Summary>();
  const [error, setError] = useState("");
  const [version, reload] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      running = false;
    async function update() {
      if (document.hidden || running) return;
      running = true;
      try {
        const result = await api<Summary>(endpoint + "?days=" + days + "&scope=" + scope);
        if (live) {
          setReport(result);
          setError("");
        }
      } catch (err) {
        if (live) setError(errMsg(err));
      } finally {
        running = false;
      }
    }
    void update();
    const timer = setInterval(update, 45000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
    };
  }, [enabled, scope, days, version]);

  function refresh() {
    setReport(undefined);
    setError("");
    reload((n) => n + 1);
  }
  return { report, error, refresh };
}

export type WebQueue = {
  pending?: Group[];
  open: (group?: Group) => void;
};

export function usePendingWeb(enabled: boolean) {
  const { report, error } = useWebReport(enabled);
  return report && !error ? webGroups(report).filter((g) => g.recent) : undefined;
}

export function WebPending({ pending, open }: WebQueue) {
  if (!pending)
    return (
      <Option
        icon={Globe}
        label="Revisión web"
        tone="blue"
        description="Consultar las preguntas de la web"
        click={() => open()}
      />
    );
  if (!pending.length) return null;
  return (
    <>
      <div className="kh-spread">
        <b>
          Web · {pending.length} {pending.length === 1 ? "caso" : "casos"}
        </b>
        <span className="kh-small">Últimos {defaultDays} días</span>
      </div>
      {pending.slice(0, 4).map((g) => {
        const note =
          g.question === privateReview
            ? "Sin frase por privacidad"
            : g.question === orderReview
              ? (g.variants?.length ?? 0) + ((g.variants?.length ?? 0) === 1 ? " forma de pedir" : " formas de pedir")
              : g.bad
                ? "No sirvió"
                : g.errors
                  ? "Error técnico"
                  : g.miss
                    ? "Sin respuesta"
                    : "Repregunta";
        return (
          <Option
            icon={g.question === privateReview ? ShieldCheck : g.question === orderReview ? MessagesSquare : Globe}
            key={g.scope + g.question}
            label={groupTitle(g)}
            tone="blue"
            description={profile[g.scope] + " · " + g.recent + (g.recent === 1 ? " consulta · " : " consultas · ") + note}
            click={() => open(g)}
          />
        );
      })}
      <button className="kh-text" type="button" onClick={() => open()}>
        Ver toda la revisión web
      </button>
    </>
  );
}
