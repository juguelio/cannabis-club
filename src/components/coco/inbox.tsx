"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, BookOpen, FlaskConical, Globe, Inbox as InboxIcon, MessagesSquare, Pause, PlugZap, Plus, RefreshCw,
  Search, SlidersHorizontal, Smartphone, UserRound, X,
} from "lucide-react";
import { cocoApi as api } from "@/lib/coco/client";
import { ApiError, errMsg } from "@/lib/client";
import type { Chat, Feedback, Inbox } from "@/lib/coco/admin";
import type { Group } from "@/lib/coco/quality";
import { normalize } from "@/lib/coco/rules";
import { Dialog } from "../dialog";
import { useToast } from "../toast";
import { Conversation, stamp } from "./conversation";
import { CocoMascot } from "./mascot";
import { Connections, Preferences } from "./settings";
import { Modal } from "./center-ui";
import { WebPending, usePendingWeb } from "./web-pending";
import "./center.css";

const LearningCenter=dynamic(()=>import("./center").then(m=>m.LearningCenter),{loading:()=> <p role="status">Abriendo el catálogo…</p>});
const QualityBoard=dynamic(()=>import("./quality-board").then(m=>m.QualityBoard));

type Result = { chatId?: string; feedback?:Feedback };
export type Action = (body: Record<string, unknown>, notice?: string, onError?:(message:string)=>void) => Promise<Result | undefined>;
export type Controls = { config: Inbox["config"]; busy: boolean; act: Action };
const tabs = [
  { title: "Chats", icon: MessagesSquare }, { title: "Centro de aprendizaje", icon: BookOpen }, { title: "Configuración", icon: SlidersHorizontal }, { title: "Conexiones", icon: PlugZap },
] as const;
const filters = ["Todos", "Sin leer", "Con Coco", "Equipo"] as const;
const example = "Hola, ¿cómo me asocio?";

function ListItem({ c, active, select }: { c: Chat; active: boolean; select: () => void }) {
  return <button className="cc-item" aria-current={active} onClick={select}>
    <span className="cc-avatar">{c.test ? <FlaskConical /> : c.name.startsWith(c.peer) ? <UserRound /> : c.name[0].toUpperCase()}</span>
    <span className="cc-summary">
      <span className="cc-between"><strong>{c.name}</strong><time>{stamp(c.lastAt)}</time></span>
      <span className="cc-line">{c.preview}</span>
      <span className="cc-between">
        <span className={"cc-tag " + (c.handoff || c.failed ? "cc-attention" : "")}>
          {c.failed ? "Revisar envío" : c.mine ? "Lo atendés vos" : c.owner || c.handoff || (c.queued ? "En espera" : c.test ? "Simulación" : c.mode === "auto" ? "Automático" : c.mode === "draft" ? "Borradores" : "Coco en pausa")}
        </span>
        {c.unread > 0 && <span className="cc-count">{c.unread}</span>}
      </span>
    </span>
  </button>;
}

