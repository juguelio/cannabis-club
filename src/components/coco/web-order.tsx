"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Minus, Plus, ShoppingBasket } from "lucide-react";
import { CocoMascot } from "./mascot";
import { useCocoMotion } from "./use-coco-motion";
import { api, errMsg } from "@/lib/client";
import { gramosDe, moverItem, PASO_G, quitarItem, totalCarrito, type ItemCarrito } from "@/lib/carrito";
import { type Draft, type Answer, draftError, suggestedItems } from "@/lib/coco/web";
import { CheckoutEntrega } from "../checkout-entrega";
import { pickupLabel } from "@/lib/coco/visits";

type Props = { initial: Draft; memberId: string; close: () => void };
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });

export function AssistedOrder({ initial, memberId, close }: Props) {
  const [draft, setDraft] = useState(initial);
  const [motion, play] = useCocoMotion("armar");
  const [suggestion] = useState(() => suggestedItems(initial));
  const [items, setItems] = useState<ItemCarrito[]>(suggestion);
  const [delivery, setDelivery] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [delivery]);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [attempt] = useState(() => crypto.randomUUID());
  const { options, delivery: data, pending } = draft;
  const total = totalCarrito(items);
  const goal = initial.requestedGrams;
  const available = data.productos.some((p) => p.libre > 0);
  const names = Object.fromEntries(options.map((v) => [v.id, v.nombre]));
  const reason = items.length ? draftError(items, draft) : null;
  const next = async () => {
    if (checking || reason || (!items.length && !available)) return;
    setChecking(true);
    setError("");
    try {
      const answer = await api<Answer>("/api/portal/coco", { body: { topic: "armar", expectedAccount: memberId } });
      if (!answer.draft) {
        setError(answer.text);
        return;
      }
      const fresh = answer.draft;
      const issue = items.length ? draftError(items, fresh) : null;
      setDraft(fresh);
      if (issue || (!items.length && !fresh.delivery.productos.some((p) => p.libre > 0))) {
        setError(issue || "Cambió el catálogo. Revisá las opciones disponibles.");
        return;
      }
      if (data.aportePorGramo !== fresh.delivery.aportePorGramo) {
        setError("Se actualizó el aporte. Revisá el importe antes de continuar.");
        return;
      }
      setDelivery(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setChecking(false);
    }
  };
  if (delivery)
    return (
      <CheckoutEntrega
        data={data}
        pendiente={pending}
        nombreDe={names}
        assisted={{ items, expectedAccount: memberId, attempt, pickup: initial.pickup, back: () => setDelivery(false) }}
      />
    );
  const change = (id: string, delta: number) => {
    play(delta > 0 ? "sumar" : "quitar");
    setError("");
    setItems(moverItem(items, id, delta, data.tope));
  };
  function discard() {
    if (!items.length || window.confirm("¿Descartar el borrador y volver a las consultas?")) close();
  }
  return (
    <div className="cw">
      <div className="cw-back">
        <button disabled={checking} onClick={discard}>
          <ArrowLeft />
          Volver a Coco
        </button>
        <span>Borrador privado</span>
      </div>
      <div className="cw-order">
        <section className="panel">
          <div className="cw-heading">
            <CocoMascot action={checking ? "busca" : error || reason ? "ayuda" : motion.action} run={motion.run} />
            <div>
              <h1>Armemos tu pedido</h1>
              <p>Podés elegir hasta {data.tope.toLocaleString("es-AR")} g en este momento.</p>
            </div>
          </div>
          <div className="cw-options">
            {initial.pickup && (
              <p className="note">Preferís retirar {pickupLabel(initial.pickup)}. Al elegir la entrega vas a ver los horarios disponibles. Todavía no hay una reserva.</p>
            )}
            {goal && (
              <div className="note" role="status">
                <span>
                  Querés preparar {goal} g.{" "}
                  {goal > data.tope ? "Supera el máximo disponible para este pedido. Elegí una cantidad menor."
                    : goal % PASO_G ? "Elegí una cantidad en múltiplos de " + PASO_G + " g."
                    : initial.requestedVariety && !suggestion.length && !total
                      ? "No pude seleccionar esa variedad con el stock actual. Revisá las opciones."
                    : suggestion.length && suggestion === items ? "Revisá la selección. Podés cambiarla antes de confirmar."
                    : total === goal ? "Llegaste a esa cantidad."
                    : total < goal ? "Te faltan " + (goal - total) + " g."
                    : "Elegiste " + (total - goal) + " g de más."}
                </span>
              </div>
            )}
            {pending && (
              <div className="note note-warn">
                <span>
                  Ya tenés un pedido sin comprobante.{" "}
                  <Link href={"/portal/pedido/pago/" + encodeURIComponent(pending.id)}>Revisar el pago anterior</Link>
                </span>
              </div>
            )}
            {data.tope >= PASO_G && options.length ? (
              <p>
                Elegí las variedades y ajustá las cantidades de a {PASO_G} g. Solo te muestro las que tienen stock para
                ese mínimo.
              </p>
            ) : (
              <p>Con tu cupo y el stock actual no hay variedades para agregar.</p>
            )}
            {options
              .filter((v) => data.tope >= PASO_G || gramosDe(items, v.id) > 0)
              .map((v) => {
                const qty = gramosDe(items, v.id);
                return (
                  <div className="cw-option" key={v.id}>
                    <div>
                      <strong>{v.nombre}</strong>
                      <small>Stock libre · {v.stockG.toLocaleString("es-AR")} g</small>
                    </div>
                    <div className="cw-counter">
                      <button
                        disabled={checking || !qty}
                        onClick={() => change(v.id, -PASO_G)}
                        aria-label={"Restar " + v.nombre}
                      >
                        <Minus />
                      </button>
                      <output aria-label={"Cantidad de " + v.nombre}>{qty} g</output>
                      <button
                        disabled={
                          checking ||
                          qty + PASO_G > v.stockG ||
                          total + PASO_G > data.tope ||
                          (!qty && items.length >= 20)
                        }
                        onClick={() => change(v.id, PASO_G)}
                        aria-label={"Sumar " + v.nombre}
                      >
                        <Plus />
                      </button>
                    </div>
                  </div>
                );
              })}
            {available && (
              <p>En el paso de entrega también podés elegir preparaciones, incluso si dejás este listado en cero.</p>
            )}
          </div>
        </section>
        <section className="panel cw-review">
          <h2>
            <ShoppingBasket />
            Tu borrador
          </h2>
          {items.length === 0 && <p>Todavía no agregaste variedades. El carrito habitual queda separado.</p>}
          {items.map((i) => (
            <div className="cw-option" key={i.strainId}>
              <span>
                {names[i.strainId] || "Ya no disponible"} · {i.gramos} g
              </span>
              <button
                disabled={checking}
                onClick={() => {
                  play("quitar");
                  setItems(quitarItem(items, i.strainId));
                  setError("");
                }}
              >
                Quitar
              </button>
            </div>
          ))}
          <div className="cw-amount">
            <b>{total} g</b>
            <span>
              {data.aportePorGramo == null ? "Aporte sin definir" : money.format(data.aportePorGramo * total)}
            </span>
          </div>
          <p>
            Estimado sin envío ni preparaciones. Revisá la entrega y confirmá en el paso siguiente. Hasta entonces no se
            reserva stock.
          </p>
          {(error || reason) && (
            <div className="note note-danger" role="alert">
              {error || reason}
            </div>
          )}
          <button className="btn btn-block" disabled={checking || !!reason || (!total && !available)} onClick={next}>
            {checking ? "Revisando disponibilidad…" : "Elegir entrega"}
            <ArrowRight />
          </button>
        </section>
      </div>
    </div>
  );
}
