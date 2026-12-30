import { prisma } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import { portalOverview } from "@/lib/pickups";
import { esActivo, esperaComprobante, estadoPedido } from "@/lib/pedidos-estado";
import { tituloEntrega } from "@/lib/entrega";
import { catalogoDelClub } from "@/lib/variedades";
import { deliveryFor } from "@/lib/checkout-data";
import { PASO_G } from "@/lib/carrito";
import { clubInfo, human, link, row, when } from "./internal";
import type { Answer, MemberQuery } from "./web";
import { visitWeek } from "./visit-server";
import { isClubTopic } from "./rules";
import { knowledge } from "./knowledge";
import { communicationPreference } from "./communications-server";
import { communicationStatus } from "./communications";

export async function canConsult(memberId: string) {
  const member = await prisma.member.findUnique({
    where: { id: memberId },
    select: { verificationStatus: true, status: true },
  });
  return member?.verificationStatus === "VERIFICADO" && member.status === "ACTIVO";
}
const g = (grams: number) => grams.toLocaleString("es-AR") + " g";
const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });
const orders = link("Mis pedidos", "/portal#mis-pedidos");
const data = link("Mis datos", "/portal/datos");

export async function memberAnswer(memberId: string, topic: MemberQuery["topic"]): Promise<Answer> {
  if (!(await canConsult(memberId))) throw forbidden("Para usar Coco necesitás un legajo activo y verificado.");
  if (isClubTopic(topic)) return knowledge[topic];
  if (topic === "club") return clubInfo();
  if (topic === "avisos") {
    const communications = await communicationPreference(memberId);
    return { title: "Mis comunicaciones", text: communicationStatus(communications.enabled), communications };
  }
  if (topic === "datos")
    return {
      title: "Mis datos",
      text: "Podés revisar o corregir tus datos de contacto y domicilio desde tu perfil. Un cambio no modifica pedidos anteriores.",
      links: [data],
    };
  if (topic === "turnos") {
    const [week, bookings] = await Promise.all([
      visitWeek(memberId),
      prisma.appointment.findMany({
        where: { memberId, scheduledAt: { gte: new Date() }, status: { in: ["PENDIENTE", "CONFIRMADO"] } },
        orderBy: { scheduledAt: "asc" },
        take: 8,
        select: { scheduledAt: true, status: true },
      }),
    ]);
    return {
      title: "Mis turnos",
      text:
        (bookings.length ? "Estos son tus próximos turnos." : "No tenés turnos próximos.") +
        (week.days.some((d) => d.slots.length)
          ? " ¿Cuándo querés pasar por la sede? Elegí un día y un horario."
          : " Por ahora no quedan horarios libres en los próximos 7 días."),
      rows: bookings.map((t) => row(when(t.scheduledAt), human(t.status))),
      week,
    };
  }
  const o = await portalOverview(memberId);
  const m = o.member;
  if (m.status !== "ACTIVO") throw forbidden();
  switch (topic) {
    case "armar":
    case "stock": {
      if (!m.reprocannOk)
        return {
          title: "Revisá tu REPROCANN",
          text: "No figura un permiso vigente para esta operación. Revisá tu legajo antes de continuar.",
          links: [link("Ir a mi portal", "/portal")],
        };
      const catalog = await catalogoDelClub();
      const free = catalog.filter((v) => v.disponible && v.stockG > 0);
      if (topic === "stock")
        return {
          title: "Disponibilidad del Club",
          text: free.length
            ? "Estas variedades tienen saldo libre después de descontar las reservas."
            : "Por ahora no hay variedades con stock disponible.",
          rows: free.map((v) => row(v.nombre, g(v.stockG))),
          links: [link("Ver catálogo", "/portal#variedades")],
        };
      const options = free.filter((v) => v.stockG >= PASO_G).map(({ id, nombre, stockG }) => ({ id, nombre, stockG }));
      const { data: delivery, pendiente: pending } = await deliveryFor(o);
      if ((!options.length || o.tope < PASO_G) && !delivery.productos.some((p) => p.libre > 0)) {
        return {
          title: "Preparar pedido",
          text: "Con tu cupo y la disponibilidad actual no hay un pedido que puedas preparar ahora.",
          links: [orders],
        };
      }
      return {
        title: "Preparar pedido",
        text: "Elegí lo que necesitás. Todavía no se reserva nada.",
        draft: { options, delivery, pending },
      };
    }
    case "historial":
      return {
        title: "Historial de pedidos",
        text: o.pickups.length
          ? "Tus pedidos más recientes, incluidos los que ya terminaron. Primero aparece el último que hiciste."
          : "Todavía no tenés pedidos registrados.",
        rows: o.pickups.map((p) =>
          row(when(new Date(p.createdAt)) + " · " + tituloEntrega(p.deliveryMode),
            estadoPedido(p.status, p.deliveryMode, p.pago).label),
        ),
        links: [orders],
      };
    case "pedidos":
    case "pagos": {
      const active = o.pickups.filter((p) => esActivo(p.status));
      const unpaid = active.filter((p) => esperaComprobante(p.status, p.pago));
      const ids = [...new Set(unpaid.map((p) => p.pagoComunId ?? p.id))];
      const shown = topic === "pagos" ? o.pickups.slice(0, 6) : active;
      const rows = shown.map((p) =>
        row(
          tituloEntrega(p.deliveryMode) + " · " + (p.pickupLabel || when(new Date(p.createdAt))),
          estadoPedido(p.status, p.deliveryMode, p.pago).label +
            " · " +
            (p.pago === "PENDIENTE" ? "Sin comprobante" : "Comprobante " + human(p.pago).toLowerCase()),
        ),
      );
      return {
        title: topic === "pagos" ? "Mis comprobantes" : "Mis pedidos",
        text:
          "Pedidos activos en total · " +
          o.pickupTotals.activos +
          (shown.length
            ? "\nTe muestro " +
              (topic === "pagos"
                ? "los movimientos recientes."
                : "los activos entre tus últimos " + o.pickupsLimit + " pedidos.")
            : ""),
        rows,
        links: [
          ...ids
            .slice(0, 3)
            .map((id, i) =>
              link(
                ids.length > 1 ? "Completar pago " + (i + 1) : "Completar pago",
                "/portal/pedido/pago/" + encodeURIComponent(id),
              ),
            ),
          orders,
        ],
      };
    }
    case "cuenta":
      return {
        title: "Mi cuenta",
        text:
          o.cuenta.saldo > 0
            ? "Tenés un saldo pendiente."
            : o.cuenta.saldo < 0
              ? "Tenés saldo a favor."
              : "Tu cuenta está al día.",
        rows: [
          row("Saldo", money.format(Math.abs(o.cuenta.saldo))),
          row("Aportes del mes", money.format(o.cuenta.aportesDelMes)),
        ],
        links: [orders],
      };
    case "cupo":
      return {
        title: "Mi cupo",
        text: m.reprocannOk
          ? "El disponible del mes ya descuenta los pedidos activos."
          : "Tu permiso no figura vigente. El cupo por sí solo no habilita reservas.",
        rows: [
          row("Tope mensual", g(o.limits.monthLimitG)),
          row("Retirado este mes", g(o.usage.monthGrams)),
          row("Reservado", g(o.pendingGrams)),
          row("Disponible del mes", g(o.disponibleMes)),
          row("Podés reservar ahora", g(m.reprocannOk ? o.tope : 0)),
        ],
      };
    case "permiso":
      return {
        title: "Mi REPROCANN",
        text: "Según tu ficha en el Club.",
        rows: [
          row("Estado registrado", human(m.reprocannStatus)),
          row(
            "Vencimiento",
            m.reprocannExpiresAt
              ? new Date(m.reprocannExpiresAt).toLocaleDateString("es-AR", { timeZone: "UTC" })
              : "Sin fecha cargada",
          ),
          row("Vigente para pedidos", m.reprocannOk ? "Sí" : "No"),
        ],
        links: [link("Ver mi ficha", "/portal")],
      };
    case "envios": {
      const c = o.club.cobertura;
      return {
        title: "Mis envíos",
        text:
          c.estado === "CUBIERTA"
            ? "Tu código postal tiene cobertura."
            : c.estado === "SIN_CP"
              ? "Completá el código postal en Mis datos."
              : c.estado === "SIN_ZONAS"
                ? "El Club todavía no configuró zonas."
                : "Tu código postal figura fuera de cobertura.",
        rows:
          c.estado === "CUBIERTA"
            ? [
                row("Zona", c.zona.zona),
                row("Demora", c.zona.demora),
                row("Costo por paquete", c.zona.aConfirmar ? "A confirmar" : money.format(c.zona.precioArs)),
              ]
            : [],
        links: [link("Ver envíos", "/portal/envios"), data],
      };
    }
  }
}
