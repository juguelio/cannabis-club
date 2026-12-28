import Link from "next/link";
import { Clock } from "lucide-react";
import { redirect } from "next/navigation";
import { permite } from "@/lib/roles";
import { getSession } from "@/lib/auth";
import { Note, PageHead } from "@/components/ui";
import { tableroPedidos } from "@/lib/tablero-pedidos-server";
import { TableroPedidos } from "@/components/tablero-pedidos";
import { AvisoComprobantesSinReserva } from "@/components/aviso-comprobantes-sin-reserva";
import { resumenRevision } from "@/lib/pedidos-revision";

export const metadata = { title: "Pedidos" };
export const dynamic = "force-dynamic";

const GRAMOS = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

/**
 * La vista de trabajo del club: todos los pedidos del portal en un tablero.
 *
 * `/aportes`, `/dispensario` y `/traslados` siguen existiendo y funcionando; esto es el lugar donde se
 * sigue un pedido de punta a punta sin cambiar de pantalla.
 */
export default async function PedidosPage({ searchParams }: { searchParams: Promise<{ revisar?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!permite(session.role, "pedidos")) redirect("/");

  const sp = await searchParams;
  const { pedidos, paraPreparar, ahora } = await tableroPedidos();

  const revision = resumenRevision(pedidos);
  const aRevisar = pedidos.filter((p) => p.columna === "A_REVISAR").length;
  const aPreparar = pedidos.filter((p) => p.columna === "A_PREPARAR").length;

  return (
    <>
      <PageHead
        title="Pedidos"
        subtitle={
          [
            aRevisar ? `${aRevisar} para revisar` : null,
            aPreparar ? `${aPreparar} para preparar` : null,
            "Comprobante, preparación y entrega de cada pedido del portal, en un solo lugar.",
          ]
            .filter(Boolean)
            .join(" · ")
        }
      />
      <AvisoComprobantesSinReserva rol={session.role} />
      {revision.comprobantes > 0 && revision.primeroId ? (
        <div style={{ marginBottom: 14 }}>
          <Note tone="warn" icon={Clock}>
            <div className="flex flex-wrap items-center gap-3" style={{ justifyContent: "space-between" }}>
              <span>
                <b>
                  {revision.comprobantes}{" "}
                  {revision.comprobantes === 1 ? "comprobante espera" : "comprobantes esperan"} revisión
                </b>{" "}
                · {GRAMOS.format(revision.gramos)} g retenidos hasta que el club los apruebe.
              </span>
              <Link className="btn btn-sm" href={`/pedidos?revisar=${revision.primeroId}`}>
                Revisar el primero
              </Link>
            </div>
          </Note>
        </div>
      ) : null}
      <TableroPedidos
        pedidos={pedidos}
        paraPreparar={paraPreparar}
        abrirInicial={sp.revisar ?? null}
        ahora={ahora}
      />
    </>
  );
}
