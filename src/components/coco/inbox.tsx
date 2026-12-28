"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight, Bot, FlaskConical, Inbox as InboxIcon, MessagesSquare, Pause, Play, PlugZap, Plus, RefreshCw,
  Search, SlidersHorizontal, Smartphone, UserRound, X,
} from "lucide-react";
import { cocoApi as api } from "@/lib/coco/client";
import { ApiError, errMsg } from "@/lib/client";
import type { Chat, Inbox } from "@/lib/coco/admin";
import { normalize } from "@/lib/coco/rules";
import { Dialog } from "../dialog";
import { useToast } from "../toast";
import { Conversation, stamp } from "./conversation";
import { Connections, Preferences } from "./settings";

type Result = { chatId?: string };
export type Action = (body: Record<string, unknown>, notice?: string) => Promise<Result | undefined>;
export type Controls = { config: Inbox["config"]; busy: boolean; act: Action };
const tabs = [
  { title: "Chats", icon: MessagesSquare }, { title: "Configuración", icon: SlidersHorizontal }, { title: "Conexiones", icon: PlugZap },
] as const;
const filters = ["Todos", "Sin leer", "Equipo"] as const;
const example = "Hola, ¿me pasás los horarios de atención de la asociación?";

function ListItem({ c, active, select }: { c: Chat; active: boolean; select: () => void }) {
  return <button className="cc-item" aria-current={active} onClick={select}>
    <span className="cc-avatar">{c.test ? <FlaskConical /> : c.name.startsWith(c.peer) ? <UserRound /> : c.name[0].toUpperCase()}</span>
    <span className="cc-summary">
      <span className="cc-between"><strong>{c.name}</strong><time>{stamp(c.lastAt)}</time></span>
      <span className="cc-line">{c.preview}</span>
      <span className="cc-between">
        <span className={"cc-tag " + (c.handoff || c.failed ? "cc-attention" : "")}>
          {c.failed ? "Revisar envío" : c.mine ? "Lo atendés vos" : c.owner || c.handoff || (c.queued ? "En espera" : c.test ? "Simulación" : "WhatsApp")}
        </span>
        {c.unread > 0 && <span className="cc-count">{c.unread}</span>}
      </span>
    </span>
  </button>;
}

