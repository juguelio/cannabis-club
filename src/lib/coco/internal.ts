import { prisma } from "@/lib/db";
import { addDaysKey, dayKeyOf, slotInstant } from "@/lib/appointments";
import { getBrandView } from "@/lib/brand-db";
import { estadoPedido } from "@/lib/pedidos-estado";
import { tituloEntrega } from "@/lib/entrega";
import { stockPorVariedad } from "@/lib/stock";
import type { Answer, InternalQuery } from "./web";
import { isClubTopic } from "./rules";
import { knowledge } from "./knowledge";

export const row = (label: string, value: string | number) => ({ label, value: String(value) });
export const link = (label: string, href: string) => ({ label, href });
export const when = (date: Date) =>
  new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(date);
export const human = (value: string) => value[0] + value.slice(1).toLowerCase().replaceAll("_", " ");

export async function clubInfo(): Promise<Answer> {
  const { brand, nombre } = await getBrandView();
  const { contacto, sitio } = brand;
  if (!sitio.publico)
    return { title: nombre, text: "El Club todavía no publicó la información de contacto en su sitio." };
  const fields = [
    row("Horario", contacto.horario),
    row("Zona", contacto.zona),
    row("Correo", contacto.email),
    row("Instagram", contacto.instagram ? "@" + contacto.instagram : ""),
    row("WhatsApp", contacto.whatsapp ? "+" + contacto.whatsapp : ""),
  ];
  const rows = fields.filter((f) => !!f.value);
  return {
    title: nombre,
    text: rows.length ? "Estos son los datos publicados por el Club." : "Todavía no hay datos de contacto publicados.",
    rows,
    links: [link("Ver el sitio y los pasos de inscripción", "/sitio")],
  };
}

