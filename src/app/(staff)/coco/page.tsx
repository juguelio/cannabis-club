import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getBrandView } from "@/lib/brand-db";
import { CocoInbox } from "@/components/coco/inbox";
import "./coco.css";

export default async function CocoPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN" && user.role !== "OPERADOR") redirect("/");
  const club = await getBrandView();
  return <CocoInbox number={club.brand.contacto.whatsapp} operator={user.role === "OPERADOR"} />;
}
