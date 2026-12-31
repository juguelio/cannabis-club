"use client";

import { useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  ChevronDown,
  CircleHelp,
  FlaskConical,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { api, errMsg } from "@/lib/client";
import {
  destinations,
  groupTitle,
  names,
  safeQuestion,
  title,
  webGroups,
  type Group,
  type Destination,
  type Scope,
  type Decision,
} from "@/lib/coco/quality";
import { interpret, type Answer } from "@/lib/coco/web";
import { isReview, orderExamples, orderHelp, orderPattern, orderReview, privateReview } from "@/lib/coco/web-review";
import { defaultDays, endpoint, profile, useWebReport } from "./web-pending";
import { normalize } from "@/lib/coco/rules";
import type { Learning } from "@/lib/coco/admin";
import "./quality.css";

const when = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "America/Argentina/Buenos_Aires",
});
const filters = ["Para revisar", "Repetidas", "Todas", "Aprobadas", "Archivadas"] as const;
const reasons = [
  { name: "Aclaraciones de pedido", matches: (g: Group) => g.question === orderReview },
  { name: "Consultas sin texto", matches: (g: Group) => g.question === privateReview },
  { name: "Sin respuesta", matches: (g: Group) => g.miss > 0 },
  { name: "No sirvió", matches: (g: Group) => g.bad > 0 },
  { name: "Repreguntas", matches: (g: Group) => g.repeats > 0 },
  { name: "Errores técnicos", matches: (g: Group) => g.errors > 0 },
];
const family = (g: Group) => g.proposed ?? g.active ?? g.original;
function related(groups: Group[]) {
  const stats = new Map<string, { variants: Set<string>; signals: number }>();
  for (const g of groups) {
    const topic = family(g);
    if (!topic || !g.recent) continue;
    const row = stats.get(topic) ?? { variants: new Set<string>(), signals: 0 };
    row.variants.add(g.question);
    row.signals += g.recent;
    stats.set(topic, row);
  }
  return [...stats].filter(([, row]) => row.variants.size > 1).sort((a, b) => b[1].signals - a[1].signals);
}
type Props = { learning?: Learning; select?: (tab: string) => void; focus?: Group };
export function QualityBoard({ learning, select, focus }: Props) {
  const [focused, setFocused] = useState(focus);
  const [days, setDays] = useState(defaultDays);
  const [scope, setScope] = useState<Scope | "">("");
  const { report, error, refresh: reload } = useWebReport(true, scope, days);
  const [notice, notify] = useState("");
  const [filter, setFilter] = useState<string>(filters[0]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [limit, setLimit] = useState(12);
  function refresh(note = "") {
    notify(note);
    setFocused(undefined);
    setSelected("");
    setLimit(12);
    reload();
  }
  const data = report ? webGroups(report) : [];
  const topics = related(data);
  const byReason = reasons.find((r) => r.name === reason);
  const matching = data.filter((g) => {
    if (byReason && !byReason.matches(g)) return false;
    if (selected && family(g) !== selected) return false;
    if (filter === filters[0] && !g.recent) return false;
    if (filter === filters[1] && g.total < 2) return false;
    if (filter === filters[2] && !g.total) return false;
    if (filter === filters[3] && g.state !== "approved") return false;
    if (filter === filters[4] && (g.state !== "dismissed" || g.recent)) return false;
    if (g.question === orderReview) {
      const pattern = orderPattern(search, g.scope === "ADMIN");
      if (pattern) return g.variants?.some((v) => v.label === orderExamples[pattern]);
    }
    return normalize(
      [
        groupTitle(g),
        g.variants?.map((v) => v.label).join(" "),
        g.proposed && names[g.proposed],
        g.original && title(g.original),
        g.active && names[g.active],
      ].join(" "),
    ).includes(normalize(search));
  });
  if (filter === filters[1]) matching.sort((a, b) => b.total - a.total);
  const count = data.filter((g) => g.recent).length;
  if (focused) {
    const current = data.find((g) => g.scope === focused.scope && g.question === focused.question);
    return (
      <div className="cq">
        <section className="panel cq-queue cq-focused">
          <div className="cq-row">
            <h3>Para revisar · {days} días</h3>
            <button className="btn btn-sm btn-quiet" onClick={() => setFocused(undefined)}>
              Ver todos los casos
            </button>
          </div>
          {error ? (
            <p role="alert">{error}</p>
          ) : !report ? (
            <p role="status">Actualizando el caso…</p>
          ) : current ? (
            <Review key={current.revision} group={current} refresh={refresh} />
          ) : (
            <p>Este caso ya no aparece en el período seleccionado.</p>
          )}
        </section>
        {report && <Probe rules={data} scope={focused.scope} locked />}
      </div>
    );
  }
  return (
    <div className="cq">
      <section className="panel cq-report">
        <div className="cq-row">
          <div>
            <h2>
              <TrendingUp />
              Para mejorar
            </h2>
            <p>Mascota y consultas de la web</p>
          </div>
          <div className="cq-actions">
            <select
              className="input"
              aria-label="Perfil de las consultas"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value as Scope | "");
                refresh();
              }}
            >
              <option value="">Ambos perfiles</option>
              <option value="SOCIO">Portal de socios</option>
              <option value="ADMIN">Administración</option>
            </select>
            <select
              className="input"
              aria-label="Período web"
              value={days}
              onChange={(e) => {
                setDays(Number(e.target.value));
                refresh();
              }}
            >
              <option value={7}>Últimos 7 días</option>
              <option value={30}>Últimos 30 días</option>
            </select>
            <button className="btn btn-quiet btn-sm" onClick={() => refresh()} aria-label="Actualizar mejoras">
              <RefreshCw />
            </button>
          </div>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : !report ? (
          <p role="status">Consultando la actividad de Coco…</p>
        ) : (
          <>
            <div className="cq-counters">
              {(
                [
                  ["total", "Consultas"],
                  ["miss", "Sin respuesta"],
                  ["bad", "No sirvieron"],
                  ["repeats", "Repreguntas"],
                  ["good", "Sirvieron"],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <span>{label}</span>
                  <b>{report.counts[key]}</b>
                  <small>Antes · {report.previous[key]}</small>
                </div>
              ))}
            </div>
            <p>
              Desde el {when.format(new Date(report.from))}, comparado con los {days} días anteriores. Una consulta puede
              tener varias señales. {report.counts.errors > 0 && "Fallos técnicos · " + report.counts.errors + "."}
            </p>
            <details>
              <summary>Cómo se cuentan las consultas</summary>
              <p>
                Una repregunta repite una frase entre las cuatro consultas anteriores de esa pantalla. Puede ser una
                verificación. Si alguien marca que no le sirvió o indica que buscaba otro tema, se cuenta una negativa.
                Las respuestas sin evaluar no cuentan como aciertos. Se agrupan las variantes normalizadas por perfil. Los
                casos con más señales recientes aparecen primero.
              </p>
              <p>
                Las aclaraciones sobre pedidos se agrupan por perfil y se muestran con ejemplos sin datos reales. Hay{" "}
                {report.omitted} consultas sin frase. Si hubo un problema, aparecen en «Consultas sin texto». No se
                guardan conversaciones, referencias individuales ni detalles de pedidos.
              </p>
            </details>
          </>
        )}
      </section>
      {report && <Probe rules={data} scope={scope || "ADMIN"} locked={!!scope} key={scope} />}
      <section className="panel cq-queue">
        <div className="cq-row">
          <h3>Casos de la web</h3>
          <div className="cq-actions">
            <select
              className="input"
              aria-label="Motivo de revisión"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setSelected("");
                setLimit(12);
              }}
            >
              <option value="">Todos los motivos</option>
              {reasons.map((r) => (
                <option key={r.name}>{r.name}</option>
              ))}
            </select>
            <label className="cq-search">
              <Search />
              <input
                className="input"
                type="search"
                aria-label="Buscar pregunta o tema"
                placeholder="Buscar pregunta o tema"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setLimit(12);
                }}
              />
            </label>
          </div>
        </div>
        {topics.length > 0 && (
          <div className="cq-topics">
            <h4>Distintas formas de preguntar lo mismo</h4>
            <p>Elegí un tema sugerido para revisar las frases relacionadas. Cada una se aprueba por separado.</p>
            <div className="cq-tabs">
              {topics.map(([topic, row]) => (
                <button
                  key={topic}
                  aria-pressed={selected === topic}
                  onClick={() => {
                    setSelected(selected === topic ? "" : topic);
                    setReason("");
                    setFilter(filters[0]);
                    setSearch("");
                    setLimit(12);
                  }}
                >
                  {title(topic)} · {row.variants.size} frases · {row.signals} consultas para revisar
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="cq-tabs">
          {filters.map((f, i) => (
            <button
              key={f}
              onClick={() => {
                setFilter(f);
                setSelected("");
                setLimit(12);
              }}
              aria-pressed={filter === f}
            >
              {f}
              {!i ? " (" + count + ")" : ""}
            </button>
          ))}
        </div>
        {notice && (
          <p role="status" className="cq-success">
            <BadgeCheck />
            {notice}
          </p>
        )}
        {report && !matching.length && (
          <div className="cq-empty">
            <CircleHelp />
            <strong>
              {filter === filters[0] && !search && !selected && !reason
                ? "No hay preguntas pendientes de revisión"
                : "Sin coincidencias"}
            </strong>
            <p>
              {!report.counts.total
                ? "Acá van a aparecer las consultas nuevas de la web."
                : "Podés ver otras preguntas cambiando el filtro o el período."}
            </p>
          </div>
        )}
        {matching.slice(0, limit).map((g) => (
          <Review key={g.scope + g.question + g.revision} group={g} refresh={refresh} />
        ))}
        {matching.length > limit && (
          <button className="btn btn-quiet" onClick={() => setLimit((n) => n + 12)}>
            Ver más preguntas
          </button>
        )}
      </section>
      {select && <WhatsappTrends learning={learning} select={select} />}
    </div>
  );
}

function Review({ group: g, refresh }: { group: Group; refresh: (note: string) => void }) {
  const protectedCase = isReview(g.question);
  const [target, setTarget] = useState<Destination | "">(g.proposed ?? "");
  const [confirm, setConfirm] = useState<Decision>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const decide = async (state: Decision) => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await api(endpoint, {
        body: {
          scope: g.scope,
          question: g.question,
          revision: g.revision,
          state,
          topic: state === "approved" ? target : undefined,
        },
      });
      refresh(
        protectedCase
          ? state === "open"
            ? "Caso reabierto."
            : "Caso revisado. Las nuevas consultas con señales volverán a aparecer."
          : state === "approved"
            ? "Mejora aprobada para " + profile[g.scope] + "."
            : state === "open"
              ? "Se restauró la interpretación original."
              : "Pregunta archivada. Si vuelve a fallar, aparecerá otra vez.",
      );
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  };
  return (
    <article className="cq-case">
      <div className="cq-row">
        <div>
          <span className="cq-label">
            {profile[g.scope]} · {when.format(new Date(g.last))}
          </span>
          <h4>{protectedCase ? groupTitle(g) : "¿" + g.question + "?"}</h4>
        </div>
        <div className="cq-times">
          <b>
            {g.total} {g.total === 1 ? "vez" : "veces"}
          </b>
          <small>Antes · {g.previous}</small>
        </div>
      </div>
      <div className="cq-signals">
        {protectedCase && <span className="cq-status">{g.recent ? g.recent + " para revisar" : "Revisado"}</span>}
        {!!g.miss && <span>{g.miss} sin respuesta</span>}
        {!!g.bad && (
          <span>
            {g.bad} {g.bad === 1 ? "negativa" : "negativas"}
          </span>
        )}
        {!!g.repeats && (
          <span>
            {g.repeats} {g.repeats === 1 ? "repregunta" : "repreguntas"}
          </span>
        )}
        {!!g.errors && (
          <span>
            {g.errors} {g.errors === 1 ? "error técnico" : "errores técnicos"}
          </span>
        )}
        {!!g.good && (
          <span>
            {g.good} {g.good === 1 ? "positiva" : "positivas"}
          </span>
        )}
      </div>
      {protectedCase ? (
        <PrivateDetails group={g} />
      ) : (
        <div className="cq-comparison">
          <div>
            <small>{g.active ? "Regla aprobada" : "Respuesta más frecuente"}</small>
            <strong>{title(g.active || g.original)}</strong>
          </div>
          <ArrowRight />
          <div>
            <small>
              {g.support
                ? "Elegida por usuarios · " + g.support + (g.support === 1 ? " vez" : " veces")
                : "Sugerencia de Coco"}
            </small>
            <strong>
              {g.proposed
                ? names[g.proposed]
                : g.errors && !g.miss
                  ? "Revisar el servicio"
                  : g.active
                    ? "Revisar el resultado"
                    : "Elegir el tema correcto"}
            </strong>
          </div>
        </div>
      )}
      {g.before > 0 && (
        <p>
          {protectedCase ? "Desde la última revisión" : "Después del cambio"} · {g.total - g.before} consultas y{" "}
          {g.recent} con señales para revisar.
        </p>
      )}
      {protectedCase ? (
        <div className="cq-actions">
          {g.recent > 0 && (
            <button className="btn btn-sm" disabled={busy} onClick={() => decide("dismissed")}>
              <BadgeCheck />
              Marcar como revisado
            </button>
          )}
          {g.state === "dismissed" && (
            <button className="btn btn-sm btn-quiet" disabled={busy} onClick={() => decide("open")}>
              {g.recent ? "Reabrir anteriores" : "Reabrir"}
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      ) : (
        <details>
          <summary>
            <ChevronDown />
            Revisar y enseñar
          </summary>
          <p>
            Solo cambia esta frase normalizada en {profile[g.scope]}. Coco consulta los datos vigentes con los permisos de
            quien pregunta. No se envían mensajes.
          </p>
          <div className="cq-actions">
            <select
              className="input"
              disabled={busy}
              value={target}
              aria-label="Consulta correcta"
              onChange={(e) => {
                setTarget(e.target.value as Destination);
                setConfirm(undefined);
              }}
            >
              <option value="">Elegí una consulta</option>
              {destinations(g.scope).map((t) => (
                <option key={t} value={t}>
                  {names[t]}
                </option>
              ))}
            </select>
            <button
              className="btn btn-sm"
              disabled={!target || target === g.active || busy}
              onClick={() => setConfirm("approved")}
            >
              Aprobar asociación
            </button>
            {g.state !== "open" && (
              <button className="btn btn-sm btn-quiet" disabled={busy} onClick={() => setConfirm("open")}>
                {g.active ? "Deshacer asociación" : "Reabrir"}
              </button>
            )}
            {!g.active && (g.state !== "dismissed" || g.recent > 0) && (
              <button className="btn btn-sm btn-quiet" disabled={busy} onClick={() => setConfirm("dismissed")}>
                Archivar
              </button>
            )}
          </div>
          {confirm && (
            <div className="cq-confirm">
              <strong>
                {confirm === "approved"
                  ? "¿Usar «" + title(target) + "» para esta pregunta?"
                  : confirm === "open"
                    ? "¿Volver a la interpretación original?"
                    : "¿Archivar sin cambiar la respuesta?"}
              </strong>
              <div className="cq-actions">
                <button className="btn btn-sm" disabled={busy} onClick={() => decide(confirm)}>
                  Confirmar
                </button>
                <button className="btn btn-sm btn-quiet" disabled={busy} onClick={() => setConfirm(undefined)}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </details>
      )}
    </article>
  );
}

function PrivateDetails({ group: g }: { group: Group }) {
  const order = g.question === orderReview;
  return (
    <div className="cq-private">
      <div className="cq-variants">
        <div>
          <b>{order ? "Formas de pedir" : "Señal disponible"}</b>
          <small>Pendientes / total</small>
        </div>
        {g.variants?.map((v) => (
          <div key={v.label}>
            <span>
              {v.label}
              {Object.keys(v.selections).length > 0 && (
                <small>
                  Eligieron{" "}
                  {Object.entries(v.selections)
                    .map(([name, count]) => "«" + name + "» × " + count)
                    .join(" · ")}
                </small>
              )}
            </span>
            <b>
              {v.recent} / {v.total}
            </b>
          </div>
        ))}
      </div>
      {order && (
        <div className="cq-response">
          <b>COCO pidió una aclaración</b>
          <p>{orderHelp(g.scope === "ADMIN").text}</p>
        </div>
      )}
      <p>
        <ShieldCheck />
        {order
          ? "Los ejemplos ocultan cantidades y variedades. Revisar el caso no crea pedidos ni cambia la respuesta."
          : "Por privacidad no se guardó la frase. Solo se muestran consultas con señales de un problema. No se puede enseñar una respuesta sin conocer la pregunta."}
      </p>
    </div>
  );
}

function Probe({ rules, scope, locked }: { rules: Group[]; scope: Scope; locked: boolean }) {
  const [input, setInput] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [as, setAs] = useState(scope);
  const key = safeQuestion(input);
  const rule = key ? rules.find((g) => g.scope === as && g.question === key && g.active) : undefined;
  const pattern = orderPattern(input, as === "ADMIN");
  const topic = pattern ? undefined : (rule?.active ?? interpret(input, as === "ADMIN")?.topic);
  const check = async () => {
    if (busy || !topic || as !== "ADMIN" || !destinations(as).some((t) => t === topic)) return;
    setBusy(true);
    setFailure("");
    try {
      setAnswer(await api<Answer>("/api/coco/interno", { body: { topic } }));
    } catch (err) {
      setFailure(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="panel cq-probe">
      <summary>
        <FlaskConical />
        Probar una pregunta sin contarla
      </summary>
      <p>
        Podés ver el tema que reconoce Coco. En modo socio nunca se abre una cuenta. Las pruebas no generan estadísticas
        ni pedidos.
      </p>
      <div className="cq-actions">
        <select
          className="input"
          value={as}
          aria-label="Probar como"
          disabled={busy || locked}
          onChange={(e) => {
            setAs(e.target.value as Scope);
            setAnswer(undefined);
            setFailure("");
          }}
        >
          <option value="ADMIN">Administración</option>
          <option value="SOCIO">Portal de socios</option>
        </select>
        <input
          className="input"
          disabled={busy}
          aria-label="Pregunta de prueba web"
          placeholder="¿Qué hay par pedir hoy?"
          value={input}
          maxLength={200}
          onChange={(e) => {
            setInput(e.target.value);
            setAnswer(undefined);
            setFailure("");
          }}
        />
      </div>
      {!!input.trim() && (
        <div className="cq-row">
          <strong>
            {pattern ? "Pedidos · Aclarar la intención" : title(topic ?? null)}{" "}
            {rule && !pattern ? "· Asociación aprobada" : ""}
          </strong>
          {topic && as === "ADMIN" && destinations(as).some((t) => t === topic) && (
            <button className="btn btn-sm btn-quiet" disabled={busy} onClick={check}>
              Ver respuesta actual
            </button>
          )}
        </div>
      )}
      {pattern && (
        <div className="cq-response">
          <b>{orderExamples[pattern]}</b>
          <p>{orderHelp(as === "ADMIN").text}</p>
        </div>
      )}
      {answer && (
        <div className="cq-confirm">
          <p>{answer.text}</p>
          {answer.rows?.map((r, i) => (
            <p key={i}>
              {r.label} · {r.value}
            </p>
          ))}
        </div>
      )}
      {failure && <p role="alert">{failure}</p>}
    </details>
  );
}

function WhatsappTrends({ learning, select }: { learning?: Learning; select: (tab: string) => void }) {
  const current = learning?.current,
    previous = learning?.previous;
  return (
    <section className="panel cq-report">
      <div className="cq-row">
        <h3>
          <MessageCircle />
          WhatsApp · Esta semana
        </h3>
        <button className="btn btn-sm btn-quiet" onClick={() => select("Rendimiento")}>
          Ver informe <ArrowRight />
        </button>
      </div>
      {!current ? (
        <p>Esperando el informe del motor local…</p>
      ) : (
        <>
          <p>
            {current.wrong} automáticas marcadas como incorrectas · {current.repeated} respuestas repetidas ·{" "}
            {current.unlisted} sin frase publicable.
          </p>
          <div className="cq-wa">
            {(
              [
                ["questions", "Sin respuesta", "Conocimiento"],
                ["fixes", "Correcciones del equipo", "Correcciones"],
                ["lost", "Pérdidas de contexto", "Rendimiento"],
              ] as const
            ).map(([kind, heading, tab]) => (
              <div key={kind}>
                <h4>{heading}</h4>
                {current[kind].length ? (
                  current[kind].slice(0, 5).map((row) => {
                    const prior = previous?.[kind].find((p) => p.text === row.text);
                    return (
                      <div key={row.text}>
                        <span>{row.text}</span>
                        <strong>×{row.count}</strong>
                        {prior && <small>Semana anterior · {prior.count}</small>}
                      </div>
                    );
                  })
                ) : (
                  <p>Sin casos en el informe.</p>
                )}
                <button className="btn btn-sm btn-quiet" onClick={() => select(tab)}>
                  Ir a {tab}
                </button>
              </div>
            ))}
          </div>
          <p>
            Estas cifras vienen del motor de WhatsApp y se revisan en su catálogo. Los cambios de la web no afectan ese
            canal.
          </p>
        </>
      )}
    </section>
  );
}
