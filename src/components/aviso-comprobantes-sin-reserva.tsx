import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { comprobantesSinReserva } from "@/lib/comprobantes";
import { permite } from "@/lib/roles";
import { Note } from "./ui";

export async function AvisoComprobantesSinReserva({ rol }: { rol: string }) {
  if (!permite(rol, "aportes")) return null;
  const cantidad = await comprobantesSinReserva();
  if (!cantidad) return null;
  return (
    <Note tone="danger" icon={CircleAlert}>
      <b>{cantidad} {cantidad === 1 ? "comprobante sin reserva" : "comprobantes sin reserva"}</b>
      {" · "}Revisá la transferencia y contactá al socio. El pedido venció y no retiene stock.{" "}
      <Link className="enlace-chico" href="/aportes#sin-reserva">Revisar en Aportes</Link>
    </Note>
  );
}
