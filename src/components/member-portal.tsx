"use client";


import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bot, CalendarCheck2, CircleAlert, Leaf, MapPinned, PackageCheck, Truck } from "lucide-react";
import { api, errMsg } from "@/lib/client";
import { memberDocumentStatus } from "@/lib/member-document-status";
import { Chip } from "./ui";
import { resumenDisponibilidad, type Variedad } from "@/lib/variedad-rules";
import { disponibleCarrito, fijarItem, gramosDe, moverItem, PASO_G, quitarItem, totalCarrito } from "@/lib/carrito";
import { faltaParaMinimo, type Cobertura } from "@/lib/envios";
import { explicarTope } from "@/lib/tope-rules";
import { esActivo, esperaComprobante, estadoPedido } from "@/lib/pedidos-estado";
import { VariedadCard } from "@/components/variedad-card";
import { FranjaSituacion } from "@/components/franja-situacion";
import { BasketPanel } from "@/components/basket-panel";
import { CarritoDrawer } from "@/components/carrito-drawer";
import { useCarrito } from "@/lib/carrito-cliente";
import { AvisoSinReserva, ComprobantePago } from "@/components/comprobante-pago";
import { CuentaRegresiva, useActualizarAlVencer } from "@/components/cuenta-regresiva";
import { ReasonDialog } from "./dialog";
import { useToast } from "./toast";
import { esDespacho, esSucursal, tituloEntrega, type ModoEntrega } from "@/lib/entrega";

type Overview = {
  ahoraServidor: number;
  cuenta?: { saldo: number; periodo: string; aportesDelMes: number };
  member: {
    legajo: number;
    status: string;
    firstName: string;
    lastName: string;
    reprocannStatus: string;
    reprocannNumber: string | null;
    reprocannExpiresAt: string | null;
    reprocannOk: boolean;
    reprocannDays: number | null;
    address: string | null;
    locality: string | null;
    province: string | null;
    postalCode: string | null;
  };
  club: {
    nombre: string;
    aportePorGramo: number | null;
    /** Zonas de envío con costo y demora; vacío = el club sólo entrega en sede. */
    envios: { zona: string; precioArs: number; demora: string; transportista?: string | null }[];
    cobro?: { alias: string | null; cbu: string | null; titular: string | null; banco: string | null; nota: string | null };
    /** Cuántos gramos entran en un envío (membresías por caja × gramos de la membresía). */
    topeEnvioG: number;
    /** Piso del envío: por debajo no se despacha. Lo decide el club. */
    minimoEnvioG: number;
    /** Qué zona le toca según su código postal (o por qué no le toca ninguna). */
    cobertura?: Cobertura;
  };
  limits: { monthLimitG: number; perOrderLimitG: number; isMinor: boolean; thcMaxPct: number | null };
  usage: { dayGrams: number; monthGrams: number };
  pendingGrams: number;
  disponibleMes: number;
  topePorPedido: number;
  stock: number;
  tope: number;
  topeMotivo: "mes" | "dia" | "stock";
  aporteEstimadoTope: number | null;
  pickups: {
    id: string;
    grams: number;
    preparaciones?: string;
    status: string;
    createdAt: string;
    pickupLabel: string | null;
    pagoComunId: string | null;
    numeroPaquete: number | null;
    aporteEstimado: number | null;
    cancelReason: string | null;
    deliveryMode?: ModoEntrega;
    deliveryZona?: string | null;
    deliveryCostoArs?: number | null;
    pago: "PENDIENTE" | "EN_REVISION" | "APROBADO" | "RECHAZADO";
    pagoMotivo: string | null;
    vence: number | null;
    puedeRepetir: boolean;
    reemplazado: boolean;
    motivoSinReserva: string | null;
  }[];
  /** Totales reales de la base, no de la lista recortada. */
  pickupTotals?: { todos: number; activos: number; cerrados: number };
  /** Cuántos pedidos entran en `pickups`: si el total es mayor, la lista es un recorte. */
  pickupsLimit?: number;
};

