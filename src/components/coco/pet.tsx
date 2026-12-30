"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Maximize2, Minimize2, Minus } from "lucide-react";
import { seguimientoReprocann } from "@/lib/coco/knowledge";
import { CocoMascot, type CocoAction } from "./mascot";
import { useCocoMotion } from "./use-coco-motion";
import "./pet.css";

// El asistente y sus consultas se cargan recién al tocar a Coco.
const Chat = dynamic(() => import("./web-assistant").then((m) => m.WebAssistant), {
  loading: () => (
    <p role="status" className="cp-loading">
      Abriendo las consultas…
    </p>
  ),
});
type Access = { mode: "member"; memberId: string } | { mode: "admin" | "guide" | "inbox" };

function arrival(path: string): CocoAction {
  if (path.startsWith("/portal/pedido/listo/")) return "listo";
  if (path.startsWith("/portal/pedido/pago/")) return "pagos";
  if (path.startsWith("/pedidos/")) return "pedido";
  const sections: Record<string, CocoAction> = {
    "/portal/datos": "datos",
    "/portal/envios": "envios",
    "/portal/reprocann": "permiso",
    "/portal/basket": "armar",
    "/portal/pedido": "revisar",
    "/socios": "socios",
    "/stock": "stock",
    "/pedidos": "pedidos",
    "/turnos": "turnos",
    "/calendario": "turnos",
    "/aportes": "comprobantes",
  };
  return sections[path] ?? "saludo";
}

export function CocoPet(access: Access) {
  const path = usePathname();
  if (
    path === "/portal/clave" ||
    path === "/portal/coco" ||
    path === "/coco/consultas" ||
    path === "/coco/aprendizaje" ||
    (path === "/coco" && access.mode === "inbox")
  )
    return null;
  // Al cambiar de página se descartan el texto y las consultas. Al minimizar se conservan.
  return <PetWindow key={path} access={access} path={path} />;
}

function PetWindow({ access, path }: { access: Access; path: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [motion, play] = useCocoMotion();
  const { mode } = access;

  useEffect(() => {
    const viewport = window.visualViewport;
    const panel = dialog.current;
    if (!open || !viewport || !panel) return;
    function resize() {
      if (!viewport || !panel) return;
      // El teclado en pantalla no siempre modifica las unidades dvh.
      panel.style.setProperty("--cp-available", viewport.height + "px");
      panel.style.setProperty(
        "--cp-keyboard",
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px",
      );
    }
    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
    };
  }, [open]);

  const face = (
    <>
      <CocoMascot action={arrival(path)} />
      <span aria-hidden="true">Coco</span>
    </>
  );
  return (
    <div className="cp-pet no-print" data-team={mode === "admin" || mode === "inbox"} data-inbox={path === "/coco"}>
      {mode === "inbox" ? (
        <Link
          className="cp-launch"
          href="/coco"
          prefetch={false}
          aria-label="Abrir la bandeja de Coco"
          title="Ir a la bandeja de Coco"
        >
          {face}
        </Link>
      ) : (
        <>
          <button
            type="button"
            className="cp-launch"
            aria-label="Hablar con Coco"
            title="Hablar con Coco"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              setLoaded(true);
              play("saludo");
              dialog.current?.showModal();
              setOpen(true);
            }}
          >
            {face}
          </button>
          <dialog
            ref={dialog}
            id={panelId}
            aria-label="Coco"
            className="cp-window"
            data-expanded={expanded}
            onClose={() => setOpen(false)}
            onClick={(event) => {
              if (
                event.target === event.currentTarget ||
                (event.target instanceof Element && event.target.closest("a[href]"))
              )
                dialog.current?.close();
            }}
          >
            <div className="cp-inner">
              <header className="cp-head">
                {open && <CocoMascot {...motion} />}
                <div>
                  <strong>Coco</strong>
                  <span>
                    {mode === "admin"
                      ? "Consultas internas · ADMIN"
                      : mode === "member"
                        ? "Tu asistente del Club"
                        : "Guía del socio"}
                  </span>
                </div>
                {mode !== "guide" && (
                  <button
                    type="button"
                    aria-label={expanded ? "Reducir ventana" : "Ampliar ventana"}
                    onClick={() => setExpanded((v) => !v)}
                  >
                    {expanded ? <Minimize2 /> : <Maximize2 />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Minimizar a Coco"
                  title="Minimizar"
                  onClick={() => dialog.current?.close()}
                >
                  <Minus />
                </button>
              </header>
              {loaded &&
                (mode === "guide" ? (
                  <div className="cp-guide">
                    <strong>¡Hola! Soy Coco.</strong>
                    <p>Cuando el Club valide tu legajo, vas a poder consultar tu cuenta desde acá.</p>
                    <p>{seguimientoReprocann.text}</p>
                    <a className="btn" href={seguimientoReprocann.url} target="_blank" rel="noopener noreferrer">
                      Consultar mi REPROCANN <ArrowUpRight size={16} />
                    </a>
                    <Link className="btn" href="/portal/reprocann">
                      Guía de REPROCANN <ArrowUpRight size={16} />
                    </Link>
                  </div>
                ) : access.mode === "member" ? (
                  <Chat floating onMotion={play} memberId={access.memberId} />
                ) : (
                  <Chat floating onMotion={play} admin />
                ))}
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}