export function CocoInbox({ number, operator, startLearning=false }: { number: string; operator: boolean; startLearning?:boolean }) {
  const router=useRouter();
  const [data, setData] = useState<Inbox>();
  const [tab, setTab] = useState<string>(startLearning&&!operator?"Centro de aprendizaje":"Chats");
  const [section,setSection] = useState("");
  const [simulation,setSimulation] = useState("");
  const learning=tab==="Centro de aprendizaje";
  const [webFocus, setWebFocus] = useState<Group>();
  const webPending = usePendingWeb(learning && !operator && section !== "Revisión web");
  const web = { pending: webPending, open: (group?: Group) => { setWebFocus(group); setSection("Revisión web"); } };
  const simulator=learning && section==="Simulador";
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
    if (learning) {
      query.set("catalog","1");
      query.set("learning","1");
    }
    if (simulator && simulation) query.set("chat",simulation);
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
  }, [selected, page, tab, learning, simulator, simulation]);

  useEffect(() => {
    let running = false;
    const update = () => { if (!document.hidden && !running) { running = true; void refresh().finally(() => { running = false; }); } };
    const init = setTimeout(update, 0);
    const timer = setInterval(update, simulator && simulation ? 2100 : tab === "Conexiones" ? 3000 : tab === "Chats" ? 5500 : 20000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      clearTimeout(init);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh, tab, simulator, simulation]);

  const act: Action = async (body, notice, onError) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api<Result>("/api/coco", { body });
      if (notice) toast({ tone: "ok", title: notice });
      await refresh();
      return result;
    } catch (err) {
      if (onError) onError(errMsg(err));
      else toast({ tone: "bad", title: errMsg(err) });
      await refresh();
    } finally { setBusy(false); }
  };

  const cfg = data?.config;
  const chat = data?.chats.find(c => c.id === selected);
  const list = data?.chats.filter(c => normalize(c.name + " " + c.peer).includes(normalize(search)) &&
    (filter === "Todos" || (filter === "Sin leer" ? c.unread : filter === "Con Coco" ? !c.test && c.mode !== "off" : c.handoff || c.failed))) ?? [];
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
  const internal=!operator && <Link href="/coco/consultas" className="btn btn-quiet btn-sm"><Search/>Consultas internas</Link>;
  const goLearning=()=>{if(startLearning)setTab("Centro de aprendizaje");else router.push("/coco/aprendizaje")};
  if(learning&&!operator)return <div className="cc">
    <div className="kh-backbar">
      <Link href="/coco" className="cc-link"><ArrowLeft size={16}/>Volver a COCO</Link>
      <button type="button" className="cc-link" onClick={()=>web.open()}><Globe size={16}/>Revisión web
        {!!webPending?.length && <span className="cc-count" aria-hidden="true">{webPending.length}</span>}
      </button>
    </div>
    {errorNote}
    {data&&cfg?.catalog&&cfg.learning?<LearningCenter config={cfg} act={act} busy={busy} section={section} select={setSection}
      data={data} simulation={simulation} setSimulation={setSimulation} web={web}
      openChat={id=>{setSection("");setSelected(id);setSearch("");setFilter("Todos");setTab("Chats");}}/>:
      <div className="panel cc-section"><h1 className="page-title">Centro de aprendizaje</h1>
        <p role="status">{error?"El catálogo necesita la conexión con la Mac. La revisión web sigue disponible.":"Consultando el conocimiento de COCO…"}</p>
        {!!webPending?.length && <div className="kh"><div className="kh-dialog-body"><WebPending {...web}/></div></div>}</div>}
    {section==="Revisión web"&&<Modal title="Revisión web" close={()=>{setWebFocus(undefined);setSection("")}} legacy>
      <QualityBoard focus={webFocus} learning={cfg?.learning} select={cfg?.learning?(s=>{setWebFocus(undefined);setSection(s==="Conocimiento"?"Para revisar":s)}):undefined}/>
    </Modal>}
  </div>;
  if (!data || !cfg) return <div className="cc">
    <header className="cc-top">
      <div className="cc-row">
        <CocoMascot action={error ? "ayuda" : "busca"} />
        <div><h1 className="page-title">COCO</h1>{!error && <p className="panel-sub">Abriendo la bandeja…</p>}</div>
      </div>
    </header>
    {errorNote}
    <div className="cc-row">{internal}{!operator && <Link className="btn btn-sm" href="/coco/aprendizaje"><BookOpen/>Centro de aprendizaje</Link>}</div></div>;
  const controls = { config: cfg, act, busy };
  const pending = data.chats.filter(c => c.unread).length;
  const connected = cfg.state === "connected";
  const count = cfg.automatic + cfg.drafting;
  const activeText = cfg.paused ? "En pausa" : count === 1 ? "1 chat seleccionado" : `${count} chats seleccionados`;

  return <div className="cc">
    <header className="cc-top">
      <div className="cc-row">
        <CocoMascot action={cfg.paused ? "reposo" : "saludo"} />
        <div>
          <div className="cc-row"><h1 className="page-title">COCO</h1><span className={"chip " + (cfg.paused ? "chip-warn" : "chip-ok")}>{activeText}</span></div>
          <p className="panel-sub">{cfg.demo ? "Demo local · Sin envíos" : "Atención por WhatsApp"}{number && " · +" + number}</p>
        </div>
      </div>
      {!operator && <div className="cc-row" style={{flexWrap:"wrap"}}>{internal}<button className="btn btn-quiet btn-sm" disabled={busy || cfg.paused}
        onClick={() => act({ action:"pause", revision:cfg.revision, paused:true }, "Coco quedó en pausa en todos los chats")}>
        <Pause />Pausar todo
      </button></div>}
    </header>
    <div className="cc-bar">
      <nav aria-label="Secciones de Coco">{tabs.filter(t => !operator || (t.title !== "Configuración" && t.title !== "Centro de aprendizaje")).map(({ title, icon: Icon }) =>
        <button key={title} onClick={() => title==="Centro de aprendizaje"?goLearning():setTab(title)} aria-current={title === tab ? "page" : undefined}>
          <Icon />{title}{title === "Chats" && pending > 0 && <span className="cc-count">{pending}</span>}
        </button>)}</nav>
      <button className="cc-link-state" onClick={() => setTab("Conexiones")}>
        <span className="cc-led" data-on={connected} />{connected ? "WhatsApp conectado" : "WhatsApp sin vincular"}
        <span className="cc-led" data-on={cfg.online} />{cfg.online ? "Motor en línea" : "Motor sin conexión"}
      </button>
    </div>
    {errorNote}
    {tab === "Configuración" ? <Preferences {...controls} showCatalog={goLearning} key={JSON.stringify(cfg.options)} /> :
      tab === "Conexiones" ? <Connections {...controls} number={number} operator={operator} /> :
      <section className="cc-inbox panel" data-selected={!!chat}>
        <aside className="cc-list" aria-label="Conversaciones">
          <div className="cc-tools">
            <div className="cc-between"><h2 className="panel-title">Conversaciones</h2>
              {!operator && <button className="cc-test" title="Nueva prueba interna" onClick={() => simulate()}><Plus />Prueba</button>}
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
                <span>{connected ? "Los mensajes nuevos van a aparecer acá." : "Vinculá la línea desde Conexiones."}</span>}
              {!data.chats.length && !connected && <button className="cc-mobile btn btn-quiet btn-sm" onClick={() => setTab("Conexiones")}>Vincular WhatsApp</button>}
            </div>}
            {data.more && <button className="btn btn-ghost btn-block" onClick={() => setPage(page + 1)}>Cargar más chats</button>}
          </div>
        </aside>
        {chat && data.selected === chat.id ? <Conversation key={chat.id} data={data} chat={chat} operator={operator} {...controls}
          back={() => setSelected("")} simulate={() => simulate(true)} /> :
          <div className="cc-blank">
            <div className="cc-art"><MessagesSquare strokeWidth={1.6} /><span><Smartphone /></span></div>
            <h2>{chat ? "Abriendo chat…" : data.chats.length ? "Elegí una conversación" : "Tu bandeja de WhatsApp"}</h2>
            <p>{operator ? "Pedí un borrador o tomá el chat para contestar desde el número del Club." :
              "Los chats nuevos empiezan en pausa. Tocá el estado de Coco debajo del número para activarlo solo en esa conversación."}</p>
            {!chat && <div className="cc-row">
              {!connected && <button className="btn" onClick={() => setTab("Conexiones")}>Vincular WhatsApp <ArrowRight /></button>}
              {!operator && <button className="btn btn-quiet" onClick={() => simulate()}><FlaskConical />Probar sin enviar</button>}
            </div>}
          </div>}
      </section>}
    <Dialog open={!!test} onClose={() => setTest(null)} labelledBy="cc-trial" title="Simular un mensaje entrante">
      <div className="dlg-body">
        <p className="panel-sub">Esta prueba queda dentro del Club. Usá datos ficticios. Ningún mensaje de este chat sale a WhatsApp.</p>
        <label className="label" htmlFor="cc-text">Consulta de prueba</label>
        <textarea id="cc-text" autoFocus rows={4} className="textarea" maxLength={4000} value={text} onChange={e => setText(e.target.value)} />
        <p className="panel-sub">La prueba empieza en borradores y no afecta a los chats reales.</p>
      </div>
      <div className="dlg-foot"><button className="btn btn-quiet" onClick={() => setTest(null)}><X />Cancelar</button>
        <button className="btn" onClick={openTest} disabled={busy || !text.trim()}>Simular mensaje</button></div>
    </Dialog>
  </div>;
}
