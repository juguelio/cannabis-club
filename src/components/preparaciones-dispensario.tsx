"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errMsg } from "@/lib/client";
import { cantidadTexto } from "@/lib/lote-producto";
import { MemberPicker, type PickerMember } from "./member-picker";
import { Panel } from "./ui";
import { Input, Select, ValidatedForm, type FormSubmission } from "./validated-form";

export type LotePreparacion = {
  id: string;
  codigo: string;
  cantidad: number;
  libre: number;
  reservado: number;
  thcPct: number | null;
  descripcion: string | null;
  fotoVersion: number;
  creado: string;
};

type Producto = { id: string; nombre: string; unidad: string; libre: number; lotes: LotePreparacion[] };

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
  return <Panel title="Pens y extracciones" subtitle="Cada lote con su ficha: código, gramos, THC, foto y descripción. El club edita lo que cargó a mano.">
    <div className="stack" style={{ gap: 14 }}>
      {productos.map(prod => (
        <section key={prod.id} className="card" style={{ padding: 14 }}>
          <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
            <b style={{ fontSize: 15.5 }}>{prod.nombre}</b>
            <span className="chip">{cantidadTexto(prod.libre, prod.unidad)} libres</span>
          </header>
          {prod.lotes.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>Todavía no hay lotes de este producto.</p>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {prod.lotes.map(l => (
                <FichaLote key={l.id} lote={l} unidad={prod.unidad} puedeEditar={puedeIngresar}
                  onCambio={(texto) => { avisar(texto); router.refresh(); }} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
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

/**
 * Ficha de un lote: lo que se ve y lo que se puede corregir.
 *
 * La cantidad no se edita: son gramos que entraron al stock y se corrigen con un ajuste, no reescribiendo
 * el número. Sí se corrigen el código, el THC y la descripción, que es donde se cometen errores de tipeo,
 * y se sube la foto del producto.
 */
function FichaLote({ lote, unidad, puedeEditar, onCambio }: {
  lote: LotePreparacion; unidad: string; puedeEditar: boolean; onCambio: (texto: string) => void;
}) {
  const [busy, ocupado] = useState(false);
  const [error, avisar] = useState("");
  const foto = lote.fotoVersion > 0 ? `/api/preparaciones/lotes/${lote.id}/foto?v=${lote.fotoVersion}` : null;

  async function guardar({ form }: FormSubmission) {
    const data = new FormData(form);
    ocupado(true); avisar("");
    try {
      await api(`/api/preparaciones/lotes/${lote.id}`, { method: "PATCH", body: {
        codigo: String(data.get("codigo") ?? ""),
        thcPct: data.get("thc") === "" || data.get("thc") == null ? null : Number(data.get("thc")),
        descripcion: String(data.get("descripcion") ?? ""),
      } });
      onCambio(`Lote ${lote.codigo} actualizado.`);
    } catch (e) { avisar(errMsg(e)); }
    finally { ocupado(false); }
  }

  async function subirFoto(evento: React.ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0];
    if (!archivo) return;
    ocupado(true); avisar("");
    try {
      const res = await fetch(`/api/preparaciones/lotes/${lote.id}/foto`, {
        method: "POST", headers: { "Content-Type": archivo.type }, body: archivo, credentials: "same-origin",
      });
      if (!res.ok) {
        const cuerpo = await res.json().catch(() => ({}));
        throw new Error(cuerpo?.message ?? "No se pudo subir la foto.");
      }
      onCambio(`Foto del lote ${lote.codigo} actualizada.`);
    } catch (e) { avisar(errMsg(e)); }
    finally { ocupado(false); evento.target.value = ""; }
  }

  async function quitarFoto() {
    ocupado(true); avisar("");
    try {
      await api(`/api/preparaciones/lotes/${lote.id}/foto`, { method: "DELETE" });
      onCambio(`Foto del lote ${lote.codigo} quitada.`);
    } catch (e) { avisar(errMsg(e)); }
    finally { ocupado(false); }
  }

  return (
    <article style={{ display: "flex", gap: 12, alignItems: "flex-start", borderTop: "1px solid var(--line, #eee)", paddingTop: 10 }}>
      <div style={{ flex: "0 0 64px", height: 64, borderRadius: 10, overflow: "hidden", background: "var(--soft, #f3f3f3)", display: "grid", placeItems: "center" }}>
        {foto ? <img src={foto} alt={`Foto de ${lote.codigo}`} width={64} height={64} style={{ objectFit: "cover", width: "100%", height: "100%" }} />
          : <span className="hint" style={{ fontSize: 10, textAlign: "center" }}>sin foto</span>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
          <b>{lote.codigo}</b>
          <span className="hint">{cantidadTexto(lote.cantidad, unidad)} ingresados · {cantidadTexto(lote.libre, unidad)} libres
            {lote.reservado > 0 ? ` · ${cantidadTexto(lote.reservado, unidad)} reservados` : ""}</span>
          {lote.thcPct != null ? <span className="chip">{lote.thcPct}% THC</span> : null}
        </div>
        {lote.descripcion ? <p style={{ margin: "4px 0 0" }}>{lote.descripcion}</p>
          : <p className="hint" style={{ margin: "4px 0 0" }}>Sin descripción todavía.</p>}
        {puedeEditar && (
          <details style={{ marginTop: 6 }}><summary>Editar ficha y foto</summary>
            <ValidatedForm className="stack" onSubmit={guardar}>
              <label className="label">Código del lote<Input className="input" name="codigo" defaultValue={lote.codigo} maxLength={80} required /></label>
              <label className="label">THC (%)<Input className="input" name="thc" type="number" min="0" max="100" step="0.01" defaultValue={lote.thcPct ?? ""} /></label>
              <label className="label">Descripción<textarea className="input" name="descripcion" rows={3} maxLength={400}
                defaultValue={lote.descripcion ?? ""} placeholder="Qué es, de dónde viene, cómo se usa." /></label>
              <p className="hint" style={{ margin: 0 }}>La cantidad no se edita acá: los gramos que entraron al stock se corrigen con un ajuste.</p>
              <button className="btn btn-sm" type="submit" disabled={busy}>Guardar cambios</button>
            </ValidatedForm>
            <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
              <label className="btn btn-sm btn-quiet" style={{ cursor: "pointer" }}>
                {foto ? "Cambiar foto" : "Subir foto"}
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={subirFoto} disabled={busy} style={{ display: "none" }} />
              </label>
              {foto ? <button type="button" className="btn btn-sm btn-quiet" onClick={quitarFoto} disabled={busy}>Quitar foto</button> : null}
              <span className="hint">JPG, PNG o WEBP · hasta 3 MB</span>
            </div>
            {error ? <p role="alert" className="note note-danger" style={{ marginTop: 8 }}>{error}</p> : null}
          </details>
        )}
      </div>
    </article>
  );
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
