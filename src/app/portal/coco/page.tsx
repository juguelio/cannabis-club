import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/auth";
import { canConsult, memberAnswer } from "@/lib/coco/member";
import { WebAssistant } from "@/components/coco/web-assistant";

export const metadata = { title: "Coco · Mi portal" };
export const dynamic = "force-dynamic";

export default async function MemberCoco({ searchParams }: { searchParams: Promise<{ preparar?: string }> }) {
  const session = await getMemberSession();
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/portal/clave");
  if (!(await canConsult(session.memberId))) redirect("/portal");
  // Desde la mascota se abre únicamente la preparación. No se reciben artículos,
  // identificadores de cuenta ni confirmaciones por la URL.
  const start = (await searchParams).preparar === "1";
  const initialOrder = start ? await memberAnswer(session.memberId, "armar") : undefined;
  return (
    <WebAssistant key={session.memberId + String(start)} memberId={session.memberId} initialOrder={initialOrder} />
  );
}
