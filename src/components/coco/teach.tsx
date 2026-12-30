"use client";

import { useState } from "react";
import { Check, Eye, LockKeyhole, RotateCcw, Trash2 } from "lucide-react";
import { knowledge } from "@/lib/coco/knowledge";
import { audiences, channelNames, example, setEnabled, setVariants, type Topic } from "@/lib/coco/library";
import {
  handoff,
  isClubTopic,
  maxVariants,
  normalize,
  portalTopic,
  publicAnswers,
  questionKey,
  settings,
  type Channel,
  type Options,
} from "@/lib/coco/rules";
import type { Controls } from "./inbox";
import { Button, Field, Modal, Preview } from "./center-ui";

export type EditMode = "new" | "edit" | "alias" | "phrase" | "pause" | "undo";
type Focus = { topic: string; phrase?: string };
type Props = Controls & {
  mode: EditMode;
  list: Topic[];
  topic: Topic;
  phrase: string;
  seed: string;
  close: () => void;
  done: (focus: Focus) => void;
};

function conflict(text: string) {
  return (
    /(?:\d[ .()-]*){7,}|[\w.-]+@[\w.-]+\.\w+|\b(?:dni|cuil|cbu|password|contrasena)\b/i.test(normalize(text)) ||
    /[\w.-]+@[\w.-]+\.\w+/.test(text)
  );
}

