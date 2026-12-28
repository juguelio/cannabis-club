/**
 * Cuándo se da por caído un pedido.
 *
 * Un pedido sin comprobante no está pagado, y mientras exista **reserva gramos y ocupa un turno**:
 * el socio que sí quiere comprar se encuentra el horario tomado por alguien que nunca transfirió. El
 * club necesita una salida automática y explícita, no que alguien se acuerde de revisar.
 *
 * Dos relojes distintos, porque son dos problemas distintos:
 *
 * - **Sin comprobante**: 15 minutos. Es el que bloquea stock y turno sin motivo. El reloj corre desde
 *   el pedido y, si el club rechazó un comprobante, **desde ese rechazo**: rechazar a los 14 minutos no
 *   puede dejar al socio sin tiempo para subir otro.
 * - **Con comprobante y sin retirar**: 7 días. Ahí el club ya trabajó y el socio pagó; el plazo es más
 *   largo, y un pedido cargado en un traslado no vence por calendario. Un comprobante **en revisión**
 *   también vence a los 7 días: esperar al club no puede retener stock para siempre (antes no vencía
 *   nunca, y con el club sin revisar la reserva congelaba gramos sin final).
 *
 * La regla es pura para poder probarla: la base la aplica `expireStale`.
 */
export const MINUTOS_SIN_COMPROBANTE = 15;
export const DIAS_SIN_RETIRAR = 7;

type Ultimo = { status: "RECHAZADO" | "APROBADO" | "EN_REVISION"; createdAt: Date; reviewedAt: Date | null };

/** La fecha del rechazo es la decisión del club, que puede ser horas después de la carga. */
export function inicioPlazo(creado: Date, ultimo?: Ultimo | null) {
  return ultimo?.status === "RECHAZADO" ? ultimo.reviewedAt ?? ultimo.createdAt : creado;
}

export function plazoComprobante(creado: Date, ultimo: Ultimo | null | undefined, enTraslado: boolean) {
  if (enTraslado || (ultimo && ultimo.status !== "RECHAZADO")) return null;
  return Math.min(
    inicioPlazo(creado, ultimo).getTime() + MINUTOS_SIN_COMPROBANTE * 60_000,
    creado.getTime() + DIAS_SIN_RETIRAR * 86_400_000,
  );
}

export function permiteRepetir(status: string, pago: string, yaRepetido: boolean) {
  return status === "VENCIDA" && !yaRepetido && (pago === "PENDIENTE" || pago === "RECHAZADO");
}

export const MENSAJE_VENCIDO =
  "Venció la reserva. Si ya transferiste, elegí «Ya transferí» en Mis pedidos para enviar el comprobante. No vuelvas a transferir.";

export type EstadoParaVencer = {
  status: string;
  /** Estado del último comprobante; `PENDIENTE` cuando no subió ninguno. */
  pago: "PENDIENTE" | "EN_REVISION" | "APROBADO" | "RECHAZADO";
  /** Minutos desde que se creó el pedido. */
  minutos: number;
  /** Minutos desde el rechazo del comprobante. */
  minutosComprobante?: number | null;
  /** Ya está cargado en un traslado: no vence por calendario. */
  enTraslado: boolean;
};

export type Vencimiento = { vence: true; motivo: string } | { vence: false };

const abierto = (status: string) => status === "SOLICITADA" || status === "CONFIRMADA";

/**
 * Sin comprobante no hay pago. Sólo aplica al que nunca subió uno o cuyo último fue rechazado: con un
 * comprobante en revisión el pedido está esperando al club, no al socio, y no corre el reloj corto.
 */
export function vencimiento(p: EstadoParaVencer): Vencimiento {
  if (!abierto(p.status)) return { vence: false };
  if (p.enTraslado) return { vence: false };

  if (p.pago === "PENDIENTE" && p.minutos >= MINUTOS_SIN_COMPROBANTE) {
    return {
      vence: true,
      motivo: `Venció sin comprobante: pasaron ${MINUTOS_SIN_COMPROBANTE} minutos y no subió la transferencia`,
    };
  }

  // Rechazado: el plazo se cuenta desde el rechazo. Contarlo desde el pedido le deja al socio los
  // segundos que sobren — o ninguno, si el club revisó sobre el final — y el pedido vence mientras sube otro.
  if (p.pago === "RECHAZADO") {
    const desde = p.minutosComprobante ?? p.minutos;
    if (desde >= MINUTOS_SIN_COMPROBANTE) {
      return {
        vence: true,
        motivo: `Venció sin comprobante: el club rechazó el anterior y pasaron ${MINUTOS_SIN_COMPROBANTE} minutos sin uno nuevo`,
      };
    }
  }

  if (p.minutos >= DIAS_SIN_RETIRAR * 24 * 60) {
    return { vence: true, motivo: `Venció sin retirarse: pasaron ${DIAS_SIN_RETIRAR} días` };
  }

  return { vence: false };
}
