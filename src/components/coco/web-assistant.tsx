"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ListFilter,
  Trash2,
  ClipboardList,
  HelpCircle,
  MessageCircle,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, errMsg } from "@/lib/client";
import { WebRating } from "./web-rating";
import { WebVisits } from "./web-visits";
import { visitFollowUp, visitPreference } from "@/lib/coco/visits";
import { names, safeQuestion, type Destination, type QualityAnswer } from "@/lib/coco/quality";
import { normalize } from "@/lib/coco/rules";
import { memberHome, memberPrompt, mentionedVariety, requestedGrams, type PortalTarget } from "@/lib/coco/portal";
import { adminExamples, interpret, memberExamples, type Answer, type Draft } from "@/lib/coco/web";
import { AssistedOrder } from "./web-order";
import { CocoMascot, type CocoAction } from "./mascot";
import { useCocoMotion } from "./use-coco-motion";
import "./web.css";

type Turn = {
  question: string;
  answer: Answer;
  quality?: Omit<QualityAnswer, "answer">;
  topic?: string;
  time: string;
  preferred?: string;
};
type Props = (
  | { admin: true; memberId?: never; initial?: never }
  | { admin?: false; memberId: string; initial?: { target: PortalTarget; answer: Answer } }
) & { floating?: boolean; onMotion?: (action: CocoAction) => void };
const time = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
});
function orderDraft(draft: Draft, { gramos, variedad }: PortalTarget) {
  return gramos ? { ...draft, requestedGrams: Number(gramos), requestedVariety: variedad } : draft;
}

