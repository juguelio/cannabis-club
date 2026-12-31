"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Check,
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
import {
  alwaysSent, changeLabel, communicationChoice, communicationReceipt, communicationScope,
  type CommunicationPreference,
} from "@/lib/coco/communications";
import { pickupPreference, visitFollowUp, visitPreference } from "@/lib/coco/visits";
import { names, safeQuestion, type Destination, type QualityAnswer } from "@/lib/coco/quality";
import { normalize, questionKey } from "@/lib/coco/rules";
import { clarification, correctsMeaning, isMeaning } from "@/lib/coco/language";
import { contextLifetime, contextTopic, memberHome, memberPrompt, mentionedVariety, orderChoice, requestedGrams, type PortalTarget } from "@/lib/coco/portal";
import { orderPattern } from "@/lib/coco/web-review";
import { adminExamples, interpret, memberExamples, memberPair, type Answer, type Draft } from "@/lib/coco/web";
import { AssistedOrder } from "./web-order";
import { CocoMascot, type CocoAction } from "./mascot";
import { useCocoMotion } from "./use-coco-motion";
import "./web.css";

type Turn = {
  question: string;
  bubble?: string;
  answer: Answer;
  quality?: Omit<QualityAnswer, "answer">;
  topic?: string;
  at: number;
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
// Permite reconocer el texto exacto enseñado por administración aunque no
// pertenezca al vocabulario estadístico. Nunca se registra en los eventos.
async function lookupKey(text:string) {
  if(!globalThis.crypto?.subtle || text.length>260 || /[@<>]|\d(?:[ .-]*\d){5,}/.test(text))return;
  const bytes=new TextEncoder().encode(questionKey(text));
  const hash=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
function orderDraft(draft: Draft, { gramos, variedad, fecha, hora }: PortalTarget) {
  return {
    ...draft,
    ...(gramos && { requestedGrams: Number(gramos), requestedVariety: variedad }),
    ...((fecha || hora) && { pickup: { fecha, hora } }),
  };
}

export function WebAssistant({ admin = false, memberId, floating = false, initial, onMotion }: Props) {
  const router = useRouter();
  const [motion, play] = useCocoMotion(initial?.target.tema ?? "saludo");
  const animate = onMotion ?? play;
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>(() =>
    initial && !initial.answer.draft
      ? [{ question: memberPrompt[initial.target.tema], topic: initial.target.tema, answer: initial.answer, time: "", at: Date.now() }]
      : [],
  );
  const [showTopics, setShowTopics] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmOffer, setConfirmOffer] = useState<string>();
  const savingPreference = useRef(false);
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
    const preference = !busy && last?.answer.communications && turn?.querySelector(".cw-message");
    if (preference) {
      log.scrollTop += preference.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    } else if (turn?.previousElementSibling && last?.bubble === "" && !busy) {
      log.scrollTop += turn.previousElementSibling.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    } else if (turn && (floating || last?.answer.week) && last && !busy && turn.clientHeight > log.clientHeight - 24) {
      log.scrollTop += turn.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    } else log.scrollTop = !last && !busy ? 0 : log.scrollHeight;
  }, [last, busy, draft, showTopics, floating, confirmOffer]);

  function clear() {
    setConfirmOffer(undefined);
    visitDay.current = undefined;
    animate("limpiar");
    setTurns([]);
    setText("");
    setShowTopics(true);
  }

  async function preferenceAction(current: CommunicationPreference, change: boolean, question: string) {
    if (busy || savingPreference.current || !memberId || last?.answer.communications !== current) return;
    setText("");
    setConfirmOffer(undefined);
    setShowTopics(false);
    let answer: Answer = {title:"Sin cambios",text:"Dejamos tu preferencia como está. "+alwaysSent};
    if (change) {
      savingPreference.current = true;
      setBusy(true);
      try {
        const result = await api<CommunicationPreference>("/api/portal/coco/avisos", { body: {
          expectedAccount: memberId, confirmed: true, enabled: !current.enabled,
          offer: current.offer, expires: current.expires,
        } });
        if (result.enabled !== !current.enabled) throw Error("No se pudo verificar la preferencia.");
        answer = { title:"Preferencia guardada", text:communicationReceipt(result.enabled) };
        animate("listo");
      } catch {
        answer = {title:"No pude confirmar el cambio",text:"Volvé a consultar Mis comunicaciones para ver el estado actual."};
      } finally {
        savingPreference.current = false;
        setBusy(false);
      }
    }
    const now = new Date();
    const turn = {question, answer, topic:"avisos" as const, at: now.getTime(), time: time.format(now)};
    setTurns(t=>[...t.slice(-15),turn]);
  }

  async function ask(raw: string, shortcut = false, direct?: Destination) {
    const question = raw.trim();
    if (!question || busy) return;
    setConfirmOffer(undefined);
    const current = !admin && !shortcut && !direct ? last?.answer.communications : undefined;
    if (current) {
      const choice = communicationChoice(question, normalize(question));
      if (choice === "keep") return preferenceAction(current,false,question);
      if (choice && choice === (current.enabled ? "disable" : "enable")) {
        setText("");
        setConfirmOffer(current.offer);
        return;
      }
      if (choice) direct = "avisos";
    }
    const now = new Date().getTime();
    const recent = turns.filter((turn) => turn.topic && now - turn.at < contextLifetime).slice(-6).reverse();
    const pattern = !direct && !shortcut ? orderPattern(question, admin) : undefined;
    const previous = contextTopic(questionKey(question), recent.map((t) => t.topic!));
    const pair = !admin && !direct ? memberPair(question, previous) : undefined;
    const pending = !admin && !direct && !shortcut && last?.quality &&
      (last.quality.clarify || (last.quality.interpreted && correctsMeaning(question))) && now - last.at < contextLifetime
      ? last.quality : undefined;
    const clarified = pending && clarification(question, isMeaning(pending.suggestion) ? pending.suggestion : undefined);
    const query = pattern ? null : direct ? { topic: direct } : clarified ? { topic: clarified } : interpret(question, admin, previous);
    if (last?.quality?.orderHelp && last.quality.ticket && now - last.at < contextLifetime) {
      const choice = shortcut ? query?.topic : orderChoice(questionKey(question));
      if (choice && choice === query?.topic && (choice === "armar" || choice === "pedidos" || choice === "historial")) {
        void api(admin ? "/api/coco/interno/calidad" : "/api/portal/coco/calidad", {
          body: { action: "choice", expectedAccount: memberId, ticket: last.quality.ticket, choice: choice === "armar" ? "nuevo" : choice },
        }).catch(() => undefined);
      }
    }
    const gramos = query?.topic === "armar" ? requestedGrams(question) : undefined;
    const pickup = query?.topic === "armar" ? pickupPreference(question) : {};
    if (floating && !admin && query?.topic === "armar" && !gramos) {
      animate("armar");
      router.push(memberHome({ tema: "armar", ...pickup }));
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
    // Cada parte tiene su propia verificación de sesión, resultado y valoración.
    // La pregunta completa queda en el componente, incluso al retomar un tema.
    const consult = async (part: string, target?: string) => {
      const key = shortcut ? null : pattern ?? safeQuestion(part);
      const repeated = !shortcut && turns.slice(-4).some((t) => !key || pattern
        ? !!normalize(part) && normalize(t.question) === normalize(part) : safeQuestion(t.question) === key);
      const match=admin||shortcut||clarified||pattern?undefined:await lookupKey(part);
      return api<QualityAnswer>(admin ? "/api/coco/interno/calidad" : "/api/portal/coco/calidad", {
        body: { action: "ask", expectedAccount: memberId, topic: target ?? null, question: key, repeated, match },
      });
    };
    try {
      if (clarified && pending?.ticket) {
        await api("/api/portal/coco/calidad", {
          body: { action: "rate", expectedAccount: memberId, ticket: pending.ticket, vote: "bad", wanted: clarified },
        }).catch(() => undefined);
      }
      if (pair) {
        const replies = await Promise.all(pair.map(async (part, i): Promise<Turn> => {
          const { answer, ...review } = await consult(part.question, part.topic);
          return {
            question: part.question, bubble: i === 0 ? question : "", topic: review.topic,
            answer, quality: review, at: Date.now(), time: time.format(new Date()),
          };
        }));
        visitDay.current = undefined;
        animate(pair[1].topic);
        setTurns((t) => [...t.slice(-14), ...replies]);
        return;
      } else if (!query && (thanks || greeting)) {
        answer = thanks
          ? { title: "¡De nada!", text: "Cuando necesites una mano, acá estoy." }
          : { title: "¡Hola! Soy Coco.", text: "¿Qué querés consultar hoy?" };
      } else if (query && (topic === "pedido" || topic === "legajo" || topic === "armar")) {
        answer = await api<Answer>(admin ? "/api/coco/interno" : "/api/portal/coco", {
          body: admin ? query : { ...query, expectedAccount: memberId },
        });
      } else {
        const { answer: result, ...review } = await consult(question, topic);
        topic = review.topic;
        answer = result;
        quality = review;
        if (review.unknown && !review.clarify && last?.quality?.unknown && !admin) {
          answer = { ...result, text: "Probemos por tema. Elegí una consulta rápida o escribí «mis pedidos», «mi saldo» o «mis turnos»." };
          setShowTopics(true);
        }
      }
      animate(topic ?? (thanks ? "gracias" : greeting ? "saludo" : "ayuda"));
    } catch (error) {
      topic = undefined;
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
      const target: PortalTarget = { tema: "armar", gramos, variedad, ...pickup };
      if (floating) {
        router.push(memberHome(target));
        return;
      }
      setDraft(orderDraft(answer.draft, target));
    }
    const prior = recent[0];
    const preferred =
      answer.week && prior?.answer.week && visitFollowUp(question)
        ? (visitDay.current ?? visitPreference(prior.question, prior.answer.week.days, prior.preferred).day.date)
        : undefined;
    if (topic) visitDay.current = undefined;
    const turn = {
      preferred,
      question,
      answer: { ...answer, draft: undefined },
      topic: quality?.orderHelp ? "aclarar_pedido" : topic,
      quality,
      at: new Date().getTime(),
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
            {turns.map(({ question, bubble, answer, time, quality }, index) => (
              <div className="cw-turn" key={quality?.ticket ?? index}>
                {bubble !== "" || !index ? <div className="cw-question">{bubble || question}</div> : null}
                <div className="cw-message">
                  <h2>{answer.title}</h2>
                  <p>{answer.text}</p>
                  {memberId && answer.communications && index === turns.length-1 && (
                    <PreferenceControls current={answer.communications} busy={busy}
                      confirming={confirmOffer === answer.communications.offer}
                      choose={()=>setConfirmOffer(answer.communications!.offer)}
                      finish={(change,label)=>void preferenceAction(answer.communications!,change,label)}/>
                  )}
                  {memberId && last?.topic==="avisos" && index === turns.length-1 && !answer.communications && (
                    <button type="button" className="btn btn-sm btn-quiet" disabled={busy}
                      onClick={()=>void ask("Mis comunicaciones",true,"avisos")}>Ver mis comunicaciones</button>
                  )}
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
                  {quality?.orderHelp && index === turns.length - 1 && (
                    <div className="cw-links" role="group" aria-label="Opciones de pedido">
                      {!admin && <button className="btn btn-sm" disabled={busy}
                        onClick={() => void ask(memberPrompt.armar, true)}>Pedido nuevo</button>}
                      <button className="btn btn-sm btn-quiet" disabled={busy}
                        onClick={() => void ask(admin ? "Pedidos del Club" : "Mis pedidos", true, "pedidos")}>
                        {admin ? "Pedidos del Club" : "Ver activos"}
                      </button>
                      {!admin && <button className="btn btn-sm btn-quiet" disabled={busy}
                        onClick={() => void ask(memberPrompt.historial, true, "historial")}>Ver historial</button>}
                    </div>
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

function PreferenceControls({current,confirming,busy,choose,finish}:{
  current:CommunicationPreference;confirming:boolean;busy:boolean;choose:()=>void;
  finish:(change:boolean,label:string)=>void;
}){
  const label = changeLabel(current.enabled);
  const Icon = current.enabled ? BellOff : Bell;
  const confirm = current.enabled ? "Confirmar desactivación" : "Confirmar activación";
  return <div className="cw-preference">
    <div aria-live="polite">
      {confirming && <strong>¿Confirmás que querés {label.toLowerCase()} las comunicaciones opcionales?</strong>}
      <p>{communicationScope}</p>
      <p><ShieldCheck aria-hidden="true"/>{alwaysSent}</p>
    </div>
    <div>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={()=>confirming?finish(true,confirm):choose()}>
        {confirming?<Check/>:<Icon/>}{confirming?confirm:label}
      </button>
      <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={()=>finish(false,"Dejar así")}>
        {confirming?"Cancelar":"Dejar así"}
      </button>
    </div>
  </div>;
}
