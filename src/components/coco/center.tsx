"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Database,
  FileText,
  FlaskConical,
  Globe,
  History,
  Inbox as Tray,
  Languages,
  ListFilter,
  LockKeyhole,
  MessageCircle,
  MessagesSquare,
  Package,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Truck,
  UserCheck,
  Users,
} from "lucide-react";
import { api } from "@/lib/client";
import { alwaysSent, changeLabel, communicationPrompt, communicationReceipt, communicationScope, communicationStatus } from "@/lib/coco/communications";
import type { Inbox } from "@/lib/coco/admin";
import { expressionKey, type Expression } from "@/lib/coco/language";
import { audiences, channelNames, example, libraryTopics, sourceName, topicMatches, type Topic } from "@/lib/coco/library";
import type { Summary } from "@/lib/coco/quality";
import { handoff, isClubTopic, normalize, portalTopic, questionKey, type Options } from "@/lib/coco/rules";
import { interpret } from "@/lib/coco/web";
import { Button, Field, Mark, Modal, Option, Preview } from "./center-ui";
import type { Controls } from "./inbox";
import { Corrections, ExpressionRow, Simulator, Vocabulary } from "./learning";
import { Performance } from "./performance";
import { Teach, type EditMode } from "./teach";

type Props = Controls & {
  data: Inbox;
  section: string;
  select: (section: string) => void;
  simulation: string;
  setSimulation: (id: string) => void;
  openChat: (id: string) => void;
};
type Channel = "wa" | "web";
const labels = { on: "Activo", draft: "Borrador", paused: "En pausa" };
const forms = (t: Topic) => [...t.forms, ...t.learned.map((e) => e.key)];
const topicIcon = (t: Topic) =>
  t.id === "disponibilidad"
    ? Database
    : t.id === "pedidos"
      ? Package
      : t.id === "historial"
        ? History
        : t.id.startsWith("envios")
          ? Truck
          : t.editable
            ? FileText
            : MessageCircle;
const note = (t: Topic) =>
  t.editable
    ? "Texto definido por el equipo."
    : t.member || t.id === "reprocann"
      ? "Ejemplo sin datos reales. COCO verifica la cuenta al responder."
      : "La respuesta puede variar según la conversación.";

function PreferencePreview({question,channel}:{question:string;channel:Channel}){
  const [enabled,setEnabled]=useState(true);
  const [step,setStep]=useState<"offer"|"confirm"|"saved"|"kept">("offer");
  const label=changeLabel(enabled);
  const completed=step==="saved"||step==="kept";
  const prompt=channel==="wa"?communicationPrompt(enabled).replaceAll("*",""):
    [communicationStatus(enabled),communicationScope,alwaysSent].join("\n");
  const text=step==="saved"?communicationReceipt(enabled):step==="kept"?"Dejamos tu preferencia como está. "+alwaysSent:
    step==="confirm"?"¿Confirmás que querés "+label.toLowerCase()+" las comunicaciones opcionales? "+alwaysSent:prompt;
  function change(){
    if(channel==="web"&&step==="offer"){setStep("confirm");return}
    setEnabled(!enabled);
    setStep("saved");
  }
  return <div className="kh-multiline">
    <Preview question={step==="kept"?"Dejar así":step==="saved"?changeLabel(!enabled):step==="confirm"?label:question} text={text} web={channel==="web"}/>
    <div className="kh-buttons">
      {completed?<Button click={()=>setStep("offer")}><RotateCcw/>Volver a consultar</Button>:<>
        <Button primary click={change}>{step==="confirm"?"Confirmar cambio":label}</Button>
        <Button click={()=>setStep("kept")}>{step==="confirm"?"Cancelar":"Dejar así"}</Button>
      </>}
    </div>
    <span className="kh-small">Simulación sin cambios reales. {channel==="wa"?"En WhatsApp el socio responde por escrito.":""}</span>
  </div>;
}

