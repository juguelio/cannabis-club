"use client";

import { useId, useState } from "react";
import {
  Box,
  Boxes,
  CalendarDays,
  ChartColumnIncreasing,
  CheckCheck,
  ClipboardCheck,
  FileBadge,
  HandHeart,
  Heart,
  Hourglass,
  IdCard,
  Leaf,
  ListChecks,
  MapPinHouse,
  MessageCircleQuestion,
  Minus,
  Package,
  PackageOpen,
  Pencil,
  Plus,
  ReceiptText,
  Scale,
  Search,
  Sprout,
  Truck,
  UserRoundPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { InternalQuery, MemberQuery } from "@/lib/coco/web";
import "./mascot.css";

type Topic = InternalQuery["topic"] | MemberQuery["topic"];
export type CocoAction =
  | Topic
  | "reposo"
  | "saludo"
  | "lee"
  | "busca"
  | "ayuda"
  | "limpiar"
  | "sumar"
  | "quitar"
  | "revisar"
  | "listo"
  | "gracias";
type Pose =
  "idle" | "wave" | "read" | "seek" | "shrug" | "jump" | "dance" | "show" | "carry" | "step" | "nod" | "tick" | "count";
type Reaction = { pose: Pose; item?: LucideIcon; ink?: string; paper?: string };

// Cada respuesta tiene un gesto propio. El dibujo solo recibe el nombre de la acción.
const reactions: Record<CocoAction, Reaction> = {
  reposo: { pose: "idle" },
  saludo: { pose: "wave" },
  lee: { pose: "read", item: Pencil },
  busca: { pose: "seek", item: Search },
  ayuda: { pose: "shrug", item: MessageCircleQuestion, ink: "#72539a", paper: "#f4e6ff" },
  gracias: { pose: "dance", item: Heart, ink: "#c44060", paper: "#ffe2e6" },
  limpiar: { pose: "wave", item: Sprout },
  club: { pose: "wave", item: HandHeart },
  pedidos: { pose: "carry", item: Package, ink: "#8b4621", paper: "#ffe2a4" },
  pedido: { pose: "show", item: PackageOpen, ink: "#8b4621", paper: "#ffe2a4" },
  armar: { pose: "jump", item: Box, ink: "#8b4621", paper: "#ffe2a4" },
  cupo: { pose: "count", item: Scale },
  permiso: { pose: "show", item: FileBadge },
  cuenta: { pose: "count", item: Wallet, ink: "#934f10", paper: "#ffe380" },
  pagos: { pose: "nod", item: ReceiptText },
  turnos: { pose: "tick", item: CalendarDays, ink: "#7952aa", paper: "#f5ecff" },
  envios: { pose: "step", item: Truck, ink: "#265699", paper: "#d2f1ff" },
  stock: { pose: "dance", item: Leaf, ink: "#206739", paper: "#d8ff90" },
  datos: { pose: "read", item: MapPinHouse },
  socios: { pose: "wave", item: Users },
  altas: { pose: "jump", item: UserRoundPlus },
  resumen: { pose: "show", item: ChartColumnIncreasing },
  legajo: { pose: "read", item: IdCard },
  comprobantes: { pose: "count", item: ListChecks },
  vencimientos: { pose: "tick", item: Hourglass, ink: "#99461d", paper: "#ffda91" },
  lotes: { pose: "carry", item: Boxes },
  sumar: { pose: "jump", item: Plus },
  quitar: { pose: "nod", item: Minus },
  revisar: { pose: "show", item: ClipboardCheck },
  listo: { pose: "dance", item: CheckCheck },
};

export function useCocoMotion(first: CocoAction = "saludo") {
  const [motion, setMotion] = useState({ action: first, run: 0 });
  function play(action: CocoAction) {
    setMotion((m) => ({ action, run: m.run + 1 }));
  }
  return [motion, play] as const;
}

type ArtProps = { action?: CocoAction; run?: number };
export function CocoMascot({ action = "reposo", run = 0 }: ArtProps) {
  const id = useId();
  const paint = (part: string) => "url(#" + id + part + ")";
  const { pose, item: Item, ink = "#214f35", paper = "#fffae9" } = reactions[action];
  return (
    <svg
      className="coco-mascot"
      data-action={action}
      data-pose={pose}
      viewBox="0 0 144 153"
      aria-hidden="true"
      focusable="false"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <radialGradient id={id + "bud"} cx=".42" cy=".38" r=".67">
          <stop stopColor="#dff68a" />
          <stop offset=".52" stopColor="#afd95c" />
          <stop offset=".85" stopColor="#68ad4c" />
          <stop offset="1" stopColor="#328256" />
        </radialGradient>
        <linearGradient id={id + "leaf"} x2=".3" y2="1">
          <stop stopColor="#d6fa70" />
          <stop offset=".58" stopColor="#71bf43" />
          <stop offset="1" stopColor="#30834d" />
        </linearGradient>
        <linearGradient id={id + "shades"} x2=".2" y2="1">
          <stop stopColor="#843f98" />
          <stop offset=".42" stopColor="#d95994" />
          <stop offset="1" stopColor="#ffad70" />
        </linearGradient>
        <linearGradient id={id + "shoe"} x2="0" y2="1">
          <stop stopColor="#ffd76c" />
          <stop offset="1" stopColor="#ef843a" />
        </linearGradient>
      </defs>
      <ellipse fill="#102e21" opacity=".23" cx="72" cy="146" rx="43" ry="4" />
      <g key={action + run} strokeWidth="3.6" stroke="#173e2d" className="co-move">
        {[false, true].map((right) => (
          <g key={String(right)} transform={right ? "translate(144) scale(-1 1)" : undefined}>
            <g className={right ? "co-foot co-right" : "co-foot co-left"}>
              <path strokeWidth="10" d="M56 106Q53 118 53 130" />
              <path strokeWidth="4" d="M56 106Q53 118 53 130" stroke="#a6d655" />
              <g transform="translate(0 11)">
                <path fill={paint("shoe")} d="M46 118c-10-5-21 4-17 12q6 6 30 2c3-6-1-14-5-15Z" />
                <path d="M29 129q12 3 30 0v4q-18 4-30-1Z" strokeWidth="2.5" fill="#fff2ca" />
                <path d="m42 120-2 3m7-2-1 3" stroke="#fff6d2" strokeWidth="2.5" />
              </g>
            </g>
          </g>
        ))}
        <g className="co-breathe">
          <g className="co-bud">
            <path
              stroke="#fff9df"
              strokeWidth="8"
              fill="#519647"
              d="M72 9q11-7 13 9 11-8 11 8 17-2 11 16 14 3 8 18 10 12-1 20 6 13-7 17-4 16-22 14-10 12-25 2-19 5-24-12-17-4-11-20-12-6-2-22-4-11 7-17-4-14 12-15Q41 13 57 18 61 2 72 9Z"
            />
            <path
              fill={paint("bud")}
              d="M72 9q11-7 13 9 11-8 11 8 17-2 11 16 14 3 8 18 10 12-1 20 6 13-7 17-4 16-22 14-10 12-25 2-19 5-24-12-17-4-11-20-12-6-2-22-4-11 7-17-4-14 12-15Q41 13 57 18 61 2 72 9Z"
            />
            <g className="co-crown" fill={paint("leaf")} stroke="#276533" strokeWidth="2.8">
              <path d="M69 39Q53 31 55 13l6 2L68 3q6 3 7 13l6-5q4 15-12 28Z" />
              <path d="M55 48q-23 6-28-8l6-2q-6-8-8-17l18 7-2-8q17 9 14 28Z" />
              <path d="M86 45q1-13 15-23l-1 7 15-10-5 17 6 1q-9 12-30 8Z" />
              <path fill={paint("bud")} d="M42 47q-5-10 8-12-1-11 12-8 6-9 15 1 17-8 18 8 11-1 9 12" />
              <path d="M66 50q-12-6-11-18l6 3 6-13q10 8 9 14l7-5q-4 15-17 19Z" />
              <path d="M66 47v-9m-19 5-8-9m56 6 9-9" strokeWidth="2.4" fill="none" />
            </g>
            <g stroke="#ae5620" strokeWidth="4.8">
              <path d="M42 38q3-8 9-6 12 3 8-12M83 35q8-1 5-11-1-6 5-10M104 52q10-3 8-11M27 53q0-7 6-6" />
              <path
                stroke="#ffb337"
                strokeWidth="2.6"
                d="M42 38q3-8 9-6 12 3 8-12M83 35q8-1 5-11-1-6 5-10M104 52q10-3 8-11M27 53q0-7 6-6"
              />
            </g>
            <g fill="#ffefa6" stroke="none">
              <circle cx="48" cy="42" r="3" />
              <circle cx="76" cy="18" r="2.3" />
              <circle cx="96" cy="46" r="2.7" />
              <circle cx="81" cy="41" r="2.4" />
              <circle cx="38" cy="48" r="2" />
              <circle cx="57" cy="47" r="2" />
              <circle cx="46" cy="102" r="2.3" />
              <circle cx="97" cy="101" r="2.4" />
            </g>
            <ellipse cx="72" cy="94" rx="27" ry="15" fill="#daf483" opacity=".66" stroke="none" />
            <g fill="#f68b68" stroke="none">
              <ellipse cx="40" cy="90" rx="9" ry="5" />
              <ellipse cx="104" cy="90" rx="9" ry="5" />
            </g>
            <g className="co-glasses" stroke="#422937" strokeWidth="4">
              <path d="m22 62 9 6m81 0 10-6M66 68q6-6 12 0" />
              {[49, 95].map((cx) => (
                <g key={cx} transform={"translate(" + cx + " 69)"}>
                  <circle r="21.5" fill="#ffca52" />
                  <circle r="17.7" fill={paint("shades")} strokeWidth="2.2" />
                  <path d="M-14-9q5-8 14-7l-15 15Z" stroke="none" fill="#fff" opacity=".48" />
                  <g className="co-eye" fill="#2d1e39" stroke="none">
                    <ellipse cy="2.5" rx="7.5" ry="10" />
                    <circle cx="-2" cy="-1.5" r="3.1" fill="#fff" />
                    <circle cx="2.8" cy="6" r="1.5" fill="#ffc4e6" />
                  </g>
                  <path d="M-10 13q5 3 10 3" stroke="#ffd5be" strokeWidth="1.9" />
                </g>
              ))}
            </g>
            <g className="co-smile">
              {pose === "shrug" ? (
                <path d="M65 98q8-7 14 0" strokeWidth="3.8" />
              ) : (
                <>
                  <path d="M59 91Q72 96 85 91q-2 13-13 13T59 91Z" fill="#572735" stroke="#40232a" strokeWidth="3" />
                  <path d="M65 100q6-7 14 0-7 6-14 0" stroke="none" fill="#ff8f93" />
                </>
              )}
            </g>
          </g>
          <g className="co-arm-l">
            <path d="M39 96Q19 111 15 82" strokeWidth="9" />
            <path d="M39 96Q19 111 15 82" stroke="#83c246" strokeWidth="3.5" />
            <path fill="#fff7da" d="M9 84Q3 82 3 73q1-4 5-2c-3-9 4-11 6-3q2-11 6-5 1 2-1 10 6-5 7-1 1 7-8 13Z" />
            <path fill="#fbc954" d="m9 83 9-3q4 0 4 5L11 89q-4-2-2-6Z" strokeWidth="2.7" />
          </g>
          <g transform={Item ? "translate(7 -2)" : undefined}>
            <g className="co-arm-r">
              <path d="M100 97q17 12 26-8" strokeWidth="9" />
              <path d="M100 97q17 12 26-8" stroke="#83c246" strokeWidth="3.5" />
              {Item && (
                <g className="co-token">
                  <rect x="111" y="41" width="41" height="41" rx="13" fill={paper} stroke={ink} strokeWidth="3" />
                  <g transform="translate(118 48)" color={ink}>
                    <Item size={27} strokeWidth={2.5} fill={action === "gracias" ? "#fa6c82" : "none"} />
                  </g>
                </g>
              )}
              <path fill="#fff7da" d="M119 89q-8-8-3-12 3-1 6 4 0-9 5-8 2 0 2 5 7-5 8 0 5 3-2 10-6 7-16 1Z" />
              <path d="m115 91 5-5q5 1 8 6l-5 6q-6-1-8-7Z" fill="#fbc954" strokeWidth="2.5" />
            </g>
          </g>
        </g>
        {action === "gracias" && (
          <g fill="#ff748b" stroke="#fff3de" strokeWidth="2.1">
            <path className="co-heart" d="M13 40C-8 25 10 19 13 28c6-11 20-1 0 12Z" />
            <path className="co-heart co-heart-b" d="M136 31c-22-17-4-23 0-14 7-11 22 0 0 14Z" />
          </g>
        )}
        <g fill="#fff0a0" stroke="#744329" strokeWidth="1.3" className="co-stars">
          <path d="M18 37q0 9 8 10-8 1-8 10-1-9-8-10 7-1 8-10Z" />
          <path d="M115 4q0 7 7 8-7 1-7 8-1-7-7-8 6-1 7-8Z" />
        </g>
      </g>
    </svg>
  );
}
