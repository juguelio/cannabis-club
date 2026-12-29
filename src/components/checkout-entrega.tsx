"use client";

import { ValidatedForm, Input, Select } from "./validated-form";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarCheck2, MapPin, MapPinned, Pencil, Store, Truck } from "lucide-react";
import { esDespacho, esSucursal, type ModoEntrega } from "@/lib/entrega";
import { api, errMsg } from "@/lib/client";
import { aEnviar, totalCarrito, type ItemCarrito } from "@/lib/carrito";
import { useCarrito } from "@/lib/carrito-cliente";
import { componerDireccion } from "@/lib/direccion";
import { PasosPedido } from "@/components/checkout-pasos";
import { CocoMascot } from "@/components/coco/mascot";
import type { PickupPreference } from "@/lib/coco/portal";
import { pickupLabel, visitHour } from "@/lib/coco/visits";

const MONEY = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const g = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")} g`;

import { avisoDePaquetes, pesosDePaquetes } from "@/lib/paquetes";

export type ZonaEnvio = { zona: string; precioArs: number; demora: string; transportista?: string | null; aConfirmar?: boolean | null };
export type CheckoutData = {
  productos: { id: string; nombre: string; unidad: string; libre: number; precioArs: number }[];
  tope: number;
  aportePorGramo: number | null;
  minimoEnvioG: number;
  topeEnvioG: number;
  topeRetiro: number;
  envios: ZonaEnvio[];
  cobertura:
    | { estado: "CUBIERTA"; cp: string; zona: ZonaEnvio; aproximada: boolean; motivo: string }
    | { estado: "SIN_CP" }
    | { estado: "SIN_ZONAS" }
    | { estado: "SIN_COBERTURA"; cp: string; motivo: string };
  member: { address: string | null; locality: string | null; province: string | null; postalCode: string | null };
};

type Slot = { startMin: number; label: string; free: number; past: boolean; full: boolean };
type Day = { key: string; label?: string; estado?: string };

/** Cuántos horarios se muestran por franja antes del «+ N más». */
const POR_FRANJA = 6;
const MEDIODIA = 13 * 60;

/**
 * Paso 1: la entrega, y nada más.
 *
 * Un solo trabajo en esta pantalla. Si es retiro, día y horario —agrupados en mañana y tarde, porque
 * veintisiete botones seguidos no se leen— con el próximo turno libre a un toque. Si es envío, la
 * dirección que el club ya tiene como tarjeta (no cuatro campos vacíos) y lo que cuesta antes de ir a
 * pagar. Abajo, el total: el socio sabe desde acá cuánto va a transferir.
 */
