import { test, expect } from "@playwright/test";
import { estadoPath } from "../env";

test("administración toma un chat interno y lo devuelve sin enviar a WhatsApp", async ({ page }) => {
  test.skip(!process.env.COCO_E2E, "La prueba completa requiere el servicio aislado de COCO.");
  await page.goto("/coco");
  await expect(page.getByRole("link", { name: "COCO", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Prueba", exact: true }).click();
  await page.getByLabel("Consulta de prueba").fill("¿Qué días abren?");
  await page.getByRole("button", { name: "Simular mensaje" }).click();
  await page.getByRole("button", { name: "Coco activo · Borradores" }).click();
  await expect(page.getByRole("button", { name: "Coco en pausa" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Preparar borrador" }).click();
  await expect(page.getByText("Borrador de Coco · Sin enviar")).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Usar borrador" }).click();
  await expect(page.getByText("Lo atendés vos", { exact: true }).last()).toBeVisible();
  await page.getByLabel("Tu respuesta").fill("Hola, ¿cómo estás? Te confirmo en un rato.");
  await page.getByRole("button", { name: "Simular envío" }).click();
  await expect(page.getByRole("log").getByText("Hola, ¿cómo estás? Te confirmo en un rato.")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Devolver a Coco" }).click();
  await expect(page.getByLabel("Tu respuesta")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tomar chat" })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Eliminar prueba" }).click();
  await expect(page.getByRole("log")).toHaveCount(0);
  await page.getByRole("button", { name: "Configuración", exact: true }).click();
  const name = page.getByLabel("Nombre del asistente");
  await name.fill("Coco de prueba");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Configuración guardada", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Configuración", exact: true }).click();
  await expect(name).toHaveValue("Coco de prueba");
  await name.fill("Coco");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Configuración guardada", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Conexiones", exact: true }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp Business" })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
});


test.describe("acceso para vincular", () => {
  test.use({ storageState: estadoPath("operador") });
  test("el operador puede revisar chats sin cambiar el modo ni la configuración", async ({ page }) => {
    await page.goto("/coco");
    await expect(page.getByRole("heading", { name: "COCO", exact: true })).toBeVisible();
    for (const action of ["chatMode", "pause", "configure", "simulate", "removeTest"]) {
      const res = await page.request.post("/api/coco", { data: { id: crypto.randomUUID(), action, envelope: "a".repeat(120) } });
      expect(res.status()).toBe(403);
    }
    await expect(page.getByRole("button", { name: "Chats", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Configuración", exact: true })).toHaveCount(0);
  });
});
test.describe("portal del socio", () => {
  test.use({ storageState: estadoPath("socio") });
  test("el socio no accede al panel ni al buzón", async ({ page }) => {
    await page.goto("/coco");
    await expect(page).toHaveURL(/\/portal/);
    expect((await page.request.get("/api/coco")).status()).toBe(403);
  });
});
