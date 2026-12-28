"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, MessageCircle, RefreshCw, Unlink } from "lucide-react";
import { api, errMsg } from "@/lib/client";

type State = {
  fin: string | null; linea: string | null; confirmado: string | null;
  vence: string | null; existe: boolean;
};
type Challenge = { mensaje: string; linea: string; vence: string };
const url = "/api/portal/whatsapp";
const expiry = (iso: string) => new Date(iso).toLocaleString("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function WhatsAppSocio() {
  const [state, setState] = useState<State>();
  const [challenge, setChallenge] = useState<Challenge>();
  const [copied, setCopied] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = state?.existe && !state.confirmado;
  const refresh = useCallback(async () => {
    try {
      const data = await api<State>(url);
      setState(data);
      if (!data.existe || data.confirmado) setChallenge(undefined);
      setError("");
    } catch {
      setError("No pudimos consultar la conexión con WhatsApp. Volvé a intentarlo.");
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    const timer = pending ? setInterval(refresh, 5000) : undefined;
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, pending]);

  async function change(action: "iniciar" | "quitar") {
    setBusy(true);
    setError("");
    try {
      if (action === "iniciar") {
        const result = await api<Challenge>(url, { body: { accion: action, acepto: consent } });
        setChallenge(result);
        setCopied(false);
      } else {
        await api(url, { body: { accion: action } });
        setChallenge(undefined);
      }
      setConsent(false);
      await refresh();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  }
  const linked = !!(state?.confirmado && state.fin);
  const visible = challenge && state?.linea === challenge.linea && state.vence === challenge.vence;
  return <section className="panel" id="whatsapp" aria-labelledby="wa-heading">
    <div className="panel-head">
      <div>
        <h2 className="panel-title flex items-center gap-2" id="wa-heading"><MessageCircle size={19} /> WhatsApp con Coco</h2>
        <p className="panel-sub">Opcional. Podés seguir usando el portal sin vincular tu teléfono.</p>
      </div>
      {linked && <span className="chip chip-ok">Vinculado</span>}
    </div>
    <div className="panel-body stack" style={{ gap: 14 }}>
      {error && <p className="note note-warn" role="alert">{error}</p>}
      {!state && !error && <p className="hint" role="status">Consultando la conexión…</p>}
      {state && <>
        {!state.fin ? <p>Para usar esta opción necesitás una cuenta activa y verificada y un celular argentino de uso personal. Revisá el teléfono guardado con código de área. Si lo compartís con otra cuenta, consultá con el equipo.</p> :
          linked ? <div role="status">
            <strong>Tu celular terminado en {state.fin} está vinculado hasta el {expiry(state.vence!)}.</strong>
            <p>Escribí <strong>MI CUENTA</strong> para consultar la vinculación o <strong>MIS AVISOS</strong> para ver tu preferencia de comunicaciones. Podés cancelar el acceso acá o escribir <strong>DESVINCULAR</strong> desde ese teléfono.</p>
          </div> : null}
        {!state.linea && state.fin && <p className="note">La línea del Club todavía no está disponible. Volvé a revisar cuando esté conectada.</p>}
        {state.fin && !linked && state.linea && (pending ?
          <div className="stack" style={{ gap: 10 }}>
            {visible ? <>
              <p>Desde tu celular terminado en <strong>{state.fin}</strong>, enviá este mensaje por WhatsApp al número del Club <strong>+{challenge.linea}</strong> antes del {expiry(challenge.vence)}.</p>
              <div className="flex flex-wrap items-center gap-2">
                <code style={{ overflowWrap: "anywhere", userSelect: "all" }}>{challenge.mensaje}</code>
                <button className="btn btn-quiet btn-sm" type="button" onClick={async () => {
                  try { await navigator.clipboard.writeText(challenge.mensaje); setCopied(true); }
                  catch { setError("Seleccioná el mensaje completo y copialo manualmente."); }
                }}>{copied ? <Check size={16} /> : <Copy size={16} />}{copied ? "Copiado" : "Copiar mensaje"}</button>
              </div>
              <p className="hint">Usalo una sola vez y solo con el Club. No lo compartas con terceros. La confirmación va a aparecer acá.</p>
              <a className="btn" href={"https://wa.me/" + challenge.linea} target="_blank" rel="noreferrer">Abrir WhatsApp del Club</a>
            </> : <p>Tenés una solicitud en curso. Si perdiste el mensaje, cancelá la solicitud y generá otra.</p>}
          </div> :
          <div className="stack" style={{ gap: 10 }}>
            <p>Vinculá el celular terminado en <strong>{state.fin}</strong> para consultar tu conexión y tu preferencia de avisos. El Club conserva los mensajes en su equipo y administración puede leer el chat. No envíes claves, documentación ni datos de salud.</p>
            <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
              Quiero vincular mi WhatsApp por 30 días. Puedo desvincularlo en cualquier momento.</label>
            <div><button className="btn" type="button" disabled={!consent || busy} onClick={() => change("iniciar")}>Generar mensaje de vinculación</button></div>
          </div>)}
      </>}
      <div className="flex flex-wrap items-center gap-2">
        {state?.existe && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => change("quitar")}><Unlink size={15} />{pending ? "Cancelar solicitud" : "Desvincular mi WhatsApp"}</button>}
        <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={refresh}><RefreshCw size={15} />Actualizar estado</button>
      </div>
    </div>
  </section>;
}
