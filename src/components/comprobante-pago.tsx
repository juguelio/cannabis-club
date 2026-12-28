"use client";

import { ValidatedForm, Input } from "./validated-form";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, FileText, Upload } from "lucide-react";
import { errMsg } from "@/lib/client";
import { formatearCbu } from "@/lib/cbu";
import { detalleEsperado, esperadoDelPedido, type EstadoPago } from "@/lib/comprobante-rules";
import { validarComprobante, type ArchivoElegido } from "@/lib/comprobante-cliente";
import { MAX_SUBIDA_TEXTO, MENSAJE_ARCHIVO_GRANDE } from "@/lib/limites-subida";

const MONEY = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });

export type CobroClub = {
  alias: string | null;
  cbu: string | null;
  titular: string | null;
  banco: string | null;
  nota: string | null;
};

/**
 * Comprobante del aporte: el socio transfiere y sube la foto, el club la mira y decide.
 * No hay pasarela de pago: esta pantalla es la que cierra el circuito.
 *
 * El archivo se valida **antes** de subirlo (tipo y 4 MB, el mismo límite que el servidor) para no
 * hacer esperar a nadie por un error que se sabe en el primer segundo. Desde el celular se ofrece la
 * cámara y la galería por separado: «elegir archivo» en un iPhone abre una lista que asusta.
 */
