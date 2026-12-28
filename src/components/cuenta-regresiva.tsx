"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Cuenta regresiva para subir el comprobante, con refresco al vencer.
 *
 * El plazo es del servidor (`createdAt` + los minutos sin comprobante) y una pestaña abierta no se entera
 * sola: el 28/12 la socia del legajo 13 pagó a las 11:19 y a las 11:26 seguía viendo el formulario de un
 * pedido que había vencido a las 11:13. Al llegar a cero se refresca la pantalla y el pedido aparece como
 * vencido, con la opción de subir el comprobante tardío si ya transfirió.
 */
export function CuentaRegresiva({ vence, className = "chip chip-warn" }: { vence: number; className?: string }) {
  const router = useRouter();
  // Se arranca en null para no pintar un número distinto en el servidor y en el cliente (hidratación).
  const [restante, setRestante] = useState<number | null>(null);

  useEffect(() => {
    let id = 0;
    const tick = () => {
      const ms = vence - Date.now();
      setRestante(Math.max(0, ms));
      if (ms <= 0) {
        window.clearInterval(id);
        router.refresh();
      }
    };
    id = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(id);
  }, [vence, router]);

  if (restante == null) return null;
  if (restante <= 0) return <span className={className}>Venció el plazo</span>;
  const total = Math.ceil(restante / 1000);
  const mm = Math.floor(total / 60);
  const ss = String(total % 60).padStart(2, "0");
  return (
    <span className={className} role="timer" aria-live="off">
      Quedan {mm}:{ss} para subir el comprobante
    </span>
  );
}
