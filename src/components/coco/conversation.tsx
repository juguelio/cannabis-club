"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Bot, CheckCheck, FlaskConical, Hand, RotateCcw, Send, Trash2, UserRound } from "lucide-react";
import type { Chat, Inbox } from "@/lib/coco/admin";
import { cocoApi as api } from "@/lib/coco/client";
import { errMsg } from "@/lib/client";
import { useToast } from "../toast";
import type { Controls } from "./inbox";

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
type Props = Controls & { data: Inbox; chat: Chat; back: () => void; simulate: () => void };

export function Conversation({ chat, data, back, simulate, busy, config, act }: Props) {
  const [text, setText] = useState("");
  const [old, setOld] = useState<Inbox["messages"]>([]);
  const [more, setMore] = useState<boolean>();
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const viewport = useRef<HTMLDivElement>(null);
  const messages = [...old, ...data.messages];
  const lastId = messages.at(-1)?.id;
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
    if (!chat.mine || !text.trim() || busy || !chat.canSend) return;
    if (await request("send", { body: text, requestId: crypto.randomUUID() })) setText("");
  };
  const removeTest = async () => {
    if (window.confirm("¿Eliminar esta conversación de prueba?") && await request("removeTest")) back();
  };
  const assigned = chat.mine || chat.owner;
  const held = chat.handoff || config.paused || assigned;
  const status = chat.mine ? "Lo atendés vos" : chat.owner ? "Atiende " + chat.owner : chat.handoff ||
    (config.paused ? "Pausa general" : chat.queued ? (config.online ? "Coco está procesando" : "Esperando al motor") :
      config.options.mode === "draft" ? "Coco prepara borradores" : "Coco responde");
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
        <button className="btn btn-sm" disabled={busy} onClick={take}><Hand />{chat.owner ? "Reasignarme" : "Tomar chat"}</button>}
    </header>
    <div className="cc-state">
      <span className="cc-tag" data-held={!!held}>{held ? <Hand /> : <Bot />}{status}</span>
      <span>{held ? "Coco en pausa" : chat.test ? "Simulación" : "WhatsApp"}</span>
      {chat.test && <><button className="cc-link" onClick={simulate}>Simular consulta</button>
        <button className="cc-icon" disabled={busy} aria-label="Eliminar prueba" onClick={removeTest}><Trash2 /></button></>}
    </div>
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
            <p>{m.body}</p>
            <div className="cc-time" data-bad={["failed", "unknown", "cancelled"].includes(m.status)}>
              {labels[m.status]}{["read", "delivered"].includes(m.status) && <CheckCheck />}<time>{timeFmt.format(new Date(m.at))}</time>
            </div>
          </div>
        </div>;
      })}
    </div>
    <footer className="cc-compose">
      {chat.draft && <div className="cc-draft">
        <div className="cc-between"><strong>Borrador de Coco</strong>
          {chat.mine && <button className="cc-link" onClick={() => setText(chat.draft ?? "")}>Usar borrador</button>}
        </div><p>{chat.draft}</p>
      </div>}
      {!chat.canSend ? <p className="panel-sub">Para responder, conectá el mismo número de WhatsApp Business que recibió el mensaje.</p> :
        chat.mine ? <>
          <div className="cc-row">
            <textarea className="textarea" aria-label="Tu respuesta" placeholder="Escribí tu respuesta…" rows={2} value={text} maxLength={4000} disabled={busy}
              onChange={e => setText(e.target.value)} onKeyDown={e => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
              }} />
            <button className="btn" onClick={send} disabled={busy || !text.trim()}><Send />{chat.test ? "Simular envío" : "Enviar"}</button>
          </div>
          <small>{chat.test ? "Solo visible en esta prueba interna." : "Respondés desde el número de la asociación. Shift + Enter agrega una línea."}</small>
        </> : <div className="cc-row"><Hand /><p>{chat.owner ? "Para responder, primero reasignate este chat." :
          "Tomá el chat para contestar vos. Coco queda en pausa hasta que se lo devuelvas."}</p></div>}
    </footer>
  </article>;
}
