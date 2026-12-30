import { PrismaClient } from "@prisma/client";
import { test, expect } from "../fixtures";
import { E2E_DATABASE_URL } from "../env";
import {
  changeLabel,
  communicationReceipt,
  communicationStatus,
  type CommunicationPreference,
} from "../../src/lib/coco/communications";

test("COCO muestra, conserva y cambia solo las comunicaciones de la cuenta verificada", async ({
  page,
  request,
  baseURL,
}) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127.0.0.1|localhost)$/);
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const expectedAccount = (await (await request.get("/api/portal/overview")).json()).member.id;
  const state = async (): Promise<CommunicationPreference> =>
    (
      await (
        await request.post("/api/portal/coco", {
          data: { topic: "avisos", expectedAccount },
        })
      ).json()
    ).communications;
  const url = "/api/portal/coco/avisos";
  const other = () =>
    db.consent.findMany({
      where: { memberId: expectedAccount, purpose: { not: "COMUNICACIONES" } },
      orderBy: { id: "asc" },
    });
  const before = await state(),
    untouched = await other();
  const data = { ...before, enabled: !before.enabled, expectedAccount, confirmed: true };
  const label = changeLabel(before.enabled);
  try {
    expect((await request.post(url, { data: { ...data, expectedAccount: "otra" } })).status()).toBe(403);
    expect((await request.post(url, { data: { ...data, confirmed: false } })).status()).toBe(400);
    expect((await request.post(url, { data: { ...data, expires: 1 } })).status()).toBe(409);
    expect((await request.post(url, { data: { ...data, offer: "x".repeat(43) } })).status()).toBe(409);
    expect((await request.post(url, { data, headers: { origin: "https://example.invalid" } })).status()).toBe(403);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/portal/coco");
    const input = page.getByLabel("Pregunta para Coco");
    await input.fill("¿Cómo cambio mi preferencia de comunicaciones?");
    await input.press("Enter");
    const turn = page.getByRole("log").locator(".cw-turn").last();
    await expect(turn).toContainText(communicationStatus(before.enabled));
    const click = async (name: string | RegExp) => turn.getByRole("button", { name, exact: true }).click();
    await click(label);
    await expect(turn).toContainText("¿Confirmás");
    await click("Cancelar");
    await expect(turn).toContainText("Sin cambios");
    expect((await state()).enabled).toBe(before.enabled);
    await click("Ver mis comunicaciones");
    await click(label);
    await click(/^Confirmar (des)?activación$/);
    await expect(turn).toContainText(communicationReceipt(!before.enabled));
    expect((await state()).enabled).toBe(!before.enabled);
    expect((await request.post(url, { data })).status()).toBe(409);
    await page.goto("/portal/coco?tema=avisos");
    await expect(turn).toContainText(communicationStatus(!before.enabled));
    await input.fill(changeLabel(!before.enabled));
    await input.press("Enter");
    await click(/^Confirmar (des)?activación$/);
    await expect(turn).toContainText(communicationReceipt(before.enabled));
    expect((await state()).enabled).toBe(before.enabled);
    expect((await request.post(url, { data })).status()).toBe(409);
    expect(await other()).toEqual(untouched);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await db.$disconnect();
  }
});
