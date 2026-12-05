import { PrismaClient } from "@prisma/client";
import { expect, test } from "../fixtures";
import { BASE_URL, E2E_DATABASE_URL } from "../env";
import { crearPedido, login, PNG_1X1 } from "../helpers";

/**
 * El tablero de pedidos es donde el club decide: si el comprobante está, se aprueba y el pedido pasa a
 * preparar. El pedido se arma como lo arma el socio —desde el portal, en su propio navegador— y después
 * se mira desde el club. Nada de llamar endpoints a mano: si el socio no puede pedir, este test lo dice.
 */
test.describe("tablero de pedidos", () => {
  test("lista los pedidos con su modalidad y su comprobante", async ({ page }) => {
    await page.goto("/pedidos");
    await expect(page.locator("body")).toContainText("Pérez, Julián");
    await expect(page.locator("body")).toContainText(/Retiro en el club/);
    await expect(page.locator("body")).toContainText(/sin comprobante/i);
  });

  test("en celular se abre un pedido desde el listado sin desplazamiento horizontal", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/pedidos");
    const grupo = page.getByRole("region", { name: /Falta pago/ });
    const fila = grupo.getByRole("listitem").getByRole("button", { name: /Pérez, Julián/ }).first();
    await expect(fila).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await fila.click();
    await expect(page.getByRole("complementary", { name: /Pedido de Pérez, Julián/ })).toBeVisible();
  });

  test("los filtros separan retiros de envíos", async ({ page }) => {
    await page.goto("/pedidos");
    const todos = page.getByRole("button", { name: /^Todos/ });
    await expect(todos).toBeVisible();
    await todos.click();

    await page.getByRole("button", { name: /^Envíos/ }).click();
    await expect(page.locator("body")).not.toContainText("Pérez, Julián");
  });

  test("un pedido sin comprobante no se puede preparar", async ({ page }) => {
    await page.goto("/pedidos");
    await page.getByRole("button", { name: /Pérez, Julián/ }).first().click();

    await expect(page.locator("body")).toContainText(/todavía no subió el comprobante/i);
    await expect(page.getByRole("button", { name: /Aprobar y pasar a preparar/ })).toHaveCount(0);
  });

  test("el socio pide y sube el comprobante; el club lo aprueba", async ({ page, browser }) => {
    // 1) El socio hace su pedido en el portal, como en la vida real.
    // Los contextos del fixture heredan la sesión del proyecto: acá se pide uno limpio de verdad.
    const contexto = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } });
    const portal = await contexto.newPage();
    await login(portal, "socio");

    await portal.goto("/portal", { waitUntil: "networkidle" });
    const pedido = await crearPedido(portal);
    await portal.goto(`/portal/pedido/pago/${pedido}`, { waitUntil: "networkidle" });
    await portal.locator("input[type=file]").last().setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    await portal.getByRole("button", { name: /Subir comprobante/ }).click();
    await expect(portal).toHaveURL(/\/portal\/pedido\/listo\//, { timeout: 20_000 });
    await contexto.close();

    // 2) El club lo ve en el tablero ya en revisión y lo aprueba.
    await page.goto("/pedidos");
    // La fila con comprobante muestra el monto; la que no lo tiene dice «sin comprobante».
    await page.getByRole("button", { name: /Gómez, María/ }).filter({ hasText: /\$/ }).first().click();
    await expect(page.locator("body")).toContainText(/En revisión/);

    const aprobar = page.getByRole("button", { name: /Aprobar y pasar a preparar/ });
    await expect(aprobar).toBeVisible();
    await aprobar.click();

    await expect(page.locator("body")).toContainText(/Comprobante aprobado|aprobado/i, { timeout: 20_000 });
  });

  test("el comprobante se puede abrir para mirarlo, y queda auditado", async ({ page }) => {
    await page.goto("/pedidos");
    // La fila con comprobante muestra el monto; la que no lo tiene dice «sin comprobante».
    await page.getByRole("button", { name: /Gómez, María/ }).filter({ hasText: /\$/ }).first().click();

    const ver = page.getByRole("link", { name: /Ver el comprobante/ });
    await expect(ver).toBeVisible();
    await expect(page.locator("body")).toContainText(/Cada apertura queda auditada/i);
  });

  test("el tablero avisa los comprobantes que esperan revisión y abre el primero", async ({ page }) => {
    // Un comprobante sin decidir retiene los gramos del pedido: el aviso tiene que existir antes de
    // abrir ningún pedido, o el club cree que ese stock está libre.
    const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
    const cuenta = await db.user.findFirstOrThrow({ where: { email: "maria@club.test" }, select: { memberId: true } });
    const pedido = await db.pickupRequest.create({
      data: { memberId: cuenta.memberId!, grams: 10, status: "SOLICITADA", deliveryMode: "RETIRO" },
    });
    await db.paymentProof.create({
      data: {
        pickupId: pedido.id,
        mime: "image/png",
        size: PNG_1X1.length,
        sha256: "e2e-comprobante-en-revision",
        iv: Buffer.alloc(12),
        tag: Buffer.alloc(16),
        data: Buffer.alloc(8),
      },
    });

    try {
      await page.goto("/pedidos");
      const aviso = page.locator(".note-warn");
      await expect(aviso).toContainText(/comprobante[s]? esperan? revisión/);
      await expect(aviso).toContainText(/g retenidos/);

      await aviso.getByRole("link", { name: /Revisar el primero/ }).click();
      await expect(page).toHaveURL(/\/pedidos\?revisar=/);
      await expect(page.getByRole("complementary")).toBeVisible();
    } finally {
      await db.pickupRequest.delete({ where: { id: pedido.id } }).catch(() => undefined);
      await db.$disconnect();
    }
  });
});