export function WebAssistant({ admin = false, memberId, floating = false, initial, onMotion }: Props) {
  const router = useRouter();
  const [motion, play] = useCocoMotion(initial?.target.tema ?? "saludo");
  const animate = onMotion ?? play;
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>(
    initial && !initial.answer.draft
      ? [{ question: memberPrompt[initial.target.tema], topic: initial.target.tema, answer: initial.answer, time: "" }]
      : [],
  );
  const [showTopics, setShowTopics] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | undefined>(
    () => initial?.answer.draft && orderDraft(initial.answer.draft, initial.target),
  );
  const box = useRef<HTMLDivElement>(null);
  const visitDay = useRef<string | undefined>(undefined);
  const prompts = admin ? adminExamples : memberExamples;
  const last = turns.at(-1);
  useEffect(() => {
    if (!floating) window.scrollTo(0, 0);
  }, [draft, floating]);
  useEffect(() => {
    const log = box.current;
    if (!log) return;
    const turn = log.lastElementChild;
    if (turn && (floating || last?.answer.week) && last && !busy && turn.clientHeight > log.clientHeight - 24) {
      log.scrollTop += turn.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    } else log.scrollTop = !last && !busy ? 0 : log.scrollHeight;
  }, [last, busy, draft, showTopics, floating]);

  function clear() {
    animate("limpiar");
    setTurns([]);
    setText("");
    setShowTopics(true);
  }

  async function ask(raw: string, shortcut = false, direct?: Destination) {
    const question = raw.trim();
    if (!question || busy) return;
    const query = direct ? { topic: direct } : interpret(question, admin, last?.topic);
    const gramos = query?.topic === "armar" ? requestedGrams(question) : undefined;
    if (floating && !admin && query?.topic === "armar" && !gramos) {
      animate("armar");
      router.push(memberHome({ tema: "armar" }));
      return;
    }
    const phrase = normalize(question)
      .replace(/\bcoco\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const thanks = /^(?:(?:muchas |mil )?gracias|se agradece|gracias por la ayuda|sos un genio)$/.test(phrase);
    const greeting =
      /^(?:hola |buenas )?(?:hola|buenas|buen dia|buenas tardes|buenas noches|como andas|que onda|como va|como estas|todo bien)$/.test(
        phrase,
      );
    if (query) animate("busca");
    setBusy(true);
    setText("");
    setShowTopics(false);
    let answer: Answer;
    let topic = query?.topic;
    let quality: Omit<QualityAnswer, "answer"> | undefined;
    try {
      if (!query && (thanks || greeting)) {
        answer = thanks
          ? { title: "¡De nada!", text: "Cuando necesites una mano, acá estoy." }
          : { title: "¡Hola! Soy Coco.", text: "¿Qué querés consultar hoy?" };
      } else if (query && (topic === "pedido" || topic === "legajo" || topic === "armar")) {
        answer = await api<Answer>(admin ? "/api/coco/interno" : "/api/portal/coco", {
          body: admin ? query : { ...query, expectedAccount: memberId },
        });
      } else {
        // La pregunta completa queda en este componente. Enviamos solo términos
        // permitidos y nunca referencias del legajo ni detalles del pedido.
        const key = shortcut ? null : safeQuestion(question);
        const repeated = !!key && turns.slice(-4).some((t) => safeQuestion(t.question) === key);
        const { answer: result, ...review } = await api<QualityAnswer>(
          admin ? "/api/coco/interno/calidad" : "/api/portal/coco/calidad",
          {
            body: { action: "ask", expectedAccount: memberId, topic: topic ?? null, question: key, repeated },
          },
        );
        topic = review.topic;
        answer = result;
        quality = review;
      }
      animate(topic ?? (thanks ? "gracias" : greeting ? "saludo" : "ayuda"));
    } catch (error) {
      animate("ayuda");
      answer = { title: "No pude consultar la web", text: errMsg(error) };
    } finally {
      setBusy(false);
    }
    if (!admin && answer.draft) {
      const variedad =
        gramos &&
        mentionedVariety(
          question,
          answer.draft.options.map((v) => v.nombre),
        );
      const target: PortalTarget = { tema: "armar", gramos, variedad };
      if (floating) {
        router.push(memberHome(target));
        return;
      }
      setDraft(orderDraft(answer.draft, target));
    }
    const preferred =
      answer.week && last?.answer.week && visitFollowUp(question)
        ? (visitDay.current ?? visitPreference(last.question, last.answer.week.days, last.preferred).day.date)
        : undefined;
    visitDay.current = undefined;
    const turn = {
      preferred,
      question,
      answer: { ...answer, draft: undefined },
      topic,
      quality,
      time: time.format(new Date()),
    };
    setTurns((t) => [...t.slice(-15), turn]);
  }
  if (draft && memberId) return <AssistedOrder initial={draft} memberId={memberId} close={() => setDraft(undefined)} />;
  const topics = prompts.map((example, i) => (
    <button
      type="button"
      key={example}
      className={i === 0 ? "cw-first" : ""}
      onClick={() => ask(example, true)}
      disabled={busy}
    >
      {i === 0 && <ClipboardList />}
      {example}
      {!floating && <ArrowRight />}
    </button>
  ));
  return (
    <div className="cw">
      {!floating && (
        <div className="cw-back">
          <Link href={admin ? "/coco" : "/portal"}>
            <ArrowLeft />
            {admin ? "Volver a COCO" : "Volver al portal"}
          </Link>
          <span>
            <ShieldCheck />
            {admin ? "Solo ADMIN · Lectura" : "Sesión privada"}
          </span>
        </div>
      )}
      <section className="panel cw-frame">
        <div className="cw-main">
          {!floating && (
            <div className="cw-heading">
              <CocoMascot {...motion} />
              <div>
                <h1>{admin ? "Coco · Consultas internas" : "Coco · Mi portal"}</h1>
                <p>{admin ? "Información del Club" : "Asistente del socio"}</p>
              </div>
              {!!turns.length && (
                <button className="btn btn-quiet btn-sm" disabled={busy} onClick={clear}>
                  <X />
                  Limpiar
                </button>
              )}
            </div>
          )}
          <div className="cw-thread" ref={box} role="log" aria-label="Consultas a Coco">
            <div className="cw-message">
              <strong>{admin ? "¿Qué querés revisar?" : "¡Hola! ¿En qué te doy una mano?"}</strong>
              <p>
                {admin
                  ? "Consultá datos actuales del Club. Para una ficha, escribí «legajo» y su número. Para un pedido, pegá su código después de «pedido»."
                  : "Podés consultar tu cuenta, reservar un turno para ir a la sede o armar un pedido. Solo se reserva cuando vos lo confirmás."}
              </p>
            </div>
            {turns.map(({ question, answer, time, quality }, index) => (
              <div className="cw-turn" key={quality?.ticket ?? index}>
                <div className="cw-question">{question}</div>
                <div className="cw-message">
                  <h2>{answer.title}</h2>
                  <p>{answer.text}</p>
                  {!!answer.rows?.length && (
                    <dl>
                      {answer.rows.map((pair, i) => (
                        <div key={i}>
                          <dt>{pair.label}</dt>
                          <dd>
                            {admin && pair.orderId ? (
                              <button
                                type="button"
                                className="cw-lookup"
                                disabled={busy}
                                onClick={() => ask("Pedido " + pair.orderId)}
                              >
                                {pair.value}
                              </button>
                            ) : (
                              pair.value
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {memberId && answer.week && index === turns.length - 1 && (
                    <WebVisits
                      week={answer.week}
                      question={question}
                      memberId={memberId}
                      previous={turns[index].preferred}
                      busy={busy}
                      onDay={(date) => {
                        visitDay.current = date;
                      }}
                      onBusy={setBusy}
                      onReceipt={(receipt) => {
                        animate("listo");
                        setTurns((current) =>
                          current.map((t) => (t.answer === answer ? { ...t, answer: receipt } : t)),
                        );
                      }}
                    />
                  )}
                  {quality?.ticket && (
                    <WebRating
                      ticket={quality.ticket}
                      memberId={memberId}
                      disabled={busy}
                      unknown={quality.unknown}
                      suggestion={quality.suggestion}
                      consult={(t) => void ask(names[t], true, t)}
                    />
                  )}
                  <div className="cw-links">
                    {answer.links?.map((l) => (
                      <Link key={l.href} href={l.href}>
                        {l.label}
                        <ArrowRight />
                      </Link>
                    ))}
                    {time && <time>{time}</time>}
                  </div>
                </div>
              </div>
            ))}
            {busy && (
              <div className="cw-message" role="status">
                Consultando la web del Club…
              </div>
            )}
            {floating && showTopics && (
              <div className="cp-topics">
                <h2>Consultas rápidas</h2>
                <div>{topics}</div>
              </div>
            )}
          </div>
          {floating && !!turns.length && (
            <div className="cp-tools">
              <button
                type="button"
                aria-expanded={showTopics}
                onClick={() => {
                  setShowTopics((v) => !v);
                  animate(showTopics ? "reposo" : "saludo");
                }}
              >
                <ListFilter />
                Consultas rápidas
              </button>
              <button type="button" onClick={clear} disabled={busy}>
                <Trash2 />
                Limpiar
              </button>
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
            className="cw-composer"
          >
            <input
              className="input"
              value={text}
              onChange={(e) => {
                const value = e.target.value;
                if (!text || !value) animate(value ? "lee" : "reposo");
                setText(value);
              }}
              maxLength={260}
              autoComplete="off"
              aria-label="Pregunta para Coco"
              placeholder={admin ? "Ej. ¿Cuántos socios activos hay?" : "Preguntale a Coco…"}
            />
            <button className="btn" aria-label="Consultar" disabled={busy || !text.trim()}>
              <Send />
            </button>
          </form>
        </div>
        {!floating && (
          <aside className="cw-topics">
            <h2>
              <MessageCircle />
              Consultas rápidas
            </h2>
            <div>{topics}</div>
            <small>
              <HelpCircle />
              El chat se borra al salir. Para mejorar, contamos consultas y valoraciones sin identificarte. Solo
              agrupamos frases con vocabulario permitido.
            </small>
          </aside>
        )}
      </section>
    </div>
  );
}
