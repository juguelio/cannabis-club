import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getBrandView } from "@/lib/brand-db";
import { CocoInbox } from "@/components/coco/inbox";
import "../coco.css";

export const metadata = { title: "COCO · Centro de aprendizaje" };
export const dynamic = "force-dynamic";
export default async function CocoQuality() {
  const user = await getSession();
  if (user?.role !== "ADMIN") redirect("/coco");
  const club = await getBrandView();
  return <CocoInbox number={club.brand.contacto.whatsapp} operator={false} startLearning/>;
}
