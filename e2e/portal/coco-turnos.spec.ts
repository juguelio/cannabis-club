import { PrismaClient } from "@prisma/client";
import { test, expect } from "../fixtures";
import { E2E_DATABASE_URL, estadoPath } from "../env";
import { dayKeyOf, addDaysKey, slotInstant } from "../../src/lib/appointments";
import { visitDate, visitHour, type VisitWeek } from "../../src/lib/coco/visits";

test("Coco ofrece días de la agenda y reserva para el socio autenticado solo al confirmar", async ({
  browser,
  request,
  page,
  baseURL,
}) => {
  expect(new URL(baseURL!).hostname).toMatch(/^(127.0.0.1|localhost)$/);
  const admin = await browser.newContext({ storageState: estadoPath("admin") });
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const me = (await (await request.get("/api/portal/overview")).json()).member;
  const expectedAccount = me.id;
  const url = "/api/portal/coco/turnos";
  const agenda = async () =>
    await (await request.post("/api/portal/coco", { data: { topic: "turnos", expectedAccount } })).json();
  const since = new Date();
  const count = () => db.pickupRequest.count({ where: { memberId: me.id } });
  const orders = await count();
  try {
    const { week }: { week: VisitWeek } = await agenda();
    expect(week.days).toHaveLength(7);
    const open = week.days.find((d) => d.slots.length >= 2 && d.date > dayKeyOf(new Date()))!;
    const date = open.date,
      startMin = open.slots[0];
    const reserve = { date, startMin, expectedAccount, confirmed: true };
    for (const data of [
      { ...reserve, confirmed: false },
      { ...reserve, startMin: 3.5 },
      { ...reserve, date: "2027-02-31" },
      { ...reserve, memberId: me.id },
    ]) {
      expect((await request.post(url, { data })).status()).toBe(400);
    }
    expect((await request.post(url, { data: { ...reserve, expectedAccount: "otra" } })).status()).toBe(403);
    expect((await request.post(url, { data: reserve, headers: { origin: "https://ejemplo.invalid" } })).status()).toBe(
      403,
    );
    expect((await request.post(url, { data: { ...reserve, date: addDaysKey(week.days[0].date, 7) } })).status()).toBe(
      422,
    );
    const own = () =>
      db.appointment.count({
        where: { memberId: me.id, scheduledAt: slotInstant(date, startMin), status: { not: "CANCELADO" } },
      });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/portal");
    await page.getByRole("button", { name: "Hablar con Coco" }).click();
    const panel = page.getByRole("dialog", { name: "Coco", exact: true });
    const input = panel.getByLabel("Pregunta para Coco");
    await input.fill("¿Puedo pasar por la sede el " + visitDate(date) + "?");
    await input.press("Enter");
    await expect(panel.getByLabel("Día de visita")).toHaveValue(date);
    await panel.getByRole("button", { name: visitHour(startMin), exact: true }).click();
    const button = panel.getByRole("button", {
      name: "Reservar el " + visitDate(date) + " a las " + visitHour(startMin),
    });
    await expect(button).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await expect(button).toBeInViewport({ ratio: 0.98 });

    expect(await own()).toBe(0);
    await button.click();
    await expect(panel.getByRole("log")).toContainText("Reservé tu turno");
    await expect(panel.getByRole("log")).toContainText("Pendiente de confirmación del Club");
    expect(await own()).toBe(1);
    const board = await (await admin.request.get("/api/appointments?date=" + date)).json();
    expect(board.appointments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          memberId: me.id,
          label: visitHour(startMin),
          status: "PENDIENTE",
          channel: "WEB",
          pickupId: null,
        }),
      ]),
    );
    const existing = await request.post(url, { data: reserve });
    expect(await existing.json()).toMatchObject({ existing: true });
    expect((await request.post(url, { data: { ...reserve, startMin: open.slots[1] } })).status()).toBe(409);
    await page.goto("/portal/coco?tema=turnos");
    await expect(page.getByRole("log")).toContainText(visitHour(startMin));
    const after = await agenda();
    expect(after.week.days.find((d: { date: string }) => d.date === date)).toMatchObject({
      state: "mine",
      slots: [],
      mine: { time: visitHour(startMin) },
    });
    expect(await count()).toBe(orders);
    expect(await own()).toBe(1);
  } finally {
    await db.appointment.deleteMany({
      where: {
        memberId: me.id,
        createdAt: { gte: since },
        channel: "WEB",
        notes: "Visita a la sede reservada con Coco",
      },
    });
    await db.$disconnect();
    await admin.close();
  }
});
