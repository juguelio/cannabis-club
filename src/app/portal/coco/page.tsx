import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/auth";
import { canConsult, memberAnswer } from "@/lib/coco/member";
import { portalSearch, portalTarget, type PortalParams } from "@/lib/coco/portal";
import { WebAssistant } from "@/components/coco/web-assistant";

export const metadata = { title: "Coco · Mi portal" };
export const dynamic = "force-dynamic";

export default async function MemberCoco({ searchParams }: { searchParams: Promise<PortalParams> }) {
  const target = portalTarget(await searchParams);
  const search = portalSearch(target);
  const session = await getMemberSession();
  if (!session) redirect("/login" + search);
  if (session.mustChangePassword) redirect("/portal/clave" + search);
  if (!(await canConsult(session.memberId))) redirect("/portal");
  const initial = target && { target, answer: await memberAnswer(session.memberId, target.tema) };
  return <WebAssistant key={session.memberId + search} memberId={session.memberId} initial={initial} />;
}