function Probe({
  list,
  options,
  expressions,
  select,
  teach,
  close,
}: {
  list: Topic[];
  options: Options;
  expressions: Expression[];
  select: Props["select"];
  teach: (seed: string) => void;
  close: () => void;
}) {
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState<Channel>("wa");
  const [visitor, setVisitor] = useState(false);
  const key = questionKey(q);
  const name = expressionKey(q);
  const language = expressions.find((e) => e.key === name);
  const intent = interpret(q, false)?.topic;
  const exact = key ? list.find((t) => t.forms.some((f) => questionKey(f) === key)) : undefined;
  const learned = language && list.find((t) => t.learned.includes(language));
  const inferred = intent ? list.find((t) => portalTopic(t.id) === intent) : undefined;
  const account = channel === "web" && intent !== "club" && !isClubTopic(intent) && inferred;
  const t = account || exact || learned || inferred;
  function previewAnswer() {
    const reason = handoff(q, options, t?.id);
    if (channel === "wa" && reason && !(reason === "Consulta reservada" && isClubTopic(t?.id)))
      return "Esta consulta requiere atención del equipo.";
    if (t?.status === "draft") return "El tema todavía es un borrador.";
    if (t?.status === "paused") return "El tema está en pausa.";
    if (t && t.channel !== "both" && t.channel !== channel) return "El tema no está publicado en este canal.";
    if (t) return example(t, channel, visitor && channel === "wa");
    if (language && !language.blocked) return "COCO necesita una aclaración antes de elegir un tema.";
    return "No encontré una coincidencia en el catálogo.";
  }
  const answer = previewAnswer();
  return (
    <Modal title="Probar COCO" close={close}>
      <p className="kh-small">
        Vista previa del catálogo con datos de ejemplo. Para probar una conversación completa, usá el simulador.
      </p>
      <Field label="Pregunta de prueba">
        <input maxLength={130} placeholder="Ej. ¿Qué hay disponible hoy?" value={q} onChange={(e) => setQ(e.target.value)} />
      </Field>
      <div className="kh-fields">
        <Field label="Canal">
          <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
            <option value="wa">WhatsApp</option>
            <option value="web">Portal web</option>
          </select>
        </Field>
        <Field label="Perfil">
          <select
            value={visitor && channel === "wa" ? "visitor" : "member"}
            disabled={channel === "web"}
            onChange={(e) => setVisitor(e.target.value === "visitor")}
          >
            <option value="member">Socio verificado</option>
            <option value="visitor">No socio</option>
          </select>
        </Field>
      </div>
      {!!key && (
        <>
          {t && <h3>{t.name}</h3>}
          {t?.id==="avisos" && (!visitor||channel==="web") && answer===example(t,channel) ?
            <PreferencePreview question={q} channel={channel} key={channel+q}/> :
            <Preview question={q} text={answer} web={channel === "web"} />}
          {!t && (
            <button className="kh-text" onClick={() => teach(q.trim())}>
              <Plus />
              Enseñarle esta frase
            </button>
          )}
        </>
      )}
      <Button click={() => select(channel === "wa" ? "Simulador" : "Revisión web")}>
        <FlaskConical />
        {channel === "wa" ? "Simulador de WhatsApp" : "Probar reglas del portal"}
      </Button>
    </Modal>
  );
}

