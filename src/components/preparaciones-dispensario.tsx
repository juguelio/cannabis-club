"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errMsg } from "@/lib/client";
import { MemberPicker, type PickerMember } from "./member-picker";
import { Panel } from "./ui";
import { Input, Select, ValidatedForm, type FormSubmission } from "./validated-form";

type Producto = { id: string; nombre: string; unidad: string; libre: number };

export function StockPreparaciones({ productos, puedeIngresar, socios }: { productos: Producto[]; puedeIngresar: boolean; socios: PickerMember[] }) {
  const router = useRouter();
  const [id, elegir] = useState(productos[0]?.id ?? "");
  const [busy, ocupado] = useState(false);
  const [mensaje, avisar] = useState("");
  const [socio, elegirSocio] = useState("");
  const [intento, setIntento] = useState(() => crypto.randomUUID());
  const p = productos.find(p => p.id === id);
  async function ingresar({ form }: FormSubmission) {
    const data = new FormData(form);
    ocupado(true);
    avisar("");
    try {
      await api("/api/preparaciones/lotes", { body: { productoId: id, codigo: data.get("codigo"), cantidad: Number(data.get("cantidad")),
        thcPct: data.get("thc") ? Number(data.get("thc")) : null, liberado: data.get("liberado") === "on" } });
      form.reset();
      avisar("Lote ingresado. El stock ya se puede reservar.");
      router.refresh();
    } catch (error) { avisar(errMsg(error)); }
    finally { ocupado(false); }
  }
  if (!productos.length) return null;
  return <Panel title="Pens y extracciones" subtitle="Stock libre para retirar en el dispensario.">
    <ul>{productos.map(p => <li key={p.id}>{p.nombre} · {p.libre} {p.unidad === "unidad" ? "un." : "g"}</li>)}</ul>
    {productos.some(p => p.libre > 0) && <details><summary>Registrar retiro sin reserva</summary>
      <ValidatedForm className="stack" onSubmit={async ({ form }) => {
        if (!socio) return avisar("Elegí el socio que retira.");
        const data = new FormData(form);
        ocupado(true);
        avisar("");
        try {
          await api("/api/preparaciones/retiro", { body: { memberId: socio, intento, productoId: id, cantidad: Number(data.get("cantidad")) } });
          setIntento(crypto.randomUUID());
          elegirSocio("");
          form.reset();
          avisar("Retiro registrado en la cuenta del socio.");
          router.refresh();
        } catch (error) { avisar(errMsg(error)); }
        finally { ocupado(false); }
      }}>
        <MemberPicker members={socios} value={socio} onChange={elegirSocio} label="Socio que retira" />
        <label className="label">Preparación<Select className="input" name="producto" value={id} onChange={e => elegir(e.target.value)}>
          {productos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}</Select></label>
        <label className="label">Cantidad ({p?.unidad === "unidad" ? "unidades" : "gramos"})
          <Input className="input" name="cantidad" type="number" max={p?.libre} min={p?.unidad === "unidad" ? 1 : 0.01}
            step={p?.unidad === "unidad" ? 1 : 0.01} required /></label>
        <button className="btn" type="submit" disabled={busy || !socio || !p?.libre}>Registrar entrega</button>
      </ValidatedForm>
    </details>}
    {puedeIngresar && <details><summary>Ingresar lote</summary>
      <ValidatedForm className="stack" onSubmit={ingresar}>
        <label className="label">Producto<Select className="input" name="producto" value={id} onChange={e => elegir(e.target.value)}>
          {productos.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}</Select></label>
        <label className="label">Código de lote<Input className="input" name="codigo" required maxLength={80} /></label>
        <label className="label">{p?.unidad === "unidad" ? "Cantidad de unidades" : "Cantidad en gramos"}
          <Input className="input" type="number" name="cantidad" min={p?.unidad === "unidad" ? 1 : 0.01} step={p?.unidad === "unidad" ? 1 : 0.01} required /></label>
        <label className="label">THC del lote (%) <Input className="input" name="thc" type="number" min="0" max="100" step="0.01" /></label>
        <label><Input type="checkbox" name="liberado" required /> Confirmo que el lote está liberado para entregar.</label>
        <button className="btn" type="submit" disabled={busy}>Ingresar stock</button>
      </ValidatedForm>
    </details>}
    {mensaje && <p role="status">{mensaje}</p>}
  </Panel>;
}

export function EntregarPreparaciones({ id }: { id: string }) {
  const router = useRouter();
  const [busy, ocupado] = useState(false);
  const [error, avisar] = useState("");
  async function entregar() {
    ocupado(true);
    try {
      await api(`/api/pickups/${id}/preparaciones`, { body: {} });
      router.refresh();
    } catch (e) { avisar(errMsg(e)); }
    finally { ocupado(false); }
  }
  return <><button className="btn btn-sm" disabled={busy} onClick={entregar}>Entregar preparaciones</button>
    {error && <p role="alert">{error}</p>}</>;
}
