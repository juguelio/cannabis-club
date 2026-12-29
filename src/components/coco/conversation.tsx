"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, CheckCheck, FlaskConical, Hand, Pause, Play, RotateCcw, Send, Trash2, UserRound } from "lucide-react";
import type { Chat, Inbox } from "@/lib/coco/admin";
import { cocoApi as api } from "@/lib/coco/client";
import { errMsg } from "@/lib/client";
import { useToast } from "../toast";
import type { Controls } from "./inbox";
import { FeedbackButtons } from "./feedback";
import { ChatMedia } from "./chat-media";

const timeZone = "America/Argentina/Buenos_Aires";
const dateFmt = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric", timeZone });
const timeFmt = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
const shortFmt = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric", timeZone });
export function stamp(iso: string) {
  const d = new Date(iso);
  return dateFmt.format(d) === dateFmt.format(new Date()) ? timeFmt.format(d) : shortFmt.format(d);
}
const labels: Record<string, string> = {
  test: "Prueba", sending: "Enviando", accepted: "Aceptado", sent: "Enviado", delivered: "Entregado", read: "Leído",
  failed: "Falló el envío", cancelled: "Cancelado", unknown: "Sin confirmar", archive: "Historial",
};
type Props = Controls & { data: Inbox; chat: Chat; operator: boolean; back: () => void; simulate: () => void };