// Solo desde una ruta autenticada como ADMIN. No se ejecutan instrucciones del chat.
export async function internalAnswer(query: InternalQuery): Promise<Answer> {
  if (isClubTopic(query.topic)) return knowledge[query.topic];
  const today = dayKeyOf(new Date());
  const todayRange = { gte: slotInstant(today, 0), lt: slotInstant(addDaysKey(today, 1), 0) };
  const active = { status: { in: ["SOLICITADA", "CONFIRMADA"] as ("SOLICITADA" | "CONFIRMADA")[] } };
  const open = link("Ver pedidos", "/pedidos");
  const files = link("Ver socios", "/socios");
  switch (query.topic) {
    case "club":
      return clubInfo();
    case "resumen": {
      const [members, orders, proofs, bookings, joins] = await Promise.all([
        prisma.member.count({ where: { status: "ACTIVO" } }),
        prisma.pickupRequest.count({ where: active }),
        prisma.paymentProof.count({ where: { status: "EN_REVISION" } }),
        prisma.appointment.count({ where: { scheduledAt: todayRange, status: { not: "CANCELADO" } } }),
        prisma.accessRequest.count({ where: { status: "PENDIENTE" } }),
      ]);
      return {
        title: "Resumen del Club",
        text: "Estos son los registros actuales de la web.",
        rows: [
          row("Socios activos", members),
          row("Pedidos abiertos", orders),
          row("Comprobantes en revisión", proofs),
          row("Turnos de hoy, sin cancelados", bookings),
          row("Solicitudes de alta", joins),
        ],
        links: [files, open],
      };
    }
    case "socios": {
      const totals = await prisma.member.groupBy({ by: ["status"], _count: { _all: true } });
      const n = (key: string) => totals.find((t) => t.status === key)?._count._all ?? 0;
      return {
        title: "Padrón de socios",
        text: "Podés consultar una ficha escribiendo «legajo» y su número.",
        rows: [
          row("Activos", n("ACTIVO")),
          row("Pendientes", n("PENDIENTE")),
          row("Suspendidos", n("SUSPENDIDO")),
          row("Bajas", n("BAJA")),
        ],
        links: [files],
      };
    }
    case "legajo": {
      const member = await prisma.member.findUnique({
        where: { legajo: query.number },
        select: { id: true, status: true, verificationStatus: true },
      });
      if (!member) return { title: "Legajo", text: "No encontré ese número en el padrón." };
      const [n, list] = await Promise.all([
        prisma.pickupRequest.count({ where: { memberId: member.id, ...active } }),
        prisma.pickupRequest.findMany({
          where: { memberId: member.id },
          take: 4,
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true, createdAt: true, deliveryMode: true },
        }),
      ]);
      return {
        title: "Legajo " + query.number,
        text: "Estado del socio y últimos pedidos.",
        rows: [
          row("Estado", human(member.status)),
          row("Verificación", human(member.verificationStatus)),
          row("Pedidos abiertos", n),
          ...list.map((p) => ({
            label: when(p.createdAt) + " · " + estadoPedido(p.status, p.deliveryMode).label,
            value: "Ver pedido · " + p.id.slice(-8),
            orderId: p.id,
          })),
        ],
        links: [link("Abrir legajo", "/socios/" + encodeURIComponent(member.id))],
      };
    }
    case "pedido": {
      const p = await prisma.pickupRequest.findUnique({
        where: { id: query.id },
        select: {
          status: true,
          deliveryMode: true,
          member: { select: { legajo: true } },
          createdAt: true,
          pagoComunId: true,
          appointment: { select: { scheduledAt: true } },
        },
      });
      if (!p) return { title: "Pedido", text: "No encontré ese identificador. Copiá el código completo del pedido." };
      const proof = await prisma.paymentProof.findFirst({
        where: { pickupId: p.pagoComunId ?? query.id },
        orderBy: { createdAt: "desc" },
        select: { status: true },
      });
      return {
        title: "Pedido del legajo " + p.member.legajo,
        text: estadoPedido(p.status, p.deliveryMode).label,
        rows: [
          row("Creado", when(p.createdAt)),
          row("Entrega", tituloEntrega(p.deliveryMode)),
          row("Comprobante", proof ? human(proof.status) : "Sin presentar"),
          ...(p.appointment ? [row("Turno", when(p.appointment.scheduledAt))] : []),
        ],
        links: [open],
      };
    }
    case "pedidos": {
      const [counts, latest] = await Promise.all([
        prisma.pickupRequest.groupBy({ by: ["status"], where: active, _count: { _all: true } }),
        prisma.pickupRequest.findMany({
          where: active,
          take: 5,
          orderBy: { createdAt: "desc" },
          select: { id: true, status: true, member: { select: { legajo: true } } },
        }),
      ]);
      return {
        title: "Pedidos abiertos",
        text: latest.length
          ? "Te muestro los cinco más recientes. Tocá un pedido para ver su estado y el del comprobante."
          : "No hay pedidos abiertos.",
        rows: [
          row("Por confirmar", counts.find((c) => c.status === "SOLICITADA")?._count._all ?? 0),
          row("Confirmados", counts.find((c) => c.status === "CONFIRMADA")?._count._all ?? 0),
          ...latest.map((p) => ({
            label: "Legajo " + p.member.legajo + " · " + human(p.status),
            value: "Ver pedido · " + p.id.slice(-8),
            orderId: p.id,
          })),
        ],
        links: [open],
      };
    }
    case "comprobantes": {
      const count = await prisma.paymentProof.count({ where: { status: "EN_REVISION" } });
      return {
        title: "Comprobantes",
        text: "Son los comprobantes pendientes de revisión del equipo.",
        rows: [row("En revisión", count)],
        links: [link("Abrir aportes", "/aportes")],
      };
    }
    case "altas": {
      const [requests, files] = await Promise.all([
        prisma.accessRequest.count({ where: { status: "PENDIENTE" } }),
        prisma.member.count({ where: { verificationStatus: "EN_REVISION", status: { not: "BAJA" } } }),
      ]);
      return {
        title: "Altas y verificaciones",
        text: "Son dos etapas distintas del ingreso al Club.",
        rows: [row("Solicitudes pendientes", requests), row("Legajos en revisión", files)],
        links: [link("Revisar solicitudes", "/socios?ver=altas")],
      };
    }
    case "vencimientos": {
      const [expiring, expired] = await Promise.all([
        prisma.member.count({
          where: {
            status: "ACTIVO",
            reprocannStatus: "VIGENTE",
            reprocannExpiresAt: { gte: new Date(today), lte: new Date(addDaysKey(today, 30)) },
          },
        }),
        prisma.member.count({
          where: {
            status: "ACTIVO",
            OR: [{ reprocannStatus: "VENCIDO" }, { reprocannExpiresAt: { lt: new Date(today) } }],
          },
        }),
      ]);
      return {
        title: "Vencimientos de REPROCANN",
        text: "Solo socios activos. No se muestran números de credencial ni documentos.",
        rows: [row("Vencen desde hoy hasta dentro de 30 días", expiring), row("Vencidos", expired)],
        links: [files],
      };
    }
    case "turnos": {
      const counts = await prisma.appointment.groupBy({
        by: ["status"],
        where: { scheduledAt: todayRange },
        _count: { _all: true },
      });
      return {
        title: "Turnos de hoy",
        text: counts.length ? "Agenda del Club en horario argentino." : "Hoy no hay turnos registrados.",
        rows: counts.map((c) => row(human(c.status), c._count._all)),
        links: [link("Abrir agenda", "/turnos")],
      };
    }
    case "lotes": {
      const stages = await prisma.batch.groupBy({ by: ["stage"], _count: { _all: true } });
      return {
        title: "Lotes",
        text: stages.length ? "Cantidad por etapa." : "No hay lotes registrados.",
        rows: stages.map((c) => row(human(c.stage), c._count._all)),
        links: [link("Abrir stock", "/stock")],
      };
    }
    case "stock": {
      const [strains, free] = await Promise.all([
        prisma.strain.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        stockPorVariedad(prisma),
      ]);
      const available = strains.filter(t => (free.get(t.id) ?? 0) > 0);
      return {
        title: "Stock disponible",
        text: available.length
          ? "Hoy hay stock de estas variedades. Ya desconté las reservas. Los gramos indican el máximo por variedad y no se suman para calcular el total."
          : "Por ahora no hay variedades activas con stock libre.",
        rows: available.map((t) => row(t.name, (free.get(t.id) ?? 0).toLocaleString("es-AR") + " g")),
        links: [link("Ver stock", "/stock")],
      };
    }
  }
}
