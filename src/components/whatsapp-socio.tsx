"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, RefreshCw, Unlink } from "lucide-react";
import { api, errMsg } from "@/lib/client";

type State = { fin: string | null; linea: string | null; excluido: boolean };
const url = "/api/portal/whatsapp";

export function WhatsAppSocio() {
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++version.current;
    try {
      const data = await api<State>(url);
      if (seq !== version.current) return;
      setState(data);
      setError("");
    } catch {
      if (seq === version.current) setError("No pudimos consultar la conexión con WhatsApp. Volvé a intentarlo.");
    }
  }, []);
  useEffect(() => {
    const initial = setTimeout(refresh, 0);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(initial);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  async function change() {
    setBusy(true);
    setError("");
    try {
      await api(url, { body: { accion: state?.excluido ? "permitir" : "quitar" } });
      await refresh();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  }
  return <section className="panel" id="whatsapp" aria-labelledby="wa-heading">
    <div className="panel-head">
      <div>
        <h2 className="panel-title flex items-center gap-2" id="wa-heading"><MessageCircle size={19} /> WhatsApp con Coco</h2>
        <p className="panel-sub">Coco compara el número desde el que escribís con el que guardaste en el Club.</p>
      </div>
      {state && <span className={"chip " + (!state.excluido && state.fin ? "chip-ok" : "")} role="status">
        {state.excluido ? "Desactivado" : state.fin ? "Automático" : "Revisar teléfono"}
      </span>}
    </div>
    <div className="panel-body stack" style={{ gap: 14 }}>
      {error && <p className="note note-warn" role="alert">{error}</p>}
      {!state && !error && <p className="hint" role="status">Consultando la conexión…</p>}
      {state && <>
        {state.excluido ? <p>Desactivaste el reconocimiento. Por WhatsApp solo vas a recibir orientación para nuevos socios.</p> :
          state.fin ? <p>Escribí desde el celular terminado en <strong>{state.fin}</strong>. Coco te reconoce sin pedirte códigos. Con <strong>MI CUENTA</strong> podés consultar la conexión y con <strong>MIS AVISOS</strong>, tu preferencia de comunicaciones.</p> :
          <p>Para que Coco te reconozca, necesitás una cuenta activa y verificada y un celular argentino de uso personal. Revisá el número guardado y su código de área. Si compartís el número con otro socio, consultá con el equipo.</p>}
        {!state.linea && <p className="note">La línea del Club todavía no está disponible. Volvé a revisar cuando esté conectada.</p>}
        {state.fin && !state.excluido && <>
          <p className="hint">Si cambiás de número, actualizalo en Mis datos. Podés desactivar esta opción acá o escribir DESVINCULAR por WhatsApp. El equipo de atención puede leer el chat. No envíes claves, documentos ni datos de salud.</p>
          {state.linea && <a className="btn" href={"https://wa.me/" + state.linea} target="_blank" rel="noreferrer">Abrir WhatsApp del Club</a>}
        </>}
      </>}
      <div className="flex flex-wrap items-center gap-2">
        {state && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={change}>
          {state.excluido ? "Activar reconocimiento" : <><Unlink size={15} />Desactivar reconocimiento</>}
        </button>}
        <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={refresh}><RefreshCw size={15} />Actualizar estado</button>
      </div>
    </div>
  </section>;
}