export function CocoInbox({ number, operator }: { number: string; operator: boolean }) {
  const [data, setData] = useState<Inbox>();
  const [tab, setTab] = useState<string>(operator ? "Conexiones" : "Chats");
  const [selected, setSelected] = useState("");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string>("Todos");
  const [test, setTest] = useState<"new" | "again" | null>(null);
  const [text, setText] = useState(example);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const toast = useToast();
  const refresh = useCallback(async () => {
    const seq = ++version.current;
    const query = new URLSearchParams({ page: String(page) });
    if (selected && tab === "Chats") query.set("chat", selected);
    try {
      const snapshot = await api<Inbox>("/api/coco?" + query);
      if (seq !== version.current) return;
      setData(snapshot);
      setError("");
      const chat = snapshot.chats.find(c => c.id === selected);
      if (chat?.unread && tab === "Chats" && !document.hidden) {
        await api("/api/coco", { body: { action: "read", chatId: chat.id, revision: chat.revision } });
        if (seq === version.current) setData({ ...snapshot, chats: snapshot.chats.map(c => c === chat ? { ...c, unread: 0 } : c) });
      }
    } catch (err) {
      if (seq !== version.current) return;
      if (err instanceof ApiError && [401, 403].includes(err.status)) {
        window.location.replace(err.status === 401 ? "/login" : "/");
        return;
      }
      setError(errMsg(err));
    }
  }, [selected, page, tab]);

  useEffect(() => {
    let running = false;
    const update = () => { if (!document.hidden && !running) { running = true; void refresh().finally(() => { running = false; }); } };
    const init = setTimeout(update, 0);
    const timer = setInterval(update, tab === "Conexiones" ? 3000 : tab === "Chats" ? 5500 : 20000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      clearTimeout(init);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, tab]);

  const act: Action = async (body, notice) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api<Result>("/api/coco", { body });
      if (notice) toast({ tone: "ok", title: notice });
      await refresh();
      return result;
    } catch (err) {
      toast({ tone: "bad", title: errMsg(err) });
      await refresh();
    } finally { setBusy(false); }
  };

  const cfg = data?.config;
  const chat = data?.chats.find(c => c.id === selected);
  const list = data?.chats.filter(c => normalize(c.name + " " + c.peer).includes(normalize(search)) &&
    (filter === "Todos" || (filter === "Sin leer" ? c.unread : c.handoff || c.failed))) ?? [];
  const simulate = (next = false) => { setText(next ? "" : example); setTest(next ? "again" : "new"); };
  const openTest = async () => {
    const result = await act({ action: "simulate", body: text, chatId: test === "again" ? selected : undefined });
    if (!result?.chatId) return;
    setTest(null);
    setSelected(result.chatId);
    setFilter("Todos");
    setSearch("");
    setTab("Chats");
  };
  const errorNote = error && <div role="alert" className="note note-danger cc-between">{error}
    <button className="btn btn-quiet btn-sm" onClick={refresh}><RefreshCw />Reintentar</button></div>;
  if (!data || !cfg) return <div className="cc"><h1 className="page-title">COCO</h1>{errorNote || <p className="page-sub">Abriendo la bandeja…</p>}</div>;
  const controls = { config: cfg, act, busy };
  const pending = data.chats.filter(c => c.unread).length;
  const connected = cfg.state === "connected";
  const activeText = cfg.paused ? "En pausa" : cfg.options.mode === "draft" ? "Borradores" : "Automático";
  const activate = () => {
    if (cfg.paused && connected && cfg.options.mode === "auto" &&
      !window.confirm("¿Activar respuestas automáticas en WhatsApp? Coco podrá enviar los textos aprobados ante nuevas consultas.")) return;
    void act({ action: "pause", revision: cfg.revision, paused: !cfg.paused },
      cfg.paused ? "Coco atenderá consultas nuevas" : "Coco quedó en pausa en todos los chats");
  };

  return <div className="cc">
    <header className="cc-top">
      <div className="cc-row">
        <span className="cc-logo"><Bot aria-hidden /></span>
        <div>
          <div className="cc-row"><h1 className="page-title">COCO</h1><span className={"chip " + (cfg.paused ? "chip-warn" : "chip-ok")}>{activeText}</span></div>
          <p className="panel-sub">{cfg.demo ? "Demo local · Sin envíos" : "Atención por WhatsApp"}{number && " · +" + number}</p>
        </div>
      </div>
      {!operator && <button className={"btn" + (!cfg.paused ? " btn-quiet" : "")} disabled={busy} onClick={activate}>
        {cfg.paused ? <Play /> : <Pause />}{cfg.paused ? "Reanudar Coco" : "Pausar todo"}
      </button>}
    </header>
    <div className="cc-bar">
      <nav aria-label="Secciones de Coco">{tabs.filter(t => !operator || t.title === "Conexiones").map(({ title, icon: Icon }) =>
        <button key={title} onClick={() => setTab(title)} aria-current={title === tab ? "page" : undefined}>
          <Icon />{title}{title === "Chats" && pending > 0 && <span className="cc-count">{pending}</span>}
        </button>)}</nav>
      <button className="cc-link-state" onClick={() => setTab("Conexiones")}>
        <span className="cc-led" data-on={connected} />{connected ? "WhatsApp conectado" : "WhatsApp sin vincular"}
        <span className="cc-led" data-on={cfg.online} />{cfg.online ? "Motor en línea" : "Motor sin conexión"}
      </button>
    </div>
    {errorNote}
    {tab === "Configuración" ? <Preferences {...controls} key={JSON.stringify(cfg.options)} /> :
      tab === "Conexiones" ? <Connections {...controls} number={number} operator={operator} /> :
      <section className="cc-inbox panel" data-selected={!!chat}>
        <aside className="cc-list" aria-label="Conversaciones">
          <div className="cc-tools">
            <div className="cc-between"><h2 className="panel-title">Conversaciones</h2>
              <button className="cc-test" title="Nueva prueba interna" onClick={() => simulate()}><Plus />Prueba</button>
            </div>
            <label className="cc-search"><Search /><input type="search" placeholder="Buscar nombre o número" aria-label="Buscar nombre o número"
              value={search} onChange={e => setSearch(e.target.value)} /></label>
            <div className="cc-filters">{filters.map(f => <button key={f} aria-pressed={f === filter} onClick={() => setFilter(f)}>{f}</button>)}</div>
          </div>
          <div className="cc-list-body">
            {list.map(c => <ListItem key={c.id} c={c} active={chat?.id === c.id} select={() => setSelected(c.id)} />)}
            {!list.length && <div className="cc-list-empty"><InboxIcon />
              <strong>{data.chats.length ? "Sin coincidencias" : "Todavía no hay chats"}</strong>
              {data.chats.length ? <button className="cc-link" onClick={() => { setFilter("Todos"); setSearch(""); }}>Limpiar filtros</button> :
                <span>{connected ? "Los mensajes nuevos van a aparecer acá." : "Vinculá la línea o hacé una prueba interna."}</span>}
              {!data.chats.length && !connected && <button className="cc-mobile btn btn-quiet btn-sm" onClick={() => setTab("Conexiones")}>Vincular WhatsApp</button>}
            </div>}
            {data.more && <button className="btn btn-ghost btn-block" onClick={() => setPage(page + 1)}>Cargar más chats</button>}
          </div>
        </aside>
        {chat && data.selected === chat.id ? <Conversation key={chat.id} data={data} chat={chat} {...controls}
          back={() => setSelected("")} simulate={() => simulate(true)} /> :
          <div className="cc-blank">
            <div className="cc-art"><MessagesSquare strokeWidth={1.6} /><span><Smartphone /></span></div>
            <h2>{chat ? "Abriendo chat…" : data.chats.length ? "Elegí una conversación" : "Tu bandeja de WhatsApp"}</h2>
            <p>{data.chats.length ? "Tomá un chat para pausar a Coco y contestar vos. Cuando termines, podés devolvérselo." :
              "Leé las consultas del club, pausá a Coco en un chat y respondé desde acá con tu cuenta de administración."}</p>
            {!chat && <div className="cc-row">
              {!connected && <button className="btn" onClick={() => setTab("Conexiones")}>Vincular WhatsApp <ArrowRight /></button>}
              <button className="btn btn-quiet" onClick={() => simulate()}><FlaskConical />Probar sin enviar</button>
            </div>}
          </div>}
      </section>}
    <Dialog open={!!test} onClose={() => setTest(null)} labelledBy="cc-trial" title="Simular un mensaje entrante">
      <div className="dlg-body">
        <p className="panel-sub">Esta prueba queda dentro del Club. Usá datos ficticios. Ningún mensaje de este chat sale a WhatsApp.</p>
        <label className="label" htmlFor="cc-text">Consulta de prueba</label>
        <textarea id="cc-text" autoFocus rows={4} className="textarea" maxLength={4000} value={text} onChange={e => setText(e.target.value)} />
        {cfg.paused && <p className="panel-sub">Coco está en pausa. Podés practicar cómo tomar y responder el chat.</p>}
      </div>
      <div className="dlg-foot"><button className="btn btn-quiet" onClick={() => setTest(null)}><X />Cancelar</button>
        <button className="btn" onClick={openTest} disabled={busy || !text.trim()}>Simular mensaje</button></div>
    </Dialog>
  </div>;
}
