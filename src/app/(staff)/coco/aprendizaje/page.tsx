import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getSession } from "@/lib/auth";
import { QualityBoard } from "@/components/coco/quality-board";
import "../coco.css";

export const metadata = { title: "COCO · Centro de aprendizaje" };
export const dynamic = "force-dynamic";
export default async function CocoQuality() {
  const user = await getSession();
  if (user?.role !== "ADMIN") redirect("/coco");
  return (
    <div className="cc">
      <Link href="/coco" className="cc-link">
        <ArrowLeft size={16} />
        Volver a COCO
      </Link>
      <h1 className="page-title">Centro de aprendizaje</h1>
      <QualityBoard />
    </div>
  );
}