const MONEY = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const g = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1).replace(".", ",")} g`;
export type MemberHistory = { id: string; at: string; grams: number; strain: string; batch: string; voided: boolean }[];
const fmtDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso)) : "—";
const fmtDay = (iso: string) =>
  new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(iso));

export function MemberPortal({
  initial: data,
  recalled = [],
  qr,
  history,
  variedades = [],
  productos = [],
}: {
  initial: Overview;
  recalled?: { code: string; strain: string; grams: number; occurredAt: string; reason: string | null; recalledAt: string | null }[];
  qr: string;
  history: MemberHistory;
  variedades?: Variedad[];
  productos?: { id: string; nombre: string; unidad: string; libre: number }[];
}) {
  const toast = useToast();
  // El combo se arma en el catálogo de variedades, no en un campo de gramos suelto: el socio elige
  // de qué cepas quiere y el total sale de ahí.
  const { items: carrito, setItems: setCarrito } = useCarrito(data.tope);
  const router = useRouter();
  const [refrescando, actualizarCatalogo] = useTransition();
  const [filtroPedidos, setFiltroPedidos] = useState<"TODOS" | "ACTIVOS" | "CERRADOS">("TODOS");
  const [filtroCatalogo, setFiltroCatalogo] = useState<"TODAS" | "INDICA" | "SATIVA" | "CBD">("TODAS");
  const [drawerAbierto, setDrawerAbierto] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [showCard, setShowCard] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("all");
  // Próximo horario con lugar: lo que el socio necesita para decidir retiro sin abrir el checkout.
  const [proximoTurno, setProximoTurno] = useState<string | null>(null);
  const documentStatus = memberDocumentStatus(data.member);
  const visibleHistory = history.filter((item) => historyFilter === "all" || (historyFilter === "voided" ? item.voided : !item.voided));

  const open = data.member.reprocannOk && data.member.status === "ACTIVO" && data.tope > 0;
  const gramsNum = totalCarrito(carrito);
  const validGrams = gramsNum > 0 && gramsNum <= data.tope + 1e-9;
  const puedeSubir = (id: string) => gramosDe(carrito, id) > 0 || disponibleCarrito(carrito, data.tope) >= PASO_G;
  const estimated = data.club.aportePorGramo != null && validGrams ? data.club.aportePorGramo * gramsNum : null;
  const cepaNombre = (id: string) => variedades.find((v) => v.id === id)?.nombre ?? "Variedad";
  const nombreDe = Object.fromEntries(variedades.map((v) => [v.id, v.nombre]));
  const activos = data.pickups.filter((p) => esActivo(p.status));
  const proximoVencimiento = Math.min(...activos.map((p) => p.vence ?? Infinity));
  const mostrarVencidos = useCallback(() => {
    setFiltroPedidos((filtro) => filtro === "ACTIVOS" ? "TODOS" : filtro);
  }, []);
  const reloj = useActualizarAlVencer(Number.isFinite(proximoVencimiento) ? proximoVencimiento : null, data.ahoraServidor, mostrarVencidos);
  const totales = data.pickupTotals ?? {
    todos: data.pickups.length,
    activos: activos.length,
    cerrados: data.pickups.length - activos.length,
  };
  const pickupsVisibles = data.pickups.filter((p) =>
    filtroPedidos === "TODOS" ? true : filtroPedidos === "ACTIVOS" ? esActivo(p.status) : !esActivo(p.status),
  );
  // Lo que se puede pedir hoy va en la grilla; lo agotado, atenuado al final y sin botones.
  const conFiltro = variedades.filter((v) => {
    const gen = (v.genetica ?? "").toLowerCase();
    if (filtroCatalogo === "INDICA") return gen.includes("indic");
    if (filtroCatalogo === "SATIVA") return gen.includes("sativ");
    if (filtroCatalogo === "CBD") return (v.cbd ?? 0) >= 5;
    return true;
  });
  const catalogoVisible = conFiltro.filter((v) => v.disponible);
  const sinStockVisible = conFiltro.filter((v) => !v.disponible);
  const faltanParaEnvio = faltaParaMinimo(gramsNum, data.club.minimoEnvioG ?? 0);
  const gramosFaltanEnvio = faltanParaEnvio;
  // De dónde sale el tope que muestra el basket: cupo del mes, tope por pedido o stock del club.
  const topeTexto = explicarTope({
    tope: data.tope,
    motivo: data.topeMotivo,
    disponibleMes: data.disponibleMes,
    perOrderLimitG: data.limits.perOrderLimitG,
    stock: data.stock,
  });

  useEffect(() => {
    let vivo = true;
    api<{ slots: { label: string; free: number; past: boolean; full: boolean }[]; days: { key: string; label?: string; estado?: string }[] }>(
      "/api/portal/slots",
    )
      .then((d) => {
        if (!vivo) return;
        const dia = (d.days ?? []).find((x) => (x.estado ?? "abierto") === "abierto");
        const slot = (d.slots ?? []).find((s) => !s.past && !s.full && s.free > 0);
        setProximoTurno(dia && slot ? `${dia.label ?? dia.key} · ${slot.label}` : null);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  return (
    <>
      <FranjaSituacion
        datos={{
          firstName: data.member.firstName,
          disponibleMes: data.disponibleMes,
          limit: data.limits.monthLimitG,
          retiradoMes: data.usage.monthGrams,
          enBasket: gramsNum,
          tope: data.tope,
          topeMotivo: data.topeMotivo,
          stock: data.stock,
          reprocannLabel: documentStatus.label,
          reprocannOk: data.member.reprocannOk,
          reprocannDays: data.member.reprocannDays,
          cobertura: data.club.cobertura ?? { estado: "SIN_ZONAS" },
          localidad: data.member.locality,
          minimoEnvioG: data.club.minimoEnvioG ?? 0,
          proximoTurno,
        }}
        showCard={showCard}
        onToggleCard={() => setShowCard((v) => !v)}
        qr={qr}
      />

      {data.member.status==="ACTIVO" && <section className="note note-mute" style={{alignItems:"center",flexWrap:"wrap",gap:12}}>
        <Bot aria-hidden/>
        <div style={{flex:"1 1 215px"}}><b>Coco · Asistente del socio</b>
          <p>Consultá tu cuenta o prepará un pedido privado.</p></div>
        <Link className="btn btn-sm" href="/portal/coco">Abrir Coco</Link>
      </section>}

      {recalled.length ? (
        <section className="note note-bad" role="alert" style={{ marginBottom: 4 }}>
          <CircleAlert aria-hidden />
          <div>
            <b>Un lote que retiraste fue retirado del mercado.</b>
            <div style={{ marginTop: 4 }}>
              {recalled.map((r) => (
                <div key={`${r.code}-${r.occurredAt}`}>
                  {r.strain} · lote {r.code} · {g(r.grams)} el {fmtDate(r.occurredAt)}
                  {r.reason ? ` · motivo: ${r.reason}` : ""}
                </div>
              ))}
            </div>
            <div style={{ marginTop: 6 }}>No lo consumas y escribí a la secretaría del club.</div>
          </div>
        </section>
      ) : null}

      {data.member.reprocannDays != null && data.member.reprocannDays <= 30 ? (
        <section className="note note-warn" role="status" style={{ marginBottom: 4 }}>
          <CircleAlert aria-hidden />
          <div>
            <b>
              {data.member.reprocannDays < 0
                ? "Tu REPROCANN está vencido."
                : data.member.reprocannDays === 0
                  ? "Tu REPROCANN vence hoy."
                  : `Tu REPROCANN vence en ${data.member.reprocannDays} días.`}
            </b>{" "}
            {data.member.reprocannDays < 0
              ? "No vas a poder retirar hasta renovarlo. Cuando lo tengas, avisanos y lo cargamos."
              : "Iniciá la renovación ahora para no quedarte sin poder retirar."}
          </div>
        </section>
      ) : null}

      {data.cuenta && (data.cuenta.saldo > 0.009 || data.cuenta.saldo < -0.009 || data.cuenta.aportesDelMes > 0) ? (
        <p className="franja-cuenta">
          Aporte de cultivo de {data.cuenta.periodo}: <b>{MONEY.format(data.cuenta.aportesDelMes)}</b>
          {" · "}
          {data.cuenta.saldo > 0.009
            ? `adeudás ${MONEY.format(data.cuenta.saldo)}`
            : data.cuenta.saldo < -0.009
              ? `a favor ${MONEY.format(Math.abs(data.cuenta.saldo))}`
              : "al día"}
        </p>
      ) : null}

      {activos.length === 1 ? (
        <div className="note note-ok">
          {esSucursal(activos[0].deliveryMode) ? <MapPinned aria-hidden /> : activos[0].deliveryMode === "ENVIO" ? <Truck aria-hidden /> : <CalendarCheck2 aria-hidden />}
          <div>
            <b>
              {esDespacho(activos[0].deliveryMode)
                ? `Tenés ${esSucursal(activos[0].deliveryMode) ? "un envío a sucursal" : "un envío"} de ${[activos[0].grams ? g(activos[0].grams) : "", activos[0].preparaciones].filter(Boolean).join(" · ")}.`
                : `Tenés un retiro de ${[activos[0].grams ? g(activos[0].grams) : "", activos[0].preparaciones].filter(Boolean).join(" · ")}${activos[0].pickupLabel ? ` el ${activos[0].pickupLabel.replace(" · ", " a las ")}` : ""}.`}
            </b>{" "}
            {activos[0].status === "CONFIRMADA" ? "El club ya lo confirmó." : "El club lo va a confirmar."}{" "}
            {esSucursal(activos[0].deliveryMode)
              ? "Lo despacha el club a la sucursal de Andreani más cercana a tu domicilio y te avisamos cuando sale."
              : activos[0].deliveryMode === "ENVIO"
              ? "Lo despacha el club y te avisamos cuando sale."
              : "Traé tu DNI para retirarlo."}
          </div>
        </div>
      ) : activos.length > 1 ? (
        <div className="note note-ok">
          <PackageCheck aria-hidden />
          <div>
            <b>Tenés {activos.length} pedidos activos.</b>{" "}
            {(() => {
              const envios = activos.filter((p) => esDespacho(p.deliveryMode)).length;
              const retiros = activos.length - envios;
              return [
                retiros ? `${retiros} para retirar en el club` : null,
                envios ? `${envios} para despachar` : null,
              ]
                .filter(Boolean)
                .join(" y ")
                .concat(". Si vas a retirar, traé tu DNI.");
            })()}{" "}
            <button
              type="button"
              className="btn btn-sm btn-quiet"
              style={{ marginLeft: 4 }}
              onClick={() => {
                setFiltroPedidos("ACTIVOS");
                document.getElementById("mis-pedidos")?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
            >
              Ver mis pedidos
            </button>
          </div>
        </div>
      ) : null}

      <div className="catalogo-grid">
        <div className="catalogo-principal">
          {productos.length > 0 && (
            <section className="panel catalogo-preparaciones" aria-labelledby="preparaciones-title">
              <div className="panel-head">
                <h2 className="panel-title" id="preparaciones-title">Pens y extracciones</h2>
                {productos.some(p => p.libre > 0) && (
                  <Link className="btn btn-sm btn-quiet" href="/portal/pedido#preparaciones">Elegir preparaciones</Link>
                )}
              </div>
              <ul className="catalogo-productos">
                {productos.map(p => (
                  <li key={p.id}>
                    <strong>{p.nombre}</strong>
                    <span>{p.libre > 0 ? `${p.libre.toLocaleString("es-AR")} ${p.unidad === "unidad" ? "un." : "g"} disponibles` : "Sin stock"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="panel" id="variedades" aria-labelledby="variedades-title">
            <div className="panel-head"><div>
              <h2 className="panel-title" style={{ fontSize: 20 }} id="variedades-title">Variedades disponibles</h2>
              <p className="panel-sub">
                {data.club.aportePorGramo != null
                  ? `Aporte de cultivo por gramo: ${MONEY.format(data.club.aportePorGramo)}.`
                  : "El club todavía no fijó el aporte de cultivo por gramo."}
              </p>
            </div></div>
            <div className="panel-body" style={{ display: "grid", gap: 14 }}>
              {data.member.status === "ACTIVO" && data.member.reprocannOk && (
                <aside className="note note-mute" aria-label="Resumen de Coco">
                  <Leaf aria-hidden />
                  <div>
                    <b>Coco · Disponibilidad del Club</b>
                    <p aria-live="polite">{resumenDisponibilidad(variedades)}</p>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={refrescando}
                      onClick={() => actualizarCatalogo(() => router.refresh())}>
                      {refrescando ? "Actualizando…" : "Actualizar disponibilidad"}
                    </button>
                  </div>
                </aside>
              )}
              {/* El stock por variedad es real, pero si todo está reservado el socio no puede sumar nada:
                  se explica arriba de la grilla para que las tarjetas no se lean como «podés pedir». */}
              {topeTexto.porStock && topeTexto.bloqueado ? (
                <div className="note note-warn">
                  <CircleAlert aria-hidden />
                  <div>
                    <b>El club no tiene stock libre para reservar ahora.</b>{" "}
                    Lo disponible ya está reservado en otros pedidos. Tu cupo del mes sigue en {g(data.disponibleMes)}.
                  </div>
                </div>
              ) : null}
              {variedades.length === 0 ? (
                <div className="note note-mute">
                  <Leaf aria-hidden />
                  <div>Todavía no hay variedades publicadas. Cuando el club cierre una cosecha, aparecen acá.</div>
                </div>
              ) : (
                <>
                  <div className="filtros" role="group" aria-label="Filtrar variedades">
                    {(
                      [
                        ["TODAS", "Todas"],
                        ["INDICA", "Índica"],
                        ["SATIVA", "Sativa"],
                        ["CBD", "Alto CBD"],
                      ] as const
                    ).map(([valor, etiqueta]) => (
                      <button
                        key={valor}
                        type="button"
                        className="filtro-btn"
                        aria-pressed={filtroCatalogo === valor}
                        onClick={() => setFiltroCatalogo(valor)}
                      >
                        {etiqueta}
                      </button>
                    ))}
                  </div>

                  {!conFiltro.length && <p className="cell-meta">No hay variedades con este filtro.</p>}
                  <div className="vcard-grid">
                    {catalogoVisible.map((v) => (
                      <VariedadCard
                        key={v.id}
                        v={v}
                        carrito={
                          open
                            ? {
                                gramos: gramosDe(carrito, v.id),
                                puedeSubir: puedeSubir(v.id),
                                restante: disponibleCarrito(carrito, data.tope),
                                aportePorGramo: data.club.aportePorGramo,
                                onDelta: (paso) => setCarrito(moverItem(carrito, v.id, paso, data.tope)),
                                onSet: (gramos) => setCarrito(fijarItem(carrito, v.id, gramos, data.tope)),
                                onQuitar: () => setCarrito(quitarItem(carrito, v.id)),
                              }
                            : undefined
                        }
                      />
                    ))}
                  </div>

                  {sinStockVisible.length ? (
                    <div className="agotadas">
                      <b>Sin gramos disponibles para reservar</b>
                      <ul>
                        {sinStockVisible.map((v) => (
                          <li key={v.id}>
                            <span>{v.nombre} · 0 g disponibles para reservar</span>
                            <small>
                              {[v.genetica, v.thc != null ? `THC ${v.thc} %` : null, v.cbd != null ? `CBD ${v.cbd} %` : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </section>

        </div>

      <BasketPanel
        items={carrito}
        total={gramsNum}
        tope={data.tope}
        topeTexto={topeTexto}
        aportePorGramo={data.club.aportePorGramo}
        minimoEnvioG={data.club.minimoEnvioG ?? 0}
        topeEnvioG={data.club.topeEnvioG}
        nombreDe={nombreDe}
        onDelta={(id, paso) => setCarrito(moverItem(carrito, id, paso, data.tope))}
        onQuitar={(id) => setCarrito(quitarItem(carrito, id))}
        onVaciar={() => setCarrito([])}
        envioZona={
          data.club.cobertura?.estado === "CUBIERTA"
            ? { zona: data.club.cobertura.zona.zona, precioArs: data.club.cobertura.zona.precioArs }
            : null
        }
      />
      </div>

      <section className="panel" id="mis-pedidos" aria-labelledby="mis-pedidos-title">
        <div className="panel-head"><div>
          <h2 className="panel-title" id="mis-pedidos-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            Mis pedidos
            {totales.activos > 0 ? (
              <Chip tone="brand">
                {totales.activos} activo{totales.activos === 1 ? "" : "s"}
              </Chip>
            ) : null}
          </h2>
          <p className="panel-sub">
            Retiros y envíos, cada uno con lo que el club sabe: fecha, modalidad y estado. Al entregar —en el club o por
            envío— vuelve a verificar tu REPROCANN y tus topes.
          </p>
        </div></div>
        {totales.todos === 0 ? (
          <div className="empty">Todavía no hiciste ningún pedido. Elegí tus variedades arriba y armá el primero.</div>
        ) : (
          <>
            <div className="filtros" role="group" aria-label="Filtrar pedidos">
              {(
                [
                  ["TODOS", `Todos (${totales.todos})`],
                  ["ACTIVOS", `Activos (${totales.activos})`],
                  ["CERRADOS", `Cerrados (${totales.cerrados})`],
                ] as const
              ).map(([valor, etiqueta]) => (
                <button
                  key={valor}
                  type="button"
                  className="filtro-btn"
                  aria-pressed={filtroPedidos === valor}
                  onClick={() => setFiltroPedidos(valor)}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
            {data.pickups.length < totales.todos ? (
              <p className="cell-meta" style={{ margin: "0 0 8px" }}>
                Mostrando los últimos {data.pickups.length} de {totales.todos}. Los contadores son del total real.
              </p>
            ) : null}
            {pickupsVisibles.length === 0 ? (
              <div className="empty">
                {filtroPedidos === "ACTIVOS"
                  ? "No tenés pedidos activos ahora."
                  : filtroPedidos === "CERRADOS"
                    ? "Todavía no tenés pedidos cerrados."
                    : "No hay pedidos para mostrar."}
              </div>
            ) : (
          <ul className="rows">
            {pickupsVisibles.map((p) => {
              const st = estadoPedido(p.status, p.deliveryMode, p.pago, !!p.motivoSinReserva);
              const isOpen = esActivo(p.status);
              return (
                <li key={p.id}>
                  <div className="grow">
                    <div className="flex items-center gap-2 flex-wrap">
                      <b className="tnum">{[p.grams ? g(p.grams) : "", p.preparaciones].filter(Boolean).join(" · ")}</b>
                      <span className={st.tone === "mute" ? "chip" : `chip chip-${st.tone}`}>{st.label}</span>
                      {esperaComprobante(p.status, p.pago) ? (
                        <span className="chip chip-warn">Comprobante por enviar</span>
                      ) : null}
                      <span className="chip">
                        {tituloEntrega(p.deliveryMode)}
                      </span>
                    </div>
                    <div className="pedido-datos">
                      <span>Pedido el {fmtDay(p.createdAt)}</span>
                      {esDespacho(p.deliveryMode) ? (
                        <span>
                          {esSucursal(p.deliveryMode) ? "Sucursal Andreani · " : ""}
                          {p.deliveryZona ?? "zona a confirmar"}
                          {p.deliveryCostoArs != null ? ` · envío ${MONEY.format(p.deliveryCostoArs)}` : ""}
                        </span>
                      ) : (
                        <span>{p.pickupLabel ? `Turno: ${p.pickupLabel.replace(" · ", " a las ")}` : "Sin turno asignado"}</span>
                      )}
                      {p.numeroPaquete && <span>Paquete {p.numeroPaquete} · pago compartido</span>}
                      {p.aporteEstimado != null ? (
                        <span>
                          {p.status === "RETIRADA" && !esDespacho(p.deliveryMode) ? "Aporte" : "Aporte estimado"}{" "}
                          {MONEY.format(p.aporteEstimado)}
                        </span>
                      ) : null}
                      {st.nota && p.vence == null ? <span className="pedido-nota">{st.nota}</span> : null}
                    </div>
                    {p.vence != null && <CuentaRegresiva vence={p.vence} reloj={reloj} />}
                    {p.cancelReason && p.status !== "VENCIDA" ? (
                      <div className="pedido-motivo">
                        <b>Motivo de la cancelación</b>
                        <span>{p.cancelReason}</span>
                      </div>
                    ) : null}
                    {/* El aporte se transfiere y el comprobante cierra el pedido: sin eso el club no lo confirma. */}
                    {p.reemplazado ? (
                      <p className="cell-meta">Ya volviste a pedir con tu comprobante. Consultá el nuevo pedido.</p>
                    ) : p.motivoSinReserva && p.pago !== "RECHAZADO" ? (
                      <AvisoSinReserva motivo={p.motivoSinReserva} aprobado={p.pago === "APROBADO"} />
                    ) : p.pagoComunId && (isOpen || p.puedeRepetir) ? (
                      p.puedeRepetir ? (
                        <div className="pago-vencido">
                          <span>No vuelvas a transferir. Un solo comprobante cubre todos los paquetes.</span>
                          <Link className="btn" href={`/portal/pedido/pago/${p.pagoComunId}`}>Ya transferí por los paquetes</Link>
                        </div>
                      ) :
                      <Link className="enlace-chico" href={`/portal/pedido/pago/${p.pagoComunId}`}>Ver pago de todos los paquetes</Link>
                    ) : p.puedeRepetir || (isOpen && p.aporteEstimado != null) ? (
                      <ComprobantePago
                        key={p.pago}
                        pickupId={p.id}
                        vencido={p.puedeRepetir}
                        aporteEstimado={p.aporteEstimado}
                        envioArs={p.deliveryCostoArs ?? null}
                        modo={p.deliveryMode ?? (p.deliveryCostoArs ? "ENVIO" : "RETIRO")}
                        pago={p.pago ?? "PENDIENTE"}
                        pagoMotivo={p.pagoMotivo ?? null}
                        cobro={data.club.cobro ?? { alias: null, cbu: null, titular: null, banco: null, nota: null }}
                        onSubido={(id) => {
                          if (id !== p.id) router.push(`/portal/pedido/listo/${id}`);
                          else router.refresh();
                        }}
                      />
                    ) : null}
                  </div>
                  {isOpen ? <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => setCancelId(p.id)}>Cancelar</button> : null}
                </li>
              );
            })}
          </ul>
            )}
          </>
        )}
      </section>


      <details className="panel plegable">
        <summary>Lo que retiraste</summary>
        <div className="panel-head"><div>
          <h2 className="panel-title" id="history-title">Lo que retiraste</h2>
          <p className="panel-sub">Tus últimas entregas en el club. Si una figura anulada, el club la corrigió y no cuenta para tu tope.</p>
        </div></div>
        {history.length > 0 ? (
          <div className="panel-body member-history-filter">
            <label className="label" htmlFor="history-filter">Mostrar registros</label>
            <select id="history-filter" className="input" value={historyFilter} onChange={(event) => setHistoryFilter(event.target.value)}>
              <option value="all">Todos</option><option value="valid">Sin anular</option><option value="voided">Anulados</option>
            </select>
            <span className="hint" role="status">{visibleHistory.length} de {history.length} registros recientes</span>
          </div>
        ) : null}
        {history.length === 0 ? (
          <div className="empty">Todavía no retiraste nada.</div>
        ) : visibleHistory.length === 0 ? (
          <div className="empty">No hay registros con este filtro.</div>
        ) : (
          <ul className="rows">
            {visibleHistory.map((h) => (
              <li key={h.id} className={h.voided ? "voided" : undefined}>
                <div className="grow">
                  <div className="cell-main" style={h.voided ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{h.strain}</div>
                  <div className="cell-meta">{fmtDay(h.at)} · lote {h.batch}{h.voided ? " · anulada" : ""}</div>
                </div>
                <b className="tnum">{g(h.grams)}</b>
              </li>
            ))}
          </ul>
        )}
      </details>

            <details className="panel plegable">
        <summary>Privacidad y documentación</summary>
        <div className="panel-body" style={{ display: "grid", gap: 8 }}>
          <p className="hint" style={{ margin: 0 }}>
            Tus permisos por finalidad, el texto que aceptaste y el estado de tu documentación están en
            «Mis datos», en una pantalla propia.
          </p>
          <div>
            <Link href="/portal/datos" className="btn btn-sm">Ver privacidad y documentación</Link>
          </div>
        </div>
      </details>

      <ReasonDialog
        open={cancelId != null}
        onClose={() => setCancelId(null)}
        title="Cancelar la reserva"
        description={data.pickups.find((p) => p.id === cancelId)?.pagoComunId ? "Se cancelan todos los paquetes de este pago y los gramos vuelven a tu saldo." : "Los gramos vuelven a tu saldo del mes y el horario se libera."}
        confirmLabel="Cancelar reserva"
        reasonLabel="¿Querés contarle al club por qué? (opcional)"
        reasonRequired={false}
        danger
        busy={busy}
        onConfirm={async (reason) => {
          if (!cancelId) return;
          setBusy(true);
          try {
            await api(`/api/portal/pickups/${cancelId}/cancel`, { body: { reason: reason || undefined } });
            router.refresh();
            setCancelId(null);
            toast({ tone: "ok", title: "Reserva cancelada" });
          } catch (err) {
            toast({ tone: "bad", title: "No se pudo cancelar", text: errMsg(err) });
          } finally {
            setBusy(false);
          }
        }}
      />

      {/* Barra fija: con el carrito cerrado el socio ve cuánto lleva sin scrollear. */}
      {carrito.length > 0 ? (
        <div className="cartbar" role="status">
          <button type="button" className="cartbar-btn" onClick={() => setDrawerAbierto(true)}>
            <span className="cartbar-total tnum">
              {g(gramsNum)} · {estimated != null ? MONEY.format(estimated) : "—"}
            </span>
            <span className="cartbar-cta">Ver pedido</span>
          </button>
        </div>
      ) : null}

      <CarritoDrawer
        abierto={drawerAbierto}
        items={carrito}
        tope={data.tope}
        aportePorGramo={data.club.aportePorGramo}
        nombre={cepaNombre}
        onCerrar={() => setDrawerAbierto(false)}
        onDelta={(id, paso) => setCarrito(moverItem(carrito, id, paso, data.tope))}
        onQuitar={(id) => setCarrito(carrito.filter((i) => i.strainId !== id))}
        onContinuar={() => {
          setDrawerAbierto(false);
          router.push("/portal/basket");
        }}
        puedeContinuar={gramsNum > 0}
        nota={
          topeTexto.bloqueado
            ? topeTexto.detalle
            : gramosFaltanEnvio > 0
              ? `El envío sale desde ${g(data.club.minimoEnvioG)}: te faltan ${g(gramosFaltanEnvio)}.`
              : gramsNum >= data.tope
                ? topeTexto.detalle
                : null
        }
      />
    </>
  );
}
