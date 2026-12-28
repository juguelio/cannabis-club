"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock } from "lucide-react";
import { MINUTOS_SIN_COMPROBANTE } from "@/lib/pedido-vencimiento";

const hora = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires",
});

/** Un solo refresco por pantalla, aunque el pedido tenga varios paquetes o esté filtrado. */
export function useActualizarAlVencer(vence: number | null, ahoraServidor: number, alVencer?: () => void) {
  const router = useRouter();
  // El reloj pertenece a la pantalla. Mostrar otra vez una fila al cambiar el filtro
  // no debe reiniciar el plazo, ni siquiera si el celular tiene mal la hora.
  const reloj = useMemo(() => {
    let inicio: number | undefined;
    return {
      ahoraServidor,
      ahora() {
        const fecha = Date.now();
        inicio ??= fecha;
        return ahoraServidor + (fecha - inicio);
      },
    };
  }, [ahoraServidor]);
  useEffect(() => {
    if (vence == null) return;
    const plazo = vence;
    let timer: number;
    function revisar() {
      window.clearTimeout(timer);
      const restante = plazo - reloj.ahora();
      if (restante > 0) {
        timer = window.setTimeout(revisar, restante + 100);
        return;
      }
      alVencer?.();
      router.refresh();
      // Si perdió la conexión justo al vencer, volver a pedir el estado.
      timer = window.setTimeout(revisar, 15_000);
    }
    revisar();
    document.addEventListener("visibilitychange", revisar);
    window.addEventListener("online", revisar);
    window.addEventListener("pageshow", revisar);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", revisar);
      window.removeEventListener("online", revisar);
      window.removeEventListener("pageshow", revisar);
    };
  }, [vence, reloj, router, alVencer]);
  return reloj;
}

export function CuentaRegresiva({ vence, reloj }: { vence: number; reloj: ReturnType<typeof useActualizarAlVencer> }) {
  const [ahora, setAhora] = useState(reloj.ahoraServidor);
  useEffect(() => {
    function actualizar() {
      window.clearTimeout(timer);
      const tiempo = reloj.ahora();
      setAhora(tiempo);
      if (tiempo < vence) timer = window.setTimeout(actualizar, Math.min(1000, vence - tiempo));
    }
    let timer = window.setTimeout(actualizar, 0);
    document.addEventListener("visibilitychange", actualizar);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", actualizar);
    };
  }, [reloj, vence]);

  const segundos = Math.max(0, Math.ceil((vence - ahora) / 1000));
  const texto = [Math.floor(segundos / 60), segundos % 60].map((n) => String(n).padStart(2, "0")).join(":");
  return (
    <div className="plazo-comprobante" data-urgente={segundos <= 120}>
      <Clock size={17} aria-hidden />
      <b>{segundos ? "Tiempo para subir el comprobante" : "Terminó el plazo. Estamos revisando tu reserva."}</b>
      <strong className="tnum" role="timer" aria-label="Tiempo restante">{texto}</strong>
      <small>{segundos
        ? `Subí el comprobante antes de las ${hora.format(vence)} (hora argentina). A los ${MINUTOS_SIN_COMPROBANTE} minutos se libera la reserva.`
        : "No vuelvas a transferir."}</small>
    </div>
  );
}