export function Teach({ mode, busy, act, close, done, ...props }: Props) {
  // Congelar la versión leída al abrir. El sondeo de la bandeja no debe
  // aplicar una edición sobre un catálogo distinto mientras se escribe.
  const [{ config, list, topic, phrase, seed }] = useState(props);
  const old = config.options;
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [remove, setRemove] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reset, setReset] = useState(false);
  const [target, setTarget] = useState(topic.id);
  const creating = mode === "new",
    existing = mode === "edit";
  const custom = creating || topic.index !== undefined;
  const [name, setName] = useState(creating ? "" : topic.name);
  const [question, setQuestion] = useState(
    creating || mode === "alias" ? seed : mode === "phrase" ? phrase : topic.forms[0],
  );
  const [answer, setAnswer] = useState(creating ? "" : topic.answer);
  const [channel, setChannel] = useState<Channel>(creating ? "both" : topic.channel);
  const [member, setMember] = useState(creating ? false : topic.member);
  const editable = creating || topic.editable;
  const dest = list.find((t) => t.id === target) || topic;
  const last = config.catalog?.changes?.[0];
  const cancel = (
    <Button click={close} disabled={busy}>
      Cancelar
    </Button>
  );
  const errorNote = error && (
    <div role="alert" className="kh-error">
      {error}
    </div>
  );
  const warn = (s: string) => {
    setError(s);
    setConfirm(false);
  };

  const save = async (options: Options, note: string, focus: Focus, restore?: string) => {
    const parsed = settings.safeParse(options);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      warn(
        issue.code === "custom"
          ? issue.message
          : issue.path.includes("variants")
            ? "Admitimos hasta " + maxVariants + " variantes de 130 caracteres por tema."
            : "Revisá los datos y la extensión de las respuestas.",
      );
      return;
    }
    const body = restore ? { restore } : { options: parsed.data };
    const r = await act({ action: "configure", revision: config.revision, ...body }, note, setError);
    if (r) done(focus);
  };

  if (mode === "pause" || mode === "undo" || deleting) {
    const undo = mode === "undo",
      del = deleting,
      on = topic.status !== "on";
    const title = undo ? "Deshacer último cambio" : del ? "Eliminar tema" : on ? "Reactivar tema" : "Pausar tema";
    const apply = () => {
      if (undo) {
        if (last) void save(old, "Se restauró el catálogo anterior", { topic: "disponibilidad" }, last.id);
        return;
      }
      const o = structuredClone(old);
      if (del && topic.index !== undefined) o.topics.splice(topic.index, 1);
      else setEnabled(o, topic, on);
      void save(o, del ? "Tema eliminado" : on ? "Tema reactivado" : "Tema en pausa", {
        topic: del ? "disponibilidad" : topic.id,
      });
    };
    return (
      <Modal
        title={title}
        close={close}
        back={del ? () => setDeleting(false) : undefined}
        busy={busy}
        footer={
          <>
            {cancel}
            <Button primary disabled={busy || (undo && !last)} click={apply}>
              {title}
            </Button>
          </>
        }
      >
        <p>
          {undo
            ? "Se restaurará el catálogo anterior a «" +
              last?.label +
              "». Se conservarán los chats y la configuración de atención."
            : del
              ? "Se eliminarán «" + topic.name + "» y sus frases."
              : on
                ? "COCO volverá a responder sobre «" + topic.name + "» en " + channelNames[topic.channel] + "."
                : "COCO dejará de responder sobre «" +
                  topic.name +
                  "» en " +
                  channelNames[topic.channel] +
                  ". Se conservarán las frases y la respuesta."}
        </p>
        {topic.id === "pedidos" && mode === "pause" && (
          <p className="kh-info">En WhatsApp esto también afecta el historial y el acceso al armado de pedidos.</p>
        )}
        {errorNote}
      </Modal>
    );
  }

  if (mode === "alias" || mode === "phrase") {
    const change = mode === "phrase",
      position = topic.forms.indexOf(phrase);
    const moving = change && dest !== topic;
    const submit = () => {
      const q = question.trim();
      if (!remove && (!questionKey(q) || conflict(q))) return warn("Usá una expresión general, sin datos personales.");
      if (
        !remove &&
        list.some((t) =>
          t.forms.some((f, i) => !(change && t === topic && i === position) && questionKey(f) === questionKey(q)),
        )
      )
        return warn("Esa frase o una variante equivalente ya figura en el catálogo.");
      if (!remove && dest.index !== undefined && handoff(q, old))
        return warn("Esta consulta está reservada o tiene una derivación configurada.");
      if ((remove || moving) && !confirm) {
        setConfirm(true);
        return;
      }
      const o = structuredClone(old);
      if (change) {
        if (position < 1) return warn("La pregunta principal se conserva. Elegí otra frase.");
        const list = topic.forms.slice(1);
        if (remove || moving) list.splice(position - 1, 1);
        else list[position - 1] = q;
        setVariants(o, topic, list);
      }
      if (!remove && (!change || moving)) setVariants(o, dest, [...dest.forms.slice(1), q]);
      void save(o, remove ? "Frase quitada" : change ? "Frase corregida" : "Frase agregada", {
        topic: remove ? topic.id : dest.id,
        phrase: remove ? undefined : q,
      });
    };
    const action = remove ? "Quitar frase" : moving ? "Mover frase" : change ? "Guardar cambios" : "Agregar frase";
    return (
      <Modal
        title={change ? "Corregir frase" : "Otra forma de preguntar"}
        close={close}
        busy={busy}
        back={
          confirm
            ? () => {
                setConfirm(false);
                setRemove(false);
              }
            : undefined
        }
        footer={
          <>
            {change && !confirm ? (
              <button
                className="kh-text kh-danger"
                disabled={busy}
                onClick={() => {
                  setRemove(true);
                  setConfirm(true);
                  setError("");
                }}
              >
                <Trash2 />
                Quitar frase
              </button>
            ) : (
              cancel
            )}
            <Button primary disabled={busy || (!remove && !question.trim())} click={submit}>
              <Check />
              {action}
            </Button>
          </>
        }
      >
        {confirm ? (
          <p>
            {remove
              ? "¿Quitamos «" + phrase + "» de " + topic.name + "?"
              : "«" + question + "» pasará de " + topic.name + " a " + dest.name + "."}
          </p>
        ) : (
          <>
            <Field label="¿Cómo lo dice la gente?">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ej. ¿Me mostrás la pizarra?"
                maxLength={130}
              />
            </Field>
            <Field label="COCO debe consultar">
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.status !== "on" ? " · Sin publicar" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <h3>Vista previa · {channelNames[dest.channel]}</h3>
            <Preview question={question} text={example(dest, dest.channel === "web" ? "web" : "wa")} />
            <p className="kh-small">
              La frase usará los permisos del tema. {dest.member ? "El ejemplo usa datos ficticios." : ""}{" "}
              {dest.forms.length - 1} de {maxVariants} variantes.
            </p>
          </>
        )}
        {errorNote}
      </Modal>
    );
  }

  const isDraft = creating || topic.status === "draft";
  const apply = (draft: boolean) => {
    const o = structuredClone(old);
    const q = question.trim(),
      a = answer.trim(),
      title = name.trim();
    if (custom && (!title || !q || conflict(q) || conflict(title)))
      return warn("Completá el tema y la pregunta sin datos personales.");
    if (editable && !reset && (!a || conflict(a))) return warn("Escribí una respuesta general, sin datos personales.");
    if (custom && list.some((t) => (creating || t.id !== topic.id) && normalize(t.name) === normalize(title)))
      return warn("Ya existe otro tema con ese nombre.");
    if (custom && !draft && (handoff(q, old) || handoff(a, old, null, true)))
      return warn("El texto corresponde a una consulta reservada o derivada. Usá un tema del sistema para estas frases.");
    if (creating && o.topics.length >= 20) return warn("Ya hay 20 temas personalizados. Podés editar o eliminar uno.");
    if (!draft && !confirm) {
      setConfirm(true);
      setError("");
      return;
    }
    let id = topic.id;
    if (custom) {
      const i = creating ? o.topics.length : topic.index!;
      id = "custom-" + i;
      o.topics[i] = {
        ...o.topics[i],
        question: q,
        answer: a,
        title,
        channel,
        membersOnly: member,
        draft,
        enabled: !draft && (creating || topic.status !== "paused"),
      };
    } else {
      if (portalTopic(topic.id)) o.channels = { ...o.channels, [topic.id]: channel };
      if (isClubTopic(topic.id)) {
        if (reset && o.clubAnswers) delete o.clubAnswers[topic.id];
        else if (a !== topic.answer) o.clubAnswers = { ...o.clubAnswers, [topic.id]: a };
      } else {
        const key = publicAnswers.find((k) => k === topic.id);
        if (key) {
          if (reset && o.answers) delete o.answers[key];
          else if (a !== topic.answer) o.answers = { ...o.answers, [key]: a };
        }
      }
    }
    void save(o, draft ? "Borrador guardado" : isDraft ? "Tema publicado" : "Cambios guardados", { topic: id });
  };
  const restore =
    existing &&
    !custom &&
    (isClubTopic(topic.id) ? old.clubAnswers?.[topic.id] : publicAnswers.some((k) => k === topic.id && old.answers?.[k]));
  const exampleText = reset
    ? isClubTopic(topic.id)
      ? knowledge[topic.id].text
      : "Se recuperará la respuesta original del sistema."
    : editable
      ? answer
      : example(topic, channel === "web" ? "web" : "wa");
  return (
    <Modal
      title={confirm ? "Revisar respuesta" : creating ? "Nueva respuesta" : "Editar tema"}
      close={close}
      busy={busy}
      footer={
        <>
          {confirm ? (
            <Button disabled={busy} click={() => setConfirm(false)}>
              Volver
            </Button>
          ) : isDraft ? (
            <Button disabled={busy} click={() => apply(true)}>
              Guardar borrador
            </Button>
          ) : (
            cancel
          )}
          <Button primary disabled={busy} click={() => apply(false)}>
            {confirm ? (
              <>
                <Check />
                {isDraft ? "Publicar tema" : "Guardar cambios"}
              </>
            ) : (
              <>
                <Eye />
                Ver respuesta
              </>
            )}
          </Button>
        </>
      }
    >
      {confirm ? (
        <>
          <h3>{name}</h3>
          <div className="kh-small">
            {channelNames[channel]} · {member || channel === "web" ? "Solo socios" : "Público general"}
          </div>
          <Preview question={question} text={exampleText} web={channel === "web"} />
          <p className="kh-info">
            {!creating && topic.status === "paused" ? "El tema seguirá en pausa. " : ""}Se aplicará a las próximas consultas.
            No se enviarán mensajes ni se modificarán los cobros.
          </p>
        </>
      ) : (
        <>
          {custom ? (
            <>
              <Field label="Nombre del tema">
                <input
                  maxLength={72}
                  value={name}
                  placeholder="Ej. Talleres del Club"
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Pregunta principal">
                <input
                  maxLength={130}
                  value={question}
                  placeholder="Ej. ¿Dónde veo los próximos talleres?"
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </Field>
            </>
          ) : (
            <h3>{name}</h3>
          )}
          {editable ? (
            <>
              <Field label="Respuesta de COCO">
                <textarea
                  value={answer}
                  maxLength={1000}
                  rows={4}
                  disabled={reset}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Escribí solo información general del Club."
                />
              </Field>
              {restore && (
                <button type="button" className="kh-text" onClick={() => setReset(!reset)}>
                  <RotateCcw />
                  {reset ? "Conservar la respuesta actual" : "Restaurar el texto original"}
                </button>
              )}
            </>
          ) : (
            <div className="kh-info kh-safe">
              <div className="kh-flex">
                <LockKeyhole />
                <b>Respuesta del sistema</b>
              </div>
              {topic.answer}
            </div>
          )}
          <div className="kh-fields">
            <Field label="Canales">
              <select
                value={channel}
                disabled={!custom && !portalTopic(topic.id)}
                onChange={(e) => setChannel(e.target.value as Channel)}
              >
                {Object.entries(channelNames).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quién puede consultarlo">
              <select
                value={member || channel === "web" ? "member" : "all"}
                disabled={!custom || channel === "web"}
                onChange={(e) => setMember(e.target.value === "member")}
              >
                {Object.entries(audiences).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="kh-small">
            El portal requiere una cuenta activa y verificada.{" "}
            {custom
              ? "En WhatsApp, «Solo socios» requiere un número reconocido."
              : "Las consultas de cuenta mantienen sus controles de acceso."}
          </p>
          {existing && custom && (
            <button
              type="button"
              className="kh-text kh-danger"
              onClick={() => {
                setError("");
                setDeleting(true);
              }}
              disabled={busy}
            >
              <Trash2 />
              Eliminar tema
            </button>
          )}
        </>
      )}
      {errorNote}
    </Modal>
  );
}
