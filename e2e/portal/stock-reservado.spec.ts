import { Prisma, PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { E2E_DATABASE_URL } from "../env";

test("el catálogo descuenta las reservas y muestra cero cuando se agota el saldo global", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const pedidos: string[] = [];
  const where = { id: "singleton" };
  const { marca } = await db.club.findUniqueOrThrow({ where, select: { marca: true } });
  try {
    await db.club.update({ where, data: { marca: { sitio: { publico: true } } } });
    const member = await db.member.findUniqueOrThrow({ where: { legajo: 1 } });
    const cepa = await db.strain.findFirstOrThrow({ where: { name: "Lemon Haze" } });
    const tarjeta = page.locator(".vcard").filter({ has: page.getByText(cepa.name, { exact: true }) });
    await page.goto("/sitio");
    const saldo = async () => Number((await tarjeta.locator(".vcard-stock").innerText()).split(" g")[0].replace(/\./g, "").replace(",", "."));
    const antes = await saldo();
    expect(antes).toBeGreaterThan(5);
    const parcial = await db.pickupRequest.create({ data: {
      memberId: member.id, grams: 5, items: { create: { strainId: cepa.id, strainName: cepa.name, grams: 5 } },
    } });
    pedidos.push(parcial.id);
    await page.reload();
    expect(await saldo()).toBe(antes - 5);

    // Un pedido histórico sin detalle también ocupa el saldo que usa el basket.
    const agotado = await db.pickupRequest.create({ data: { memberId: member.id, grams: 99999 } });
    pedidos.push(agotado.id);
    await page.reload();
    expect(await saldo()).toBe(0);
    await page.goto("/portal");
    await expect(page.getByText(cepa.name + " · 0 g disponibles para reservar", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Agregar 5 gramos de " + cepa.name })).toHaveCount(0);
    await db.pickupRequest.updateMany({ where: { id: { in: pedidos } }, data: { status: "CANCELADA" } });
    await page.goto("/sitio");
    expect(await saldo()).toBe(antes);
  } finally {
    await db.club.update({ where, data: { marca: (marca as Prisma.InputJsonValue) ?? Prisma.DbNull } });
    await db.pickupRequest.updateMany({ where: { id: { in: pedidos } }, data: { status: "CANCELADA" } });
    await db.$disconnect();
  }
});