export function Conversation({ chat, data, back, simulate, busy, config, act, operator }: Props) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<string>();
  const [choice, setChoice] = useState<"draft" | "auto">();
  const [old, setOld] = useState<Inbox["messages"]>([]);
  const [more, setMore] = useState<boolean>();
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const viewport = useRef<HTMLDivElement>(null);
  const messages = [...old, ...data.messages];
  const lastId = messages.at(-1)?.id;
  const stale = !!text && editing !== lastId;
  useLayoutEffect(() => {
    const box = viewport.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [lastId]);

  async function earlier() {
    if (!viewport.current || !messages[0]) return;
    setLoading(true);
    try {
      const page = await api<Inbox>("/api/coco?" + new URLSearchParams({ chat: chat.id, before: messages[0].id }));
      const box = viewport.current;
      if (!box) return;
      const before = box.scrollHeight;
      setOld([...page.messages, ...old]);
      setMore(page.older);
      requestAnimationFrame(() => { box.scrollTop += box.scrollHeight - before; });
    } catch (err) { toast({ tone: "bad", title: errMsg(err) }); }
    finally { setLoading(false); }
  }
  const request = (action: string, extra = {}) => act({ action, chatId: chat.id, revision: chat.revision, ...extra });
  const take = () => {
    if (chat.owner && !window.confirm("¿Pasar este chat de " + chat.owner + " a tu cuenta?")) return;
    void request("take", { transfer: !!chat.owner });
  };
  const release = async () => {
    if (text && !window.confirm("¿Descartar tu texto y devolverle el chat a Coco?")) return;
    if (await request("release")) setText("");
  };
  const send = async () => {
    if (!chat.mine || !text.trim() || busy || !chat.canSend || stale) return;
    if (await request("send", { body: text, requestId: crypto.randomUUID() })) setText("");
  };
  const removeTest = async () => {
    if (window.confirm("¿Eliminar esta conversación de prueba?") && await request("removeTest")) back();
  };
  const other = !!chat.owner && !chat.mine;
  const held = !!chat.owner || !!(chat.handoff && chat.handoff !== "Borrador para revisar");
  const active = (chat.mode === "auto" || chat.mode === "draft") && !held;
  const resumeOnRelease = !!chat.owner && (chat.mode === "auto" || chat.mode === "draft");
  const next = choice ?? chat.preferred ?? "draft";
  const modeLabel = chat.mode === "auto" ? "Automático" : "Borradores";
  const status = chat.mine ? "Lo atendés vos" : other ? "Atiende " + chat.owner :
    chat.queued ? "Coco está preparando la respuesta…" : chat.handoff;
  const toggle = async () => {
    if (chat.mine && text && !window.confirm("¿Descartar tu texto y devolverle el chat a Coco?")) return;
    const mode = active ? "off" : next;
    const notice = active ? "Coco quedó en pausa en este chat" : mode === "auto" ?
      "Coco responderá los mensajes nuevos de este chat" : "Coco preparará borradores para este chat";
    if (await act({ action:"chatMode", mode, chatId:chat.id, revision:chat.revision, configRevision:config.revision }, notice)) {
      setChoice(undefined);
      setText("");
    }
  };
  const useDraft = async () => {
    if (!chat.draft || (text && !window.confirm("¿Reemplazar tu texto por la sugerencia de Coco?"))) return;
    if (!chat.mine && !await request("take")) return;
    setEditing(lastId);
    setText(chat.draft);
  };
  return <article className="cc-conversation">
    <header className="cc-chat-head cc-between">
      <div className="cc-row">
        <button className="btn btn-sm btn-ghost cc-mobile" aria-label="Volver a la bandeja" onClick={back}><ArrowLeft /></button>
        <span className="cc-avatar">{chat.test ? <FlaskConical /> : <UserRound />}</span>
        <div><h2 className="panel-title">{chat.name}</h2>
          <p className="panel-sub">{chat.test ? "Sin envíos externos" : (chat.peer.match(/^\d/) ? "+" : "") + chat.peer}
            {chat.recognized !== undefined && <span> · {chat.recognized ? "Teléfono de socio" : "Atención general"}</span>}</p></div>
      </div>
      {chat.mine ? <button className="btn btn-quiet btn-sm" disabled={busy} onClick={release}><RotateCcw />Devolver a Coco</button> :
        <button className="btn btn-sm" disabled={busy || (operator && other)} onClick={take}><Hand />{chat.owner ? operator ? "Asignado" : "Reasignarme" : "Tomar chat"}</button>}
    </header>
    <div className="cc-state">
      <button type="button" className="cc-switch" aria-pressed={active} onClick={toggle}
        disabled={busy || operator || other || resumeOnRelease || (!active && (!chat.canSend || (!chat.peer && !chat.test)))}
        title={operator ? "Solo administración cambia el modo" : other ? "Este chat lo está atendiendo otra persona" :
          active ? "Pausar solo este chat" : "Activar solo este chat para mensajes nuevos"}>
        {active ? <Pause /> : <Play />}{active ? "Coco activo · " + modeLabel : "Coco en pausa"}
      </button>
      {resumeOnRelease && <strong>{modeLabel} al devolver a Coco</strong>}
      {!active && !operator && !other && !resumeOnRelease && <select className="cc-select-mode" value={next} aria-label="Modo para este chat"
        disabled={busy} onChange={e => setChoice(e.target.value === "auto" ? "auto" : "draft")}>
        <option value="draft">Solo borradores</option><option value="auto">Automático</option>
      </select>}
      {status && <small role="status">{status}</small>}
      {chat.test && !operator && <><button className="cc-link" onClick={simulate}>Simular consulta</button>
        <button className="cc-icon" disabled={busy} aria-label="Eliminar prueba" onClick={removeTest}><Trash2 /></button></>}
    </div>
    {chat.memory && <details className="cc-memory">
      <summary>Memoria del chat <span>{chat.memory.human ? "Intervención del equipo" : chat.memory.focus || "Sin tema definido"}</span></summary>
      <dl>
        <dt>Tema actual</dt><dd>{chat.memory.focus || "Sin identificar"}</dd>
        <dt>Ya respondido</dt><dd>{chat.memory.covered.join(" · ") || "Sin respuestas"}</dd>
        <dt>Pendiente</dt><dd>{chat.memory.pending.join(" · ") || "Sin consultas pendientes"}</dd>
        <dt>Atención humana</dt><dd>{chat.memory.human ? "En manos del equipo" : "Sin derivación"}</dd>
      </dl>
    </details>}
    <div className="cc-thread" ref={viewport} role="log" aria-label="Mensajes">
      {(more ?? data.older) && <button className="btn btn-quiet btn-sm" disabled={loading} onClick={earlier}>{loading ? "Cargando…" : "Ver mensajes anteriores"}</button>}
      {messages.map((m, i) => {
        const incoming = m.source === "in";
        const date = dateFmt.format(new Date(m.at));
        const name = incoming ? chat.name : m.source === "phone" ? "Celular del club" : m.author;
        return <div className="cc-msg" key={m.id}>
          {(!i || dateFmt.format(new Date(messages[i - 1].at)) !== date) && <div className="cc-date">{date}</div>}
          <div className="cc-bubble" data-source={m.source}>
            <strong>{m.source === "coco" && <Bot />}{name}</strong>
            {m.attachment ? <ChatMedia chatId={chat.id} messageId={m.id} file={m.attachment}/> : <p>{m.body}</p>}
            <div className="cc-time" data-bad={["failed", "unknown", "cancelled"].includes(m.status)}>
              {labels[m.status]}{["read", "delivered"].includes(m.status) && <CheckCheck />}<time>{timeFmt.format(new Date(m.at))}</time>
            </div>
            {m.reviewable && <FeedbackButtons act={act} busy={busy} chatId={chat.id} target={m.id} feedback={m.feedback} />}
          </div>
        </div>;
      })}
    </div>
    <footer className="cc-compose">
      {chat.draft && <div className="cc-draft">
        <div className="cc-between"><strong>Borrador de Coco · Sin enviar</strong>
          {!other && <button className="cc-link" disabled={busy} onClick={useDraft}>Usar borrador</button>}
        </div><p>{chat.draft}</p>
        {chat.draftId && <FeedbackButtons key={chat.draftId} act={act} busy={busy} chatId={chat.id} target={chat.draftId} feedback={chat.feedback} />}
      </div>}
      {!chat.draft && chat.canSuggest && !chat.queued && !other && chat.canSend &&
        <button className="cc-link cc-suggest" disabled={busy} onClick={() => request("suggest")}><Bot />Preparar borrador</button>}
      {!chat.canSend ? <p className="panel-sub">Para responder, conectá el mismo número de WhatsApp Business que recibió el mensaje.</p> :
        chat.mine ? <>
          <div className="cc-row">
            <textarea className="textarea" aria-label="Tu respuesta" placeholder="Escribí tu respuesta…" rows={2} value={text} maxLength={4000} disabled={busy}
              onChange={e => { setText(e.target.value); setEditing(lastId); }} />
            <button className="btn" onClick={send} disabled={busy || !text.trim() || stale}><Send />{chat.test ? "Simular envío" : "Enviar"}</button>
          </div>
          {stale ? <button className="cc-link" onClick={() => setEditing(lastId)}>Hay un mensaje nuevo. Revisé mi respuesta</button> :
            <small>{chat.test ? "Solo visible en esta prueba interna." : "Revisá el texto antes de enviarlo desde el número del Club."}</small>}
        </> : <div className="cc-row"><Hand /><p>{chat.owner ? "Para responder, primero reasignate este chat." :
          "Tomá el chat para contestar vos. Coco queda en pausa hasta que se lo devuelvas."}</p></div>}
    </footer>
  </article>;
}
