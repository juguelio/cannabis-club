import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/auth";
import { canConsult } from "@/lib/coco/member";
import { WebAssistant } from "@/components/coco/web-assistant";

export const metadata = { title: "Coco · Mi portal" };
export const dynamic = "force-dynamic";

export default async function MemberCoco() {
  const session = await getMemberSession();
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/portal/clave");
  if (!(await canConsult(session.memberId))) redirect("/portal");
  return <WebAssistant key={session.memberId} memberId={session.memberId} />;
}
