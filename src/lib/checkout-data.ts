import { inventarioProductos } from "@/lib/preparaciones";
import type { PortalOverview } from "@/lib/pickups";
import { esperaComprobante } from "@/lib/pedidos-estado";
import type { CheckoutData } from "@/components/checkout-entrega";

// El portal habitual y la preparación asistida comparten precios, zonas y límites.
export async function deliveryFor(overview: PortalOverview) {
  const productos = await inventarioProductos();
  const data: CheckoutData = {
    productos: productos.map(({ id, nombre, unidad, libre, precioArs }) => ({ id, nombre, unidad, libre, precioArs })),
    tope: overview.tope,
    topeRetiro: overview.topePorPedido,
    aportePorGramo: overview.club.aportePorGramo,
    minimoEnvioG: overview.club.minimoEnvioG ?? 0,
    topeEnvioG: overview.club.topeEnvioG,
    envios: overview.club.envios.map((z) => ({
      zona: z.zona,
      precioArs: z.precioArs,
      demora: z.demora,
      aConfirmar: z.aConfirmar,
      transportista: z.transportista ?? null,
    })),
    cobertura: overview.club.cobertura ?? { estado: "SIN_ZONAS" },
    member: {
      address: overview.member.address,
      locality: overview.member.locality,
      province: overview.member.province ?? null,
      postalCode: overview.member.postalCode,
    },
  };

  // Si quedó un pedido esperando el comprobante, se ofrece terminarlo en vez de dejarlo colgado.
  const abierto = overview.pickups.find((p) => esperaComprobante(p.status, p.pago));

  return { data, pendiente: abierto ? { id: abierto.pagoComunId ?? abierto.id, grams: abierto.grams } : null };
}