export function CheckoutEntrega({
  data,
  nombreDe,
  pendiente,
  assisted,
}: {
  data: CheckoutData;
  nombreDe: Record<string, string>;
  /** Pedido anterior que quedó esperando el comprobante, si hay uno. */
  pendiente: { id: string; grams: number } | null;
  assisted?: { items:ItemCarrito[]; expectedAccount:string; attempt:string; pickup?:PickupPreference; back:()=>void };
}) {
  const router = useRouter();
  const basket = useCarrito(data.tope);
  const items=assisted?.items??basket.items;
  const total=assisted?totalCarrito(items):basket.total;
  const listo=!!assisted||basket.listo;
  const [reviewedSelection,setReviewedSelection]=useState("");

  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const seleccion = data.productos.flatMap(p => {
    const cantidad = Number(cantidades[p.id] ?? 0);
    return cantidad > 0 ? [{ productoId: p.id, cantidad, aporte: Math.round(p.precioArs * cantidad * 100) / 100 }] : [];
  });
  const conProductos = seleccion.length > 0;
  const soloProductos = conProductos && total === 0;
  const retiroExclusivo = data.productos.some(p => p.unidad !== "unidad" && Number(cantidades[p.id]) > 0);
  const [modo, setModo] = useState<ModoEntrega>("RETIRO");

  const [day, setDay] = useState<string>("");
  const [days, setDays] = useState<Day[]>([]);
  const [loadedDay, setLoadedDay] = useState("");
  const pickup = assisted?.pickup;
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slot, setSlot] = useState<number | null>(null);
  const [closedDay, setClosedDay] = useState(false);
  const [ownAppointment, setOwnAppointment] = useState(false);
  const [verTodos, setVerTodos] = useState({ manana: false, tarde: false });

  // Envío: la dirección guardada se muestra como tarjeta; el formulario aparece con «Cambiar».
  // El padrón trae socios con la localidad y la provincia ya dentro de `address`: se compone
  // sin repetir partes en vez de concatenar los cuatro campos tal cual.
  const guardada = componerDireccion(
    data.member.address,
    data.member.locality,
    data.member.province,
    data.member.postalCode,
  );
  const [editando, setEditando] = useState(!guardada);

  const sugerida = data.cobertura.estado === "CUBIERTA" ? data.cobertura.zona.zona : (data.envios[0]?.zona ?? "");
  const [zona, setZona] = useState<string>(sugerida);
  /**
   * La cobertura que se muestra arranca con la del padrón, pero el socio puede cambiar el CP acá mismo:
   * cuando lo hace, la pantalla tiene que hablar de **ese** código. El servidor la resuelve con la
   * config del club (`/api/portal/cp`), así que el nombre de la zona es el que el club escribió.
   */
  const [cobertura, setCobertura] = useState<CheckoutData["cobertura"]>(data.cobertura);
  /** Si el socio eligió la zona a mano, el CP no se la cambia por abajo. */
  const [zonaManual, setZonaManual] = useState(false);
  const [cp, setCp] = useState<string>(data.member.postalCode ?? "");
  const [localidad, setLocalidad] = useState<string>(data.member.locality ?? "");
  const [provincia, setProvincia] = useState<string>(data.member.province ?? "");
  const [localidades, setLocalidades] = useState<string[]>([]);
  const [calle, setCalle] = useState<string>(data.member.address ?? "");
  const [indicaciones, setIndicaciones] = useState("");
  const [cpEstado, setCpEstado] = useState<"idle" | "buscando" | "ok" | "no-resuelto">("idle");
  const ultimoCp = useRef("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    api<{ day:string; slots: Slot[]; days: Day[]; closed?: boolean; alreadyBookedToday:boolean; ownSlot?:number|null }>(
      `/api/portal/slots?date=${day || ""}${assisted ? "&coco=1" : ""}`)
      .then((d) => {
        if (!vivo) return;
        const own = !!assisted && d.alreadyBookedToday;
        const available = (d.days ?? []).filter((x) => (x.estado ?? "abierto") === "abierto");
        const preferred = available.find((x) => x.key === pickup?.fecha);
        const selectedDay = day || preferred?.key || available[0]?.key || d.days?.[0]?.key || "";
        setDays(d.days ?? []);
        if (!day) setDay(selectedDay);
        if (assisted && d.day !== selectedDay) return;
        setLoadedDay(selectedDay);
        setOwnAppointment(own);
        setSlots(own ? d.slots.filter(s=>s.startMin===d.ownSlot).map(s=>({...s,full:false})) : d.slots ?? []);
        setClosedDay(Boolean(d.closed));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [day,assisted,pickup]);

  const zonaElegida = data.envios.find((z) => z.zona === zona);
  const direccion = componerDireccion(calle, localidad, provincia, cp);
  const [revisados, setRevisados] = useState({ cp: false, calle: false });
  const errorCp = revisados.cp && cp.length !== 4;
  const errorCalle = revisados.calle && calle.trim().length < 4;
  const hayPedido = total > 0 || conProductos;
  const entregaLista = hayPedido && (modo === "RETIRO"
    ? slot != null && total <= data.topeRetiro
    : !retiroExclusivo && cobertura.estado !== "SIN_COBERTURA" && Boolean(zonaElegida) && calle.trim().length >= 4 && cp.trim().length === 4);

  const libre = slots.filter((s) => !s.past && !s.full);
  const sameDay = !pickup?.fecha || day === pickup.fecha;
  const suggested = sameDay && pickup?.hora ? libre.find((s) => visitHour(s.startMin) === pickup.hora) : undefined;
  const proximo = suggested ?? libre[0] ?? null;
  const manana = libre.filter((s) => s.startMin < MEDIODIA);
  const tarde = libre.filter((s) => s.startMin >= MEDIODIA);
  // Sucursal paga la misma zona que el domicilio: el paquete viaja igual, cambia dónde se retira.
  const paquetes = pesosDePaquetes(total, data.topeEnvioG);
  const aviso = esDespacho(modo) && avisoDePaquetes(total, data.topeEnvioG);
  const costoEnvio = esDespacho(modo) && !zonaElegida?.aConfirmar ? (zonaElegida?.precioArs ?? 0) * (soloProductos ? 1 : paquetes.length) : 0;
  const aporte = conProductos || data.aportePorGramo != null
    ? (data.aportePorGramo ?? 0) * total + seleccion.reduce((n, l) => n + l.aporte, 0) : null;
  const totalPagar = (aporte ?? 0) + costoEnvio;
  const shippingPending = esDespacho(modo) && !!zonaElegida?.aConfirmar;
  const selection=assisted ? JSON.stringify([items,seleccion,modo,day,slot,zona,direccion,cp,indicaciones,totalPagar,shippingPending]) : "";
  const reviewed=!!assisted && selection===reviewedSelection;
  const confirmation=assisted?{expectedAccount:assisted.expectedAccount,confirmed:reviewed,totalArs:totalPagar,shippingPending}:undefined;

  async function resolverCp(valor: string) {
    const limpio = valor.replace(/\D/g, "");
    if (limpio.length < 4) return;
    setCpEstado("buscando");
    try {
      const r = await api<{
        estado: string;
        localidades: string[];
        provincia: string | null;
        cobertura?: CheckoutData["cobertura"] | null;
      }>(`/api/portal/cp?cp=${limpio}`);
      setLocalidades(r.localidades ?? []);
      if (r.provincia) setProvincia(r.provincia);
      if (r.localidades?.length === 1) setLocalidad(r.localidades[0]);
      else if (r.localidades?.length > 1 && !r.localidades.includes(localidad)) setLocalidad("");
      // El bloque «Enviamos a…» y la zona siguen al CP que el socio acaba de escribir. La zona sólo se
      // re-sugiere si no la eligió a mano: cambiarle la elección sin avisar sería el mismo bug al revés.
      if (r.cobertura) {
        setCobertura(r.cobertura);
        if (!zonaManual) {
          const propuesta =
            r.cobertura.estado === "CUBIERTA" ? r.cobertura.zona.zona : (data.envios[0]?.zona ?? "");
          if (propuesta) {
            setZona((actual) => (actual === propuesta ? actual : propuesta));
          }
        }
      }
      setCpEstado(r.estado === "OK" ? "ok" : "no-resuelto");
    } catch {
      setCpEstado("no-resuelto");
    }
  }

  const [intento] = useState(() => assisted?.attempt??globalThis.crypto?.randomUUID?.());

  async function continuar() {
    if (busy || !entregaLista || (assisted && !reviewed)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ pickup: { id: string } }>("/api/portal/pickups", {
        body:
          esDespacho(modo)
            ? {
                mode: modo,
                coco:confirmation,
                intento,
                grams: total,
                items: aEnviar(items),
                postalCode: cp,
                productos: seleccion.map(({ productoId, cantidad }) => ({ productoId, cantidad })),
                zona,
                direccion,
                notes: indicaciones.trim() || undefined,
              }
            : { mode: "RETIRO", coco:confirmation, intento, grams: total, items: aEnviar(items), productos: seleccion.map(({ productoId, cantidad }) => ({ productoId, cantidad })), date: day, startMin: slot },
      });
      if (!assisted) basket.vaciar();
      router.push(`/portal/pedido/pago/${r.pickup.id}`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }

  if (!listo && !data.productos.length) return null;

  if (items.length === 0 && !data.productos.some(p => p.libre > 0)) {
    return (
      <div className="checkout-paso">
        <PasosPedido actual={1} />
        <div className="checkout-head">
          <h1 className="checkout-title">Tu pedido está vacío</h1>
          <p className="checkout-sub">Elegí variedades del catálogo y volvé para hacer el pedido.</p>
        </div>
        <div className="flex gap-2" style={{ flexWrap: "wrap", marginTop: 18 }}>
          <Link href="/portal" className="btn">Ver variedades</Link>
          {pendiente ? (
            <Link href={`/portal/pedido/pago/${pendiente.id}`} className="btn btn-quiet">
              Terminar el pedido de {g(pendiente.grams)}
            </Link>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <ValidatedForm onSubmit={continuar} className="checkout-paso">
      {assisted && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={assisted.back}>Volver al borrador de Coco</button>}
      <PasosPedido actual={1} />

      <div className={assisted ? "checkout-head co-delivery" : "checkout-head"}>
        {assisted && <CocoMascot action={busy ? "busca" : error ? "ayuda" : reviewed ? "listo" :
          entregaLista ? "revisar" : modo === "RETIRO" ? "turnos" : "envios"} />}
        <h1 className="checkout-title">¿Cómo lo recibís?</h1>
        <p className="checkout-sub">
          {items.map((i) => `${nombreDe[i.strainId] ?? "Variedad"} ${g(i.gramos)}`).join(" · ")}
        </p>
      </div>

      {data.productos.length > 0 && <section className="checkout-bloque" id="preparaciones">
        <h2 className="panel-title">Pens y extracciones</h2>
        <p className="panel-sub">Los pens se pueden enviar o retirar. Las extracciones por gramo se retiran en el club.</p>
        {data.productos.map(p => <label className="label" key={p.id}>
          {p.nombre} · {MONEY.format(p.precioArs)} por {p.unidad} · {p.libre} {p.unidad === "unidad" ? "un." : "g"} disponibles
          <Input className="input" name={`cantidad-${p.id}`} type="number" min="0" max={p.libre} disabled={p.libre <= 0 || (esDespacho(modo) && p.unidad !== "unidad")}
            step={p.unidad === "unidad" ? 1 : 0.01} placeholder="0" value={cantidades[p.id] ?? ""}
            onChange={e => setCantidades({ ...cantidades, [p.id]: e.target.value })} />
        </label>)}
      </section>}

      <div className="entrega-opciones" role="radiogroup" aria-label="Forma de entrega">
        {([
          { id: "RETIRO" as const, icono: <Store aria-hidden size={18} />, t: "Retiro en el club", d: "Sin costo, con turno" },
          { id: "ENVIO" as const, icono: <Truck aria-hidden size={18} />, t: "Envío a domicilio (delivery)", d: data.envios[0] ? (data.envios[0].aConfirmar ? "Costo a confirmar según distancia" : `Desde ${MONEY.format(data.envios[0].precioArs)}`) : "Consultar" },
          {
            id: "SUCURSAL" as const,
            icono: <MapPinned aria-hidden size={18} />,
            t: "Retiro en sucursal Andreani",
            d: "Lo llevamos a la más cercana",
          },
        ]).map((op) => (
          <button key={op.id} type="button" className="entrega-op" aria-pressed={modo === op.id} disabled={op.id !== "RETIRO" && (retiroExclusivo || (!total && !conProductos))} onClick={() => setModo(op.id)}>
            {op.icono}
            <b>{op.t}</b>
            <small>{op.d}</small>
          </button>
        ))}
      </div>

      {aviso && <p role="status" className="note">{aviso} Hacé una sola transferencia y subí un comprobante por el total.</p>}
      {modo === "RETIRO" && total > data.topeRetiro && <p className="note">El retiro admite hasta {g(data.topeRetiro)}. Elegí envío o reducí la cantidad en tu carrito.</p>}
      {modo === "RETIRO" ? (
        <div className="checkout-bloque">
          <div>
            <span className="label">¿Qué día?</span>
            <div className="days" role="radiogroup" aria-label="Día del retiro">
              {days.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  className="day"
                  aria-pressed={d.key === day}
                  aria-disabled={(d.estado ?? "abierto") !== "abierto"}
                  style={(d.estado ?? "abierto") !== "abierto" ? { opacity: 0.45 } : undefined}
                  onClick={() => {
                    if (assisted && d.key !== day) {
                      setLoadedDay("");
                      setSlots([]);
                      setOwnAppointment(false);
                      setError(null);
                    }
                    setDay(d.key);
                    setSlot(null);
                    setVerTodos({ manana: false, tarde: false });
                  }}
                >
                  <small>{(d.label ?? "").split(" ")[0]}</small>
                  <b className="tnum">{d.key.slice(-2)}</b>
                </button>
              ))}
            </div>
          </div>

          {pickup && days.length > 0 && slot == null && (
            <p role="status" className="hint">
              Preferís retirar {pickupLabel(pickup)}.{" "}
              {!sameDay ? "Estás viendo otra fecha. Revisala antes de elegir."
                : loadedDay !== day ? "Consultando horarios…"
                : pickup.hora && !suggested ? "Ese horario no está disponible. Elegí otra opción."
                : "Elegí un horario para continuar."}
            </p>
          )}
          {proximo && slot == null ? (
            <button type="button" className="atajo-turno" onClick={() => setSlot(proximo.startMin)}>
              <CalendarCheck2 aria-hidden size={16} />
              <span>
                {ownAppointment ? "Tu turno" : suggested ? "Horario que pediste" : "Próximo libre:"} <b>{proximo.label}</b>
              </span>
              <span className="atajo-turno-cta">Tomarlo</span>
            </button>
          ) : null}

          <div>
            <span className="label">¿A qué hora?</span>
            {slots.length === 0 ? (
              <p className="hint" style={{ margin: 0 }}>{closedDay ? "El club no atiende ese día." : ownAppointment ?
                "Ya tenés un turno ese día y no se le puede sumar este pedido. Elegí otra fecha." : "No hay horarios disponibles."}</p>
            ) : libre.length === 0 ? (
              <p className="hint" style={{ margin: 0 }}>Ese día ya está completo. Probá con otro.</p>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {([
                  ["Mañana", manana, "manana"],
                  ["Tarde", tarde, "tarde"],
                ] as const).map(([titulo, grupo, clave]) =>
                  grupo.length ? (
                    <div key={titulo}>
                      <span className="franja-horarios">{titulo}</span>
                      <div className="slot-grid" role="radiogroup" aria-label={`Horarios de la ${titulo.toLowerCase()}`}>
                        {(verTodos[clave] ? grupo : grupo.slice(0, POR_FRANJA)).map((s) => (
                          <button
                            key={s.startMin}
                            type="button"
                            className="slot"
                            aria-pressed={s.startMin === slot}
                            onClick={() => setSlot(s.startMin)}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                      {grupo.length > POR_FRANJA && !verTodos[clave] ? (
                        <button
                          type="button"
                          className="slot-mas"
                          onClick={() => setVerTodos((v) => ({ ...v, [clave]: true }))}
                        >
                          + {grupo.length - POR_FRANJA} más
                        </button>
                      ) : null}
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>

          <p className="hint" style={{ margin: 0 }}>
            Traé tu DNI: en el club se verifica tu identidad y tu REPROCANN antes de entregarte.
          </p>
        </div>
      ) : (
        <div className="checkout-bloque">
          {cobertura.estado === "CUBIERTA" ? (
            <p className="note note-ok" style={{ margin: 0 }}>
              <MapPin aria-hidden />
              <span>
                Enviamos a <b>{cobertura.zona.zona}</b>: {cobertura.zona.aConfirmar ? "costo a confirmar según la distancia" : MONEY.format(cobertura.zona.precioArs)} · {cobertura.zona.demora}
                {cobertura.aproximada ? ` (${cobertura.motivo})` : ""}.{!soloProductos && ` Mínimo de flores: ${g(data.minimoEnvioG)}.`}
              </span>
            </p>
          ) : cobertura.estado === "SIN_COBERTURA" ? (
            <p className="note note-warn" style={{ margin: 0 }}>
              <span>
                No llegamos a {cobertura.cp}: {cobertura.motivo}. Podés retirar en el club sin costo.
              </span>
            </p>
          ) : null}

          {esSucursal(modo) ? (
            <p className="note" style={{ margin: 0 }}>
              <MapPinned aria-hidden />
              <span>
                Dejamos el pedido en la sucursal de Andreani más cercana a esta dirección y lo retirás ahí con tu DNI.
                Necesitamos tu domicilio para buscarla.
              </span>
            </p>
          ) : null}

          {/* La dirección que el club ya tiene, no cuatro campos vacíos. */}
          {guardada && !editando ? (
            <div className="dir-tarjeta">
              <div>
                <small>{esSucursal(modo) ? "Sucursal Andreani más cercana a" : "Entregamos en"}</small>
                <b>{guardada}</b>
              </div>
              <button type="button" className="btn btn-sm btn-quiet" onClick={() => setEditando(true)}>
                <Pencil aria-hidden size={14} /> Cambiar
              </button>
            </div>
          ) : (
            <>
              <div className="dir-grid">
                <div>
                  <label className="label" htmlFor="c-cp">Código postal</label>
                  <Input
                    id="c-cp"
                    onBlur={() => setRevisados(r => ({ ...r, cp: true }))}
                    aria-invalid={errorCp || undefined} aria-describedby={errorCp ? "error-cp" : undefined}
                    className="input tnum"
                    inputMode="numeric"
                    maxLength={4}
                    value={cp}
                    placeholder="8370"
                    onChange={(e) => {
                      const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                      setCp(v);
                      if (v.length === 4 && v !== ultimoCp.current) {
                        ultimoCp.current = v;
                        void resolverCp(v);
                      }
                    }}
                  />
                  {errorCp && <small className="field-error" id="error-cp">Ingresá los cuatro números del código postal.</small>}
                </div>
                <div>
                  <label className="label" htmlFor="c-loc">Localidad</label>
                  {localidades.length > 1 ? (
                    <Select id="c-loc" className="input" value={localidad} onChange={(e) => setLocalidad(e.target.value)}>
                      <option value="">Elegí tu localidad</option>
                      {localidades.map((l) => <option key={l} value={l}>{l}</option>)}
                    </Select>
                  ) : (
                    <Input id="c-loc" className="input" value={localidad} onChange={(e) => setLocalidad(e.target.value)} placeholder="Sale del código" />
                  )}
                </div>
                <div>
                  <label className="label" htmlFor="c-prov">Provincia</label>
                  <Input id="c-prov" className="input" value={provincia} onChange={(e) => setProvincia(e.target.value)} placeholder="Sale del código" />
                </div>
              </div>
              {cpEstado === "buscando" ? <span className="cell-meta">Buscando la localidad…</span> : null}
              {cpEstado === "no-resuelto" ? <span className="cell-meta">No pudimos resolver ese código: escribí la localidad y la provincia.</span> : null}

              <div>
                <label className="label" htmlFor="c-dir">Calle y número</label>
                <Input id="c-dir" onBlur={() => setRevisados(r => ({ ...r, calle: true }))} aria-invalid={errorCalle || undefined} aria-describedby={errorCalle ? "error-calle" : undefined} className="input" value={calle} onChange={(e) => setCalle(e.target.value)} placeholder="Los Notros 195, piso 2 depto B" />
                {errorCalle && <small className="field-error" id="error-calle">Ingresá calle y número, con al menos cuatro caracteres.</small>}
              </div>
            </>
          )}

          {data.envios.length > 1 ? (
            <div>
              <span className="label">Zona</span>
              <div className="zona-grid" role="radiogroup" aria-label="Zona de envío">
                {data.envios.map((z) => (
                  <button key={z.zona} type="button" className="zona-op" aria-pressed={zona === z.zona} onClick={() => { setZona(z.zona); setZonaManual(true); }}>
                    <b>{z.zona}</b>
                    <small className="tnum">{z.aConfirmar ? "Costo a confirmar" : MONEY.format(z.precioArs)} · {z.demora}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div>
            <label className="label" htmlFor="c-ind">Indicaciones para quien entrega (opcional)</label>
            <Input
              id="c-ind"
              className="input"
              value={indicaciones}
              onChange={(e) => setIndicaciones(e.target.value)}
              placeholder="Timbre 2B, dejar en portería, llamar al llegar…"
              maxLength={300}
            />
          </div>

          {/* La cuenta antes de ir a pagar: acá se decide si el envío conviene. */}
          <ul className="cuenta" style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <li><span>Aporte de cultivo</span><span className="tnum">{aporte != null ? MONEY.format(aporte) : "—"}</span></li>
            <li>
              <span>{esSucursal(modo) ? "Envío a sucursal" : "Envío"} a {zonaElegida?.zona ?? "—"}</span><span className="tnum">{zonaElegida ? (zonaElegida.aConfirmar ? "A confirmar" : MONEY.format(costoEnvio)) : "—"}</span></li>
            <li className="cuenta-total"><span>Total</span><span className="tnum">{zonaElegida ? MONEY.format(totalPagar) : "—"}</span></li>
          </ul>
        </div>
      )}

      {error ? <div className="note note-danger" role="alert">{error}</div> : null}

      {assisted && <label className="check" style={{display:"flex",gap:10,alignItems:"center",marginBlock:16}}>
        <input name="coco-confirm" type="checkbox" checked={reviewed} disabled={!entregaLista || busy}
          onChange={e=>setReviewedSelection(e.target.checked?selection:"")} />
        Revisé el pedido y la entrega. Al confirmar se reserva el stock y paso al pago.
      </label>}
      <div className="checkout-cta">
        <button type="submit" className="btn btn-lg btn-block" disabled={!entregaLista || busy || (!!assisted && !reviewed)}>
          {busy
            ? "Reservando…"
            : assisted ? "Confirmar pedido"+(aporte!=null?" · "+MONEY.format(totalPagar):"")
            : aporte != null
              ? `Continuar al pago · ${MONEY.format(totalPagar)}`
              : "Continuar al pago"}
        </button>
        <span className="cell-meta">
          {entregaLista
            ? `El comprobante se sube en el paso siguiente.`
            : modo === "RETIRO"
              ? "Elegí un horario para continuar."
              : !zonaElegida ? "Elegí una zona de envío para continuar." : "Completá el código postal y la calle."}
        </span>
      </div>
    </ValidatedForm>
  );
}