export function LearningCenter({ config, act, busy, section, select, data, simulation, setSimulation, openChat }: Props) {
  const catalog = config.catalog!,
    learning = config.learning!,
    options = config.options;
  const expressions = learning.expressions ?? [];
  const list = useMemo(() => libraryTopics(config.options, config.catalog!, config.learning?.expressions ?? []), [config]);
  const [selected, setSelected] = useState("disponibilidad");
  const [phrase, setPhrase] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<Channel>("wa");
  const [edit, setEdit] = useState<EditMode>("new");
  const [seed, setSeed] = useState("");
  const [term, setTerm] = useState("");
  const [web, setWeb] = useState<number>();
  const reviewing = section === "Revisión web";
  useEffect(() => {
    if (reviewing) return;
    let live = true;
    api<Summary>("/api/coco/aprendizaje?days=7&scope=")
      .then((report) => {
        if (live) setWeb(report.groups.filter((g) => g.recent).length);
      })
      .catch(() => {
        if (live) setWeb(undefined);
      });
    return () => {
      live = false;
    };
  }, [reviewing]);
  const filtered = search ? list.filter((t) => topicMatches(t, search)) : list;
  const topic = filtered.find((t) => t.id === selected) || filtered[0] || list[0];
  const all = forms(topic);
  const question = all.includes(phrase) ? phrase : all[0];
  const learned = topic.learned.find((e) => e.key === question);
  const preview = topic.channel === "both" ? channel : topic.channel;
  const visible = expanded || all.indexOf(question) >= 4 ? all : all.slice(0, 4);
  const suggestions = expressions.filter((x) => x.conflict || x.hint);
  const pending = catalog.pending.filter((x) => !options.dismissed?.includes(questionKey(x.question)));
  const proposals = learning.proposals.filter((p) => p.state === "pending");
  const count = pending.length + proposals.length + suggestions.length + (web || 0);
  const history = catalog.changes ?? [];
  const expression = expressions.find((x) => x.key === term);
  const controls = { config, busy, act };
  const close = () => select("");
  const choose = (t: Topic, q = "") => {
    setSelected(t.id);
    setPhrase(q);
    setExpanded(false);
  };
  const find = (s: string) => {
    setSearch(s);
    const next = list.find((t) => topicMatches(t, s));
    if (s && next)
      choose(
        next,
        forms(next).find((f) => normalize(f).includes(normalize(s))),
      );
  };
  const start = (mode: EditMode, value = "") => {
    setEdit(mode);
    setSeed(value);
    select("Edición");
  };
  const reviewTerm = (key: string) => {
    setTerm(key);
    select("Expresión");
  };
  const reviewQuestion = (q: string) => {
    setSeed(q);
    select("Consulta");
  };
  const discard = async () => {
    const dismissed = [...(options.dismissed ?? []), questionKey(seed)].slice(-150);
    const result = await act(
      { action: "configure", revision: config.revision, options: { ...options, dismissed } },
      "Consulta archivada",
    );
    if (result) select("Para revisar");
  };
  const input = (
    <label className="kh-search">
      <Search />
      <input
        type="search"
        aria-label="Buscar un tema o una pregunta"
        placeholder="Buscar tema o frase…"
        maxLength={130}
        value={search}
        onChange={(e) => find(e.target.value)}
      />
    </label>
  );
  const entries = (
    <div className="kh-list">
      {filtered.map((t) => {
        const Icon = topicIcon(t),
          n = forms(t).length;
        return (
          <button
            key={t.id}
            className="kh-choice"
            aria-current={t.id === topic.id}
            onClick={() => {
              choose(t, t.id === topic.id ? question : "");
              close();
            }}
          >
            <span className="kh-square">
              <Icon />
            </span>
            <span className="kh-item-copy">
              {t.name}
              <span className="kh-small">
                {n} {n === 1 ? "frase" : "frases"} · {t.status === "on" ? channelNames[t.channel] : labels[t.status]}
              </span>
            </span>
            <ChevronRight />
          </button>
        );
      })}
      {!filtered.length && <p className="kh-small">Sin coincidencias.</p>}
    </div>
  );

  return (
    <>
      <div className="kh">
        <div className="kh-frame">
          <header className="kh-top">
            <div className="kh-brand">
              <Mark />
              <div>
                <div className="kh-brand-name">COCO · República Cannabis</div>
                <h1>Centro de aprendizaje</h1>
              </div>
            </div>
            <button className="kh-button kh-main" onClick={() => select("Enseñarle a COCO")}>
              <Plus />
              Enseñarle a COCO
            </button>
          </header>
          <div className="kh-toolbar">
            {input}
            <button className={"kh-button" + (count ? " kh-inbox" : "")} onClick={() => select("Para revisar")}>
              <Tray />
              {count ? count + " para revisar" : web === undefined ? "Para revisar" : "Al día"}
            </button>
            <Button click={() => select("Probar COCO")}>
              <MessagesSquare />
              Probar COCO
            </Button>
            <button className="kh-button" aria-label="Historial de cambios" onClick={() => select("Historial de cambios")}>
              <History />
              <span className="kh-desktop">Historial</span>
            </button>
          </div>
          <div className="kh-split">
            <aside className="kh-index" aria-label="Temas del Club">
              <div className="kh-index-head kh-spread">
                <span className="kh-label">Temas</span>
                <span className="kh-small">
                  {filtered.length !== list.length && filtered.length + " de "}
                  {list.length}
                </span>
              </div>
              {entries}
            </aside>
            <section className="kh-topic" aria-label="Conocimiento del tema">
              <button className="kh-mobile kh-choice" onClick={() => select("Temas")}>
                <ListFilter />
                <span className="kh-item-copy">Buscar entre {list.length} temas</span>
                <ChevronDown />
              </button>
              {!filtered.length ? (
                <div className="kh-multiline">
                  <h2>No encontré ese tema</h2>
                  <Button click={() => start("new", search)}>
                    <Plus />
                    Crear respuesta
                  </Button>
                  <Button click={() => find("")}>Ver todos los temas</Button>
                </div>
              ) : (
                <>
                  <div className="kh-topic-head">
                    <div className="kh-spread kh-unfixed">
                      <div className="kh-line">
                        <h2>{topic.name}</h2>
                        <span className={"kh-status " + topic.status}>{labels[topic.status]}</span>
                      </div>
                      <Button click={() => start("edit")}>
                        <Pencil />
                        Editar
                      </Button>
                    </div>
                    <div className="kh-line kh-meta">
                      <span className="kh-caption">
                        {topic.editable ? <FileText /> : <Database />}
                        {sourceName(topic)}
                      </span>
                      <span className="kh-caption">
                        {topic.member || topic.channel === "web" ? (
                          <>
                            <LockKeyhole />
                            {audiences.member}
                          </>
                        ) : (
                          <>
                            <Users />
                            {audiences.all}
                          </>
                        )}
                      </span>
                      {!!topic.usage?.count && <span className="kh-usage">{topic.usage.count} consultas</span>}
                    </div>
                  </div>
                  <div className="kh-multiline">
                    <div className="kh-spread kh-unfixed">
                      <h3>Cómo lo preguntan</h3>
                      <button className="kh-text" onClick={() => start("alias")}>
                        <Plus />
                        Agregar frase
                      </button>
                    </div>
                    <div className="kh-chips">
                      {visible.map((f, i) => (
                        <button className="kh-chip" key={i} aria-pressed={question === f} onClick={() => setPhrase(f)}>
                          {question === f && <Check />}
                          {f}
                        </button>
                      ))}
                      {all.length > 4 && (
                        <button
                          className="kh-chip kh-toggle"
                          onClick={() => {
                            if (visible.length === all.length) {
                              setPhrase("");
                              setExpanded(false);
                            } else setExpanded(true);
                          }}
                        >
                          {visible.length === all.length ? "Ver menos" : "Ver " + (all.length - 4) + " más"}
                        </button>
                      )}
                    </div>
                    <div className="kh-line kh-hint">
                      {learned ? (
                        <>
                          <Sparkles />
                          {learned.manual ? "Fijada por el equipo" : "Aprendida en conversaciones"}
                        </>
                      ) : (
                        <>
                          <UserCheck />
                          {question === all[0] ? "Pregunta principal" : "Frase del catálogo"}
                        </>
                      )}
                      {learned ? (
                        <button className="kh-text" onClick={() => reviewTerm(learned.key)}>
                          Revisar expresión
                        </button>
                      ) : (
                        (question !== all[0] || topic.index !== undefined) && (
                          <button className="kh-text" onClick={() => start(question === all[0] ? "edit" : "phrase")}>
                            Corregir frase
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  <div className="kh-multiline">
                    <div className="kh-spread kh-unfixed">
                      <h3>{topic.status === "on" ? "Así responde COCO" : "Vista previa sin publicar"}</h3>
                      {topic.channel === "both" ? (
                        <label className="kh-pick">
                          {preview === "wa" ? <MessageCircle /> : <Globe />}
                          <select
                            aria-label="Canal de la vista previa"
                            value={preview}
                            onChange={(e) => setChannel(e.target.value as Channel)}
                          >
                            <option value="wa">WhatsApp</option>
                            <option value="web">Portal web</option>
                          </select>
                          <ChevronDown />
                        </label>
                      ) : (
                        <span className="kh-caption">{channelNames[preview]}</span>
                      )}
                    </div>
                    {topic.id==="avisos"?<PreferencePreview key={preview+question} question={question} channel={preview}/>:
                      <Preview question={question} text={example(topic, preview)} web={preview === "web"} />}
                    <div className="kh-spread kh-unfixed">
                      <span className="kh-caption">
                        <ShieldCheck />
                        {note(topic)}
                      </span>
                      {topic.status === "draft" ? (
                        <button className="kh-text" onClick={() => start("edit")}>
                          <Send />
                          Publicar borrador
                        </button>
                      ) : (
                        <button className="kh-text kh-dim" onClick={() => start("pause")}>
                          {topic.status === "on" ? (
                            <>
                              <Pause />
                              Pausar tema
                            </>
                          ) : (
                            <>
                              <Play />
                              Reactivar tema
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
          <footer className="kh-foot">
            <button className="kh-text" onClick={() => select("Vocabulario")}>
              <Languages />
              Vocabulario
            </button>
            <button className="kh-text" onClick={() => select("Correcciones")}>
              <ClipboardCheck />
              Correcciones
            </button>
            <button className="kh-text" onClick={() => select("Rendimiento")}>
              <ChartNoAxesCombined />
              Rendimiento
            </button>
          </footer>
        </div>
      </div>
      {section === "Temas" && (
        <Modal title={section} close={close}>
          {input}
          <div className="kh-mob-list">{entries}</div>
        </Modal>
      )}
      {section === "Enseñarle a COCO" && (
        <Modal title={section} close={close}>
          <Option
            icon={BookOpen}
            label="Nueva respuesta"
            description="Creá un tema o guardalo como borrador."
            click={() => start("new")}
          />
          <Option
            icon={MessagesSquare}
            tone="blue"
            label="Otra forma de preguntar"
            description="Asociá una frase a un tema que COCO ya conoce."
            click={() => start("alias")}
          />
          <Option
            icon={Pencil}
            tone="purple"
            label={"Corregir «" + topic.name + "»"}
            description="Revisá el contenido y los canales donde se usa."
            click={() => start("edit")}
          />
        </Modal>
      )}
      {section === "Edición" && (
        <Teach
          {...controls}
          mode={edit}
          list={list}
          topic={topic}
          phrase={question}
          seed={seed}
          close={close}
          done={(f) => {
            setSelected(f.topic);
            setPhrase(f.phrase || "");
            setExpanded(false);
            setSearch("");
            close();
          }}
        />
      )}
      {section === "Probar COCO" && (
        <Probe
          list={list}
          options={options}
          expressions={expressions}
          select={select}
          close={close}
          teach={(q) => start("alias", q)}
        />
      )}
      {section === "Para revisar" && (
        <Modal title={section} close={close}>
          {count === 0 && web !== undefined && <p>Estás al día. No quedaron consultas para revisar.</p>}
          {!!proposals.length && (
            <Option
              icon={ClipboardCheck}
              label="Correcciones pendientes"
              description={proposals.length + " para revisar en WhatsApp"}
              click={() => select("Correcciones")}
            />
          )}
          {(web === undefined || web > 0) && (
            <Option
              icon={Globe}
              label="Revisión web"
              tone="blue"
              description={web === undefined ? "Abrir la revisión del portal" : web + " para revisar en los últimos 7 días"}
              click={() => select("Revisión web")}
            />
          )}
          {suggestions.map((s) => (
            <Option
              key={s.key}
              icon={Languages}
              tone="purple"
              label={s.key}
              description={s.conflict ? "Hay interpretaciones distintas" : "Confirmá qué significa esta expresión"}
              click={() => reviewTerm(s.key)}
            />
          ))}
          {pending.map((s) => (
            <Option
              key={s.question}
              icon={MessageCircle}
              label={s.question}
              description={"Sin respuesta · " + s.count + " consultas"}
              click={() => reviewQuestion(s.question)}
            />
          ))}
        </Modal>
      )}
      {section === "Consulta" && (
        <Modal title="Consulta pendiente" close={close} busy={busy} back={() => select("Para revisar")}>
          <h3>{seed}</h3>
          <Option
            icon={Plus}
            label="Agregar a un tema"
            description="Vincular la frase a una respuesta existente."
            click={() => start("alias", seed)}
            disabled={busy}
          />
          <Option
            icon={BookOpen}
            label="Nueva respuesta"
            description="Crear un tema con esta pregunta."
            click={() => start("new", seed)}
            disabled={busy}
          />
          <Option
            icon={Archive}
            label="Archivar"
            description="Quitarla de la lista sin enseñársela a COCO."
            click={discard}
            disabled={busy}
          />
        </Modal>
      )}
      {section === "Historial de cambios" && (
        <Modal title={section} close={close}>
          {!history.length ? (
            <p>Acá vas a ver los próximos cambios del catálogo.</p>
          ) : (
            <>
              <p className="kh-small">Se guardan los últimos 20 cambios del catálogo. Podés deshacer el más reciente.</p>
              {history.map((h, i) => (
                <div key={h.id} className="kh-multiline">
                  <div>
                    <b>{h.label}</b>
                    <p className="kh-small">
                      {h.author} · {new Date(h.at).toLocaleString("es-AR")}
                    </p>
                  </div>
                  {!i && (
                    <Button click={() => start("undo")}>
                      <RotateCcw />
                      Deshacer último cambio
                    </Button>
                  )}
                </div>
              ))}
            </>
          )}
          <Button click={() => select("Correcciones")}>Ver correcciones del equipo</Button>
        </Modal>
      )}
      {section === "Expresión" && (
        <Modal title="Revisar expresión" close={close} busy={busy} legacy>
          {expression ? (
            <ExpressionRow key={expression.revision} item={expression} act={act} busy={busy} />
          ) : (
            <p>Esta expresión ya no está disponible.</p>
          )}
        </Modal>
      )}
      {section === "Vocabulario" && (
        <Modal title={section} close={close} busy={busy} legacy>
          <Vocabulary {...controls} items={expressions} />
        </Modal>
      )}
      {section === "Correcciones" && (
        <Modal title={section} close={close} busy={busy} legacy>
          <Corrections {...controls} items={learning.proposals} />
        </Modal>
      )}
      {section === "Rendimiento" && (
        <Modal title={section} close={close} legacy>
          <Performance learning={learning} review={() => select("Correcciones")} openChat={openChat} />
          {!!catalog.system.length && (
            <section className="panel cc-section">
              <h3>Respuestas del sistema</h3>
              {catalog.system.map((s) => (
                <p key={s.id}>
                  <b>
                    {s.question} · {s.count}
                  </b>{" "}
                  {s.answer}
                </p>
              ))}
            </section>
          )}
        </Modal>
      )}
      {section === "Simulador" && (
        <Modal title="Simulador de WhatsApp" close={close} busy={busy} legacy>
          <Simulator {...controls} simulation={simulation} setSimulation={setSimulation} data={data} />
        </Modal>
      )}
    </>
  );
}
