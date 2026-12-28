"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  ClipboardList,
  HelpCircle,
  MessageCircle,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, errMsg } from "@/lib/client";
import { adminExamples, interpret, memberExamples, type Answer, type Draft } from "@/lib/coco/web";
import { AssistedOrder } from "./web-order";
import "./web.css";

type Turn = { question: string; answer: Answer; topic?: string; time: string };
type Props = { admin: true; memberId?: never } | { admin?: false; memberId: string };
const time = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "America/Argentina/Buenos_Aires",
});
export function WebAssistant({ admin = false, memberId }: Props) {
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>();
  const box = useRef<HTMLDivElement>(null);
  const prompts = admin ? adminExamples : memberExamples;
  const last = turns.at(-1);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [draft]);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [last, busy, draft]);

  async function ask(raw: string) {
    const question = raw.trim();
    if (!question || busy) return;
    setBusy(true);
    setText("");
    const query = interpret(question, admin, last?.topic);
    let answer: Answer;
    try {
      answer = query
        ? await api<Answer>(admin ? "/api/coco/interno" : "/api/portal/coco", {
            body: admin ? query : { ...query, expectedAccount: memberId },
          })
        : {
            title: "¿Me das un poco más de detalle?",
            text: admin
              ? "Podés elegir una consulta de la lista, escribir «legajo» y su número o «pedido» y el código completo. Desde acá solo puedo hacer consultas."
              : "Puedo ayudarte con tu propia cuenta y a preparar un pedido. Probá con una de las opciones o escribime, por ejemplo, «¿Cuánto cupo me queda?».",
          };
    } catch (error) {
      answer = { title: "No pude consultar la web", text: errMsg(error) };
    } finally {
      setBusy(false);
    }
    if (!admin && answer.draft) setDraft(answer.draft);
    const turn = {
      question,
      answer: { ...answer, draft: undefined },
      topic: query?.topic,
      time: time.format(new Date()),
    };
    setTurns((t) => [...t.slice(-15), turn]);
  }
  if (draft && memberId) return <AssistedOrder initial={draft} memberId={memberId} close={() => setDraft(undefined)} />;
  return (
    <div className="cw">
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
      <section className="panel cw-frame">
        <div className="cw-main">
          <div className="cw-heading">
            <span className="cw-mark">
              <Bot />
            </span>
            <div>
              <h1>{admin ? "Coco · Consultas internas" : "Coco · Mi portal"}</h1>
              <p>{admin ? "Información del Club" : "Asistente del socio"}</p>
            </div>
            {!!turns.length && (
              <button
                className="btn btn-quiet btn-sm"
                disabled={busy}
                onClick={() => {
                  setTurns([]);
                  setText("");
                }}
              >
                <X />
                Limpiar
              </button>
            )}
          </div>
          <div className="cw-thread" ref={box} role="log" aria-label="Consultas a Coco">
            <div className="cw-message">
              <strong>{admin ? "¿Qué querés revisar?" : "¡Hola! ¿En qué te doy una mano?"}</strong>
              <p>
                {admin
                  ? "Consultá datos actuales del Club. Para una ficha, escribí «legajo» y su número. Para un pedido, pegá su código después de «pedido»."
                  : "Podés consultar tus datos, ver cómo va un pedido o armar uno nuevo. Solo se reserva cuando vos lo confirmás."}
              </p>
            </div>
            {turns.map(({ question, answer, time }, index) => (
              <div className="cw-turn" key={index}>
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
                  <div className="cw-links">
                    {answer.links?.map((l) => (
                      <Link key={l.href} href={l.href}>
                        {l.label}
                        <ArrowRight />
                      </Link>
                    ))}
                    <time>{time}</time>
                  </div>
                </div>
              </div>
            ))}
            {busy && (
              <div className="cw-message" role="status">
                Consultando la web del Club…
              </div>
            )}
          </div>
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
              onChange={(e) => setText(e.target.value)}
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
        <aside className="cw-topics">
          <h2>
            <MessageCircle />
            Consultas rápidas
          </h2>
          <div>
            {prompts.map((example, i) => (
              <button key={example} className={i === 0 ? "cw-first" : ""} onClick={() => ask(example)} disabled={busy}>
                {i === 0 && <ClipboardList />}
                {example}
                <ArrowRight />
              </button>
            ))}
          </div>
          <small>
            <HelpCircle />
            El historial de esta pantalla se borra al salir. No se envía a WhatsApp.
          </small>
        </aside>
      </section>
    </div>
  );
}