export function ComprobantePago({
  pickupId,
  aporteEstimado,
  envioArs,
  modo,
  pago,
  pagoMotivo,
  cobro,
  onSubido,
  vencido = false,
  repetirCobro = true,
}: {
  pickupId: string;
  aporteEstimado: number | null;
  envioArs?: number | null;
  /** El modo del pedido: sin esto un envío sin costo cargado se confundiría con un retiro. */
  modo?: "RETIRO" | "ENVIO" | "SUCURSAL";
  pago: EstadoPago;
  pagoMotivo?: string | null;
  cobro: CobroClub;
  onSubido: (pedidoId: string) => void;
  vencido?: boolean;
  /** `false` cuando la pantalla ya muestra alias y CBU arriba: repetirlos es ruido. */
  repetirCobro?: boolean;
}) {
  // Mismo cálculo que el tablero y la cola de aportes: el monto que se le pide al socio y el que el
  // club compara salen de la misma función (`esperadoDelPedido`), no de una suma hecha en cada pantalla.
  const esperado = esperadoDelPedido({
    aporte: aporteEstimado,
    envio: envioArs ?? null,
    modo: modo ?? (envioArs != null ? "ENVIO" : "RETIRO"),
  });
  const total = esperado.esperado;
  const detalle = detalleEsperado(esperado, (n) => MONEY.format(n));
  // El monto sugerido es el total a transferir: pedir 199 y esperar 224 es el bug que reportó el club.
  const [monto, setMonto] = useState(total != null ? String(Math.round(total)) : "");
  const [otroMonto, setOtroMonto] = useState(false);
  const [referencia, setReferencia] = useState("");
  const [archivo, setArchivo] = useState<ArchivoElegido | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [campoError, setCampoError] = useState<"archivo" | "monto" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const [recibido, setRecibido] = useState<{ motivoSinReserva: string | null } | null>(null);
  const [repetir, setRepetir] = useState(false);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);

  const hayCobro = Boolean(cobro.alias || cobro.cbu);
  const rechazo = pago === "RECHAZADO" && (
    <span className="chip chip-danger">Comprobante rechazado{pagoMotivo ? ` · ${pagoMotivo}` : ""}</span>
  );

  if (pago === "APROBADO")
    return <p className="note note-ok" style={{ marginTop: 8 }}>El club aprobó tu comprobante: el aporte está registrado.</p>;

  if (recibido?.motivoSinReserva)
    return <AvisoSinReserva motivo={recibido.motivoSinReserva} />;

  if (pago === "EN_REVISION" || recibido)
    return (
      <p className="note note-mute" style={{ marginTop: 8 }}>
        Comprobante recibido. El pedido queda reservado mientras el club lo revisa.
      </p>
    );

  if (vencido && !repetir && !archivo)
    return (
      <div className="pago-vencido">
        {rechazo}
        <p className="note note-warn">
          La reserva venció. Si ya transferiste, podés enviar el comprobante para volver a pedir lo mismo.
          No vuelvas a transferir.
        </p>
        <button type="button" className="btn" onClick={() => setRepetir(true)}>Ya transferí</button>
      </div>
    );

  async function elegir(file: File | null | undefined) {
    if (!file) return;
    // Si vence mientras elige o cambia la foto, se mantiene abierto el formulario.
    setRepetir(true);
    setError(null);
    setCampoError("archivo");
    const r = await validarComprobante(file);
    if (!r.ok) {
      setArchivo(null);
      setError(r.motivo);
      return;
    }
    setArchivo(r.archivo);
  }

  async function subir() {
    if (!archivo) {
      setCampoError("archivo");
      setError("Primero subí el comprobante.");
      return;
    }
    const importe = Number(monto.replace(",", "."));
    if (monto.trim() && (!Number.isFinite(importe) || importe <= 0)) {
      setCampoError("monto");
      setError("Ingresá el importe transferido como un número mayor que cero.");
      return;
    }
    setCampoError(null);
    setBusy(true);
    setError(null);
    try {
      // Si vence mientras viaja el archivo, es la misma solicitud con la misma prueba.
      const params = new URLSearchParams({ pickupId, repetir: "1" });
      if (monto.trim()) params.set("monto", monto.replace(",", "."));
      if (referencia.trim()) params.set("referencia", referencia.trim());
      const res = await fetch(`/api/portal/comprobante?${params.toString()}`, {
        method: "POST",
        headers: { "Content-Type": archivo.tipo || "application/octet-stream" },
        body: archivo.file,
      });
      if (res.status === 413) throw new Error(MENSAJE_ARCHIVO_GRANDE);
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
        if (json?.error && ["PEDIDO_VENCIDO", "PEDIDO_CERRADO", "PEDIDO_YA_REPETIDO", "ESTADO_CAMBIO", "PAGO_YA_APROBADO", "COMPROBANTE_EN_REVISION"].includes(json.error)) {
          router.refresh();
        }
        // Nunca «Error interno»: si el servidor no explica, se dice qué hacer.
        throw new Error(
          json?.message ??
            (res.status >= 500
              ? "El club no pudo recibir el archivo. Probá de nuevo en un minuto o mandalo por WhatsApp."
              : "No pudimos subir el comprobante."),
        );
      }
      const { comprobante } = (await res.json()) as { comprobante: { pickupId: string; motivoSinReserva: string | null } };
      setRecibido(comprobante);
      setArchivo(null);
      if (camara.current) camara.current.value = "";
      if (galeria.current) galeria.current.value = "";
      onSubido(comprobante.pickupId);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ValidatedForm onSubmit={subir} className="comprobante" style={{ marginTop: 8, display: "grid", gap: 10 }}>
      {rechazo}

      {vencido && (
        <div className="note note-warn" role="status">
          <div>
            <b>No vuelvas a transferir.</b> Al enviar el comprobante intentaremos repetir tu pedido.
            Si ya no hay lugar o stock, administración recibirá la constancia para ayudarte.
          </div>
        </div>
      )}
      <div>
        <b>{vencido || pago === "RECHAZADO" ? "Importe original" : "Transferí"} {total != null ? MONEY.format(total) : "el aporte"}</b>
        {detalle ? <span className="muted"> ({detalle})</span> : null}
      </div>

      {!vencido && hayCobro && repetirCobro ? (
        <div className="cell-meta">
          {cobro.alias ? <>Alias <b>{cobro.alias}</b>{" · "}</> : null}
          {cobro.cbu ? <>CBU <b className="tnum">{formatearCbu(cobro.cbu)}</b>{" · "}</> : null}
          {cobro.titular ? <>{cobro.titular}{" · "}</> : null}
          {cobro.banco ?? ""}
        </div>
      ) : !vencido && !hayCobro ? (
        <p className="muted" style={{ margin: 0 }}>
          El club todavía no cargó los datos para transferir. Pedíselos por WhatsApp y subí el comprobante cuando lo hagas.
        </p>
      ) : null}
      {!vencido && cobro.nota ? <p className="muted" style={{ margin: 0 }}>{cobro.nota}</p> : null}

      {/* Zona del archivo: se puede tocar, soltar o sacar una foto. */}
      <Input
        ref={camara}
        type="file"
        aria-invalid={campoError === "archivo" && error ? true : undefined}
        aria-describedby={campoError === "archivo" && error ? `archivo-error-${pickupId}` : undefined}
        accept="image/*"
        capture="environment"
        onChange={(ev) => void elegir(ev.target.files?.[0])}
        className="sr-only"
        aria-label="Sacar una foto del comprobante"
      />
      <Input
        ref={galeria}
        type="file"
        aria-invalid={campoError === "archivo" && error ? true : undefined}
        aria-describedby={campoError === "archivo" && error ? `archivo-error-${pickupId}` : undefined}
        accept="image/jpeg,image/png,image/webp,application/pdf"
        onChange={(ev) => void elegir(ev.target.files?.[0])}
        className="sr-only"
        id={`comprobante-file-${pickupId}`}
        aria-label="Elegir una captura o un PDF del comprobante"
      />

      {archivo ? (
        <div className="comprobante-archivo">
          {archivo.preview ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img src={archivo.preview} alt="Comprobante elegido" />
          ) : (
            <span className="comprobante-pdf">
              <FileText aria-hidden size={20} /> PDF
            </span>
          )}
          <div className="comprobante-archivo-datos">
            <b>{archivo.nombre}</b>
            <small>{archivo.peso} · {busy ? "Enviando…" : "Sin enviar"}</small>
          </div>
          <button type="button" className="cobro-copiar" disabled={busy} onClick={() => galeria.current?.click()}>
            cambiar
          </button>
          <button
            type="button"
            disabled={busy}
            className="cobro-copiar"
            onClick={() => {
              setArchivo(null);
              setError(null);
              if (camara.current) camara.current.value = "";
              if (galeria.current) galeria.current.value = "";
            }}
          >
            quitar
          </button>
        </div>
      ) : (
        <div
          className={`comprobante-zona${arrastrando ? " comprobante-zona--over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastrando(false);
            void elegir(e.dataTransfer.files?.[0]);
          }}
        >
          <span className="comprobante-zona-txt">
            Arrastrá la foto o el PDF acá
            <small>JPG, PNG, WEBP o PDF · hasta {MAX_SUBIDA_TEXTO}</small>
          </span>
          <div className="comprobante-zona-botones">
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => camara.current?.click()}>
              <Camera aria-hidden size={15} /> Sacar foto
            </button>
            <button type="button" className="btn btn-sm" onClick={() => galeria.current?.click()}>
              <Upload aria-hidden size={15} /> Captura o PDF
            </button>
          </div>
        </div>
      )}

      {campoError === "archivo" && error && <small role="alert" className="field-error" id={`archivo-error-${pickupId}`}>{error}</small>}
      <div className="flex items-center gap-2 flex-wrap">
        <label className="field" style={{ margin: 0 }}>
          <span>N° de operación (opcional)</span>
          <Input
            className="input"
            name="referencia" value={referencia}
            onChange={(ev) => setReferencia(ev.target.value)}
            placeholder="Ej. 0012345"
            style={{ maxWidth: 180 }}
          />
        </label>
        {otroMonto ? (
          <label className="field" style={{ margin: 0 }}>
            <span>Monto transferido</span>
            <Input
              className="input tnum"
              inputMode="decimal"
              aria-invalid={campoError === "monto" && error ? true : undefined}
              aria-describedby={campoError === "monto" && error ? `monto-error-${pickupId}` : undefined}
              name="monto" value={monto}
              onChange={(ev) => { setMonto(ev.target.value); if (campoError === "monto") setError(null); }}
              placeholder={aporteEstimado != null ? String(Math.round(total ?? aporteEstimado)) : "0"}
              style={{ maxWidth: 140 }}
            />
            {campoError === "monto" && error && <small role="alert" className="field-error" id={`monto-error-${pickupId}`}>{error}</small>}
          </label>
        ) : (
          <button type="button" className="cobro-copiar" style={{ alignSelf: "end" }} onClick={() => setOtroMonto(true)}>
            Transferí otro monto
          </button>
        )}
      </div>

      {error && !campoError ? <p className="form-error" style={{ margin: 0 }} role="alert">{error}</p> : null}

      <button type="submit" className="btn btn-lg btn-block" disabled={busy || !archivo}>
        {busy ? "Subiendo…" : vencido ? "Volver a pedir y enviar comprobante" : archivo ? "Subir comprobante" : "Primero subí el comprobante"}
      </button>

      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        {archivo
          ? vencido ? "El club revisará la transferencia." : "Si la reserva vence durante la carga, intentaremos repetir el pedido con este comprobante."
          : "Elegí una foto, captura o PDF de la transferencia."}
      </p>
    </ValidatedForm>
  );
}

export function AvisoSinReserva({ motivo, aprobado = false }: { motivo: string; aprobado?: boolean }) {
  return (
    <div className="note note-warn" role="status">
      <div>
        <b>{aprobado ? "Comprobante aprobado sin reserva." : "Recibimos tu comprobante sin reservar stock."}</b>{" "}
        {motivo} {aprobado ? "Coordiná con administración cómo seguir." : "Ya avisamos a administración para que revise tu caso."} No vuelvas a transferir.
      </div>
    </div>
  );
}
