"use client";

import { useState, type ReactNode } from "react";
import { BookOpen, Bot, Clock, Cpu, QrCode, Save, ShieldCheck, Smartphone } from "lucide-react";
import { settings, type Options } from "@/lib/coco/rules";
import type { Controls } from "./inbox";
import Image from "next/image";

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return <section className="panel cc-section"><h2 className="panel-title cc-row">{icon}{title}</h2>{children}</section>;
}
function Field({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <label><span className="label">{title}</span>{children}{hint && <span className="hint">{hint}</span>}</label>;
}

export function Preferences({ config, act, busy, showCatalog }: Controls & { showCatalog: () => void }) {
  const [opt, set] = useState(config.options);
  const [error, setError] = useState("");
  const update = (patch: Partial<Options>) => { set({ ...opt, ...patch }); setError(""); };
  const save = async () => {
    const result = settings.safeParse(opt);
    if (!result.success) {
      const issue = result.error.issues[0];
      setError(issue.code === "custom" ? issue.message : "Revisá el nombre, las respuestas y los valores de tiempo.");
      return;
    }
    await act({ action: "configure", options: result.data, revision: config.revision }, "Configuración guardada");
  };
  return <div className="cc-config">
    <div className="cc-columns">
      <div className="stack">
        <Section title="Cómo responde Coco" icon={<Bot />}>
          <p>Todos los chats nuevos empiezan en pausa. En cada conversación elegí <strong>Solo borradores</strong> o <strong>Automático</strong> y tocá <strong>Coco en pausa</strong>. El cambio se aplica a los próximos mensajes de ese chat.</p>
          <p>Para volver a pausarlo, tocá <strong>Coco activo</strong>. Desde la bandeja, <strong>Pausar todo</strong> detiene la atención en todos los chats.</p>
          <Field title="Nombre del asistente"><input className="input" value={opt.name} maxLength={40} onChange={e => update({ name: e.target.value })} /></Field>
          <Field title="Tono de los borradores"><textarea rows={3} className="textarea" maxLength={1200} value={opt.style} onChange={e => update({ style: e.target.value })} /></Field>
          <Field title="Información para nuevos socios" hint="Usá solo información pública sobre el alta. Coco consulta los datos de cada socio por separado.">
            <textarea className="textarea" rows={5} maxLength={4000} placeholder="Pasos para asociarse, tiempos de revisión, horarios de atención para el alta…" value={opt.info} onChange={e => update({ info: e.target.value })} />
          </Field>
          <Field title={"Creatividad de los borradores · " + opt.temperature.toFixed(1)} hint="Cuanto más bajo el valor, más predecible el texto.">
            <input className="cc-range" type="range" min="0" max="1" step="0.1" value={opt.temperature} onChange={e => update({ temperature: Number(e.target.value) })} />
          </Field>
        </Section>
        <Section title="Preguntas y respuestas" icon={<BookOpen />}>
          <p>En el catálogo podés aprobar respuestas y desactivar temas. Si una consulta queda fuera de alcance, Coco lo explica y sigue disponible para la próxima pregunta.</p>
          <button type="button" className="btn btn-quiet" onClick={showCatalog} disabled={busy || JSON.stringify(config.options) !== JSON.stringify(opt)}>Ver catálogo</button>
        </Section>
      </div>
      <div className="stack">
        <Section title="Cuentas de socios" icon={<Smartphone />}>
          <p>Si el número coincide con una única cuenta activa y verificada, Coco saluda por el nombre y puede responder «¿Cómo van mis pedidos?» y «¿Cuándo vence mi REPROCANN?». Vuelve a consultar la ficha en cada repregunta.</p>
          <p>El chat muestra las cantidades por estado y el vencimiento registrado en el Club. Para cambiar el domicilio o el teléfono, Coco guía al socio a <strong>Mis datos</strong> en el portal.</p>
          <p><strong>MI CUENTA</strong> muestra las opciones de consulta. <strong>MIS AVISOS</strong> permite ver y cambiar las comunicaciones opcionales con confirmación. <strong>DESVINCULAR</strong> desactiva el reconocimiento.</p>
          <p>El socio puede volver a activarlo desde Mis datos. La pausa de Coco sigue impidiendo el envío de respuestas automáticas.</p>
        </Section>
        <Section title="Horario y espera" icon={<Clock />}>
          <label className="check"><input type="checkbox" checked={opt.scheduled} onChange={e => update({ scheduled: e.target.checked })} />Limitar la atención de Coco a un horario</label>
          {opt.scheduled && <>
            <div className="cc-days">{["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"].map((d, i) =>
              <button key={d} aria-pressed={opt.days.includes(i)} onClick={() => update({ days: opt.days.includes(i) ? opt.days.filter(day => day !== i) : [...opt.days, i] })}>{d}</button>)}</div>
            <div className="cc-pair">
              <Field title="Desde"><input type="time" className="input" value={opt.start} onChange={e => update({ start: e.target.value })} /></Field>
              <Field title="Hasta"><input type="time" className="input" value={opt.end} onChange={e => update({ end: e.target.value })} /></Field>
            </div>
            <p>Hora de Buenos Aires. Fuera de horario los chats pasan al equipo.</p>
          </>}
          <Field title="Espera antes de responder (segundos)" hint="De 0 a 120 segundos desde el último mensaje.">
            <input type="number" className="input" min={0} max={120} value={opt.delay} onChange={e => update({ delay: Number(e.target.value) })} />
          </Field>
        </Section>
        <Section title="Intervención del equipo" icon={<ShieldCheck />}>
          <Field title="Palabras para derivar" hint="Separalas con comas."><textarea className="textarea" value={opt.handoff} maxLength={600} onChange={e => update({ handoff: e.target.value })} /></Field>
          <p>Si el socio pide una persona, usa una palabra de derivación o el equipo responde desde el teléfono, Coco deja el chat para atención humana. Un adjunto o un tema desactivado no interrumpen el automático.</p>
          <p>Coco puede informar estados. Las operaciones, los pagos y las consultas médicas quedan fuera de la automatización.</p>
        </Section>
      </div>
    </div>
    <div className="cc-save panel">
      {error ? <span role="alert">{error}</span> : <span>Los cambios se aplican a los próximos mensajes y cancelan borradores pendientes.</span>}
      <button className="btn" onClick={save} disabled={busy || JSON.stringify(config.options) === JSON.stringify(opt)}><Save />Guardar cambios</button>
    </div>
  </div>;
}


const states = { idle: "Sin vincular", starting: "Preparando el QR", qr: "Esperando escaneo",
  connected: "Vinculado", reconnecting: "Reconectando", error: "Revisar conexión" };

export function Connections({ number, config, busy, act, operator }: Controls & { number: string; operator: boolean }) {
  const [accepted, accept] = useState(false);
  const linked = config.state === "connected";
  const pairing = config.state === "starting" || config.state === "qr";
  return <div className="cc-columns">
    <Section title="WhatsApp Business" icon={<Smartphone />}>
      <div className="cc-between">
        <strong>{config.phone || (number ? "+" + number : "Línea de la asociación")}</strong>
        <span role="status" className={"chip " + (linked ? "chip-ok" : "chip-warn")}>{states[config.state]}</span>
      </div>
      {config.demo ? <p className="note note-warn">Este entorno es de prueba. La vinculación se habilita en el panel de producción.</p> :
        linked ? <>
          <p className="note note-ok">WhatsApp Business está vinculado a la Mac del club. {config.paused && "Coco sigue en pausa."}</p>
          <p>Para desvincular la línea, abrí Dispositivos vinculados en el celular de la asociación y cerrá la sesión de Hermes Agent.</p>
        </> : config.state === "reconnecting" ? <p>Hermes está recuperando la conexión. Revisá la conexión a internet de la Mac.</p> :
        <>
          <ol className="cc-steps">
            <li>Abrí <strong>WhatsApp Business</strong> en el celular de la asociación.</li>
            <li>Entrá en <strong>Configuración</strong> o en el menú de tres puntos. Elegí <strong>Dispositivos vinculados</strong>.</li>
            <li>Tocá <strong>Vincular un dispositivo</strong> y escaneá el código de esta pantalla.</li>
          </ol>
          {config.error && <p className="note note-warn">{config.error}</p>}
          {!pairing && <>
            <p>Hermes usa un puente no oficial de WhatsApp Web. WhatsApp podría limitar o suspender la línea. Al vincularla, el equipo de atención podrá ver las conversaciones individuales que reciba Coco.</p>
            <label className="check"><input type="checkbox" checked={accepted} onChange={e => accept(e.target.checked)} />
              Tengo autorización para vincular el número de la asociación y entiendo el riesgo.</label>
            <button className="btn" disabled={busy || !accepted} onClick={() => { accept(false); void act({ action:"qr" }); }}>
              <QrCode />Generar QR</button>
          </>}
          {pairing && !config.error && <>
            {config.qr ? <Image className="cc-qr" alt="Código QR para vincular WhatsApp Business" unoptimized width={360} height={360} src={config.qr} /> :
              <p role="status" className="cc-loading">Esperando el código de WhatsApp…</p>}
            <p>El código vence y se actualiza solo. Mantené esta pantalla abierta. No lo reenvíes ni hagas capturas.</p>
            <button className="btn btn-quiet" disabled={busy} onClick={() => act({ action:"cancelQR" })}>Cancelar vinculación</button>
          </>}
        </>}
    </Section>
    <div className="stack">
      <Section title="Motor de la asociación" icon={<Cpu />}>
        <div className="cc-between"><strong>Hermes · {config.modelName || "Ollama"}</strong><span className={"chip " + (config.online ? "chip-ok" : "chip-warn")}>
          {config.online ? "En línea" : "Sin conexión"}</span></div>
        <p>El teléfono se vincula a la Mac del club. La Mac tiene que seguir encendida, con Docker y Ollama en funcionamiento.</p>
        <p>La sesión y los mensajes se guardan en la Mac. Los chats empiezan en pausa hasta que administración los active de forma individual.</p>
      </Section>
      <Section title={operator ? "Acceso de operador" : "Atención institucional"} icon={<ShieldCheck />}>
        {operator && <p>Podés vincular WhatsApp, tomar chats, revisar borradores y responder. Administración elige en qué chats se activa Coco.</p>}
        <p>La bandeja muestra las fotos y los audios de hasta 16 MB de los chats individuales. Coco transcribe los audios en la Mac y responde por escrito según el modo del chat. Los archivos y las transcripciones se guardan cifrados y se borran automáticamente a los 7 días. Los grupos, los mensajes temporales o de una sola visualización y los demás archivos quedan en WhatsApp.</p>
        {!operator && <p>Si contestás desde el celular, Coco pausa ese chat. La coincidencia de teléfono no da acceso al legajo ni al chat privado de Hermes.</p>}
      </Section>
    </div>
  </div>;
}
