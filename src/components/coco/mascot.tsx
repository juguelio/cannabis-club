import { useId } from "react";
import {
  Bell,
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
import { isClubTopic, type ClubTopic } from "@/lib/coco/rules";
import * as poses from "./poses";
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
type Reaction = { pose: keyof typeof poses; item?: LucideIcon; ink?: string; paper?: string };

// Cada respuesta tiene un gesto propio. El dibujo solo recibe el nombre de la acción.
const reactions: Record<Exclude<CocoAction, ClubTopic>, Reaction> = {
  reposo: { pose: "idle" },
  saludo: { pose: "hello" },
  lee: { pose: "read", item: Pencil },
  busca: { pose: "seek", item: Search },
  ayuda: { pose: "shrug", item: MessageCircleQuestion, ink: "#72539a", paper: "#f4e6ff" },
  gracias: { pose: "dance", item: Heart, ink: "#c44060", paper: "#ffe2e6" },
  limpiar: { pose: "wave", item: Sprout },
  club: { pose: "wave", item: HandHeart },
  pedidos: { pose: "carry", item: Package, ink: "#8b4621", paper: "#ffe2a4" },
  historial: { pose: "read", item: Package, ink: "#8b4621", paper: "#ffe2a4" },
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
  avisos: { pose: "show", item: Bell },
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

// Cada tira contiene seis fotogramas del gesto y un séptimo para el parpadeo.
// El primero también es la versión estática para quienes reducen el movimiento.
const frame = 156;

type ArtProps = { action?: CocoAction; run?: number };
export function CocoMascot({ action = "reposo", run = 0 }: ArtProps) {
  const id = useId();
  const { pose, item: Item, ink = "#214f35", paper = "#fffae9" } = reactions[isClubTopic(action) ? "club" : action];
  return (
    <svg
      className="coco-mascot"
      data-action={action}
      data-pose={pose}
      viewBox="0 0 144 153"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <clipPath id={id + "frame"}>
          <rect width={frame} height={frame} />
        </clipPath>
        <radialGradient id={id + "shadow"}>
          <stop stopColor="#122d20" stopOpacity=".34" />
          <stop offset="1" stopColor="#122d20" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + "gloss"} x2=".2" y2="1">
          <stop stopColor="#fff" stopOpacity=".85" />
          <stop offset=".65" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor={ink} stopOpacity=".12" />
        </linearGradient>
        <linearGradient id={id + "gold"} x2=".35" y2="1">
          <stop stopColor="#fff9b8" />
          <stop offset=".5" stopColor="#ffc548" />
          <stop offset="1" stopColor="#fa8025" />
        </linearGradient>
      </defs>
      <ellipse cx="70" cy="145" rx="61" ry="8" fill={`url(#${id}shadow)`} />
      <g key={action + run} className="co-move">
        <g transform={Item ? "translate(-11 -1)" : "translate(-6 -1)"}>
          <g clipPath={`url(#${id}frame)`}>
            <image className="co-frames" href={poses[pose].src} width={frame * 7} height={frame} />
          </g>
        </g>
        {Item && (
          <g transform="translate(115 34)">
            <g className="co-token">
              <rect y="2.5" width="40" height="40" rx="13" fill={ink} />
              <rect width="40" height="40" rx="13" fill={paper} />
              <rect width="40" height="40" rx="13" fill={`url(#${id}gloss)`} stroke={ink} strokeWidth="1.8" />
              <g transform="translate(6.5 6.5)" color={ink}>
                <Item size={27} strokeWidth={2.5} fill={action === "gracias" ? "#fa6c82" : "none"} />
              </g>
            </g>
          </g>
        )}
        {action === "gracias" ? (
          <g fill="#ff617b" stroke="#fff0db" strokeWidth="1.6">
            <path className="co-heart" d="M11 33C-11 17 6 11 11 20c5-11 21-3 0 13Z" />
            <path className="co-heart co-heart-b" d="M133 26c-19-14-3-22 0-13 5-10 19 0 0 13Z" />
          </g>
        ) : (
          <g className="co-stars" fill={`url(#${id}gold)`}>
            <path d="M10 17q1 10 9 11-8 1-9 11-1-10-9-11 8-1 9-11Z" />
            <path d="M132 6q1 8 7 9-6 1-7 9-1-8-7-9 6-1 7-9Z" />
          </g>
        )}
      </g>
    </svg>
  );
}
