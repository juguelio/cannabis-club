import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { WebAssistant } from "@/components/coco/web-assistant";

export const metadata = { title: "COCO · Consultas internas" };
export const dynamic = "force-dynamic";

export default async function StaffCoco() {
  const user = await getSession();
  if (!user || user.role !== "ADMIN") redirect("/coco");
  return <WebAssistant admin key={user.id} />;
}
