import { deliveryFor } from "@/lib/checkout-data";
import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/auth";
import { portalOverview } from "@/lib/pickups";
import { catalogoDelClub } from "@/lib/variedades";
import { CheckoutEntrega } from "@/components/checkout-entrega";

export const metadata = { title: "Hacer el pedido" };
export const dynamic = "force-dynamic";

export default async function PedidoPage() {
  const session = await getMemberSession();
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/portal/clave");

  const [overview, variedades] = await Promise.all([portalOverview(session.memberId), catalogoDelClub()]);
  const { data, pendiente } = await deliveryFor(overview);
  return (
    <CheckoutEntrega
      data={data}
      nombreDe={Object.fromEntries(variedades.map((v) => [v.id, v.nombre]))}
      pendiente={pendiente}
    />
  );
}
