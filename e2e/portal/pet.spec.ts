import { test, expect } from "../fixtures";
import { estadoPath } from "../env";

test("Coco flota en el portal sin tapar el carrito, reacciona y permite volver al borrador", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal");
  const pet = page.getByRole("button", { name: "Hablar con Coco" });
  const chat = page.getByRole("dialog", { name: "Coco", exact: true });
  await expect(pet).toBeVisible();
  await page.getByRole("button", { name: /^10 g/ }).first().click();
  await expect(page.locator(".cartbar")).toBeVisible();
  const cart = await page.locator(".cartbar").boundingBox();
  const button = await pet.boundingBox();
  expect(button!.y + button!.height).toBeLessThan(cart!.y);
  const y = await page.evaluate(() => window.scrollY);
  await pet.click();
  await expect(chat.getByRole("button", { name: "Mi saldo" })).toBeVisible();
  const input = chat.getByLabel("Pregunta para Coco");
  const art = chat.locator(".cp-head .coco-mascot");
  await input.fill("Mi saldo");
  await expect(art).toHaveAttribute("data-action", "lee");
  await chat.getByRole("button", { name: "Minimizar a Coco" }).click();
  await expect(chat).toBeHidden();
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  await pet.click();
  await expect(input).toHaveValue("Mi saldo");
  await input.press("Enter");
  await expect(chat.getByRole("log")).toContainText("Mi cuenta");
  await expect(art).toHaveAttribute("data-action", "cuenta");
  await chat.getByRole("button", { name: "Consultas rápidas" }).click();
  await chat.getByRole("button", { name: "Mis turnos" }).click();
  await expect(art).toHaveAttribute("data-action", "turnos");
  await input.fill("¡Muchas gracias, Coco!");
  await input.press("Enter");
  await expect(art).toHaveAttribute("data-action", "gracias");
  await page.keyboard.press("Escape");
  await expect(chat).toBeHidden();
  await expect(pet).toBeFocused();
  await pet.click();
  await expect(chat.getByRole("log")).toContainText("¡De nada!");
  await page.setViewportSize({ width: 320, height: 510 });
  const bounds = await chat.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(510);
  await input.fill("Hola Coco, ¿cómo andás?");
  await input.press("Enter");
  await expect(art).toHaveAttribute("data-action", "saludo");
  await input.fill("Una pregunta sin tema");
  await input.press("Enter");
  await expect(art).toHaveAttribute("data-action", "ayuda");
  await page.setViewportSize({ width: 390, height: 844 });
  await chat.getByRole("button", { name: "Limpiar" }).click();
  const count = async () => (await (await request.get("/api/portal/overview")).json()).pickupTotals.todos;
  const before = await count();
  await chat.getByRole("button", { name: "Armar un pedido" }).click();
  await expect(page.getByText("Tu borrador", { exact: true })).toBeVisible();
  await expect(pet).toHaveCount(0);
  await page.getByRole("button", { name: "Sumar Lemon Haze" }).click();
  await expect(page.locator(".cw-heading .coco-mascot")).toHaveAttribute("data-action", "sumar");
  await page.getByRole("button", { name: "Restar Lemon Haze" }).click();
  await expect(page.locator(".cw-heading .coco-mascot")).toHaveAttribute("data-action", "quitar");
  expect(await count()).toBe(before);
});

test("mascota en administración y acceso de operador, sin exposición pública", async ({ browser }) => {
  const anon = await browser.newPage({ storageState: { cookies: [], origins: [] } });
  await anon.goto("/login");
  await expect(anon.locator(".cp-pet")).toHaveCount(0);
  await anon.close();
  const op = await browser.newPage({ storageState: estadoPath("operador") });
  await op.goto("/socios");
  const inbox = op.getByRole("link", { name: "Abrir la bandeja de Coco" });
  await expect(inbox).toHaveAttribute("href", "/coco");
  await expect(op.getByRole("button", { name: "Hablar con Coco" })).toHaveCount(0);
  await inbox.click();
  await expect(op.locator(".cc-top .coco-mascot")).toBeVisible();
  await expect(op.locator(".cp-pet")).toHaveCount(0);
  await op.close();
  const admin = await browser.newPage({
    storageState: estadoPath("admin"),
    viewport: { width: 1290, height: 815 },
    reducedMotion: "reduce",
  });
  await admin.goto("/");
  await admin.getByRole("button", { name: "Hablar con Coco" }).click();
  const dialog = admin.getByRole("dialog", { name: "Coco", exact: true });
  await dialog.getByRole("button", { name: "Resumen del Club" }).click();
  await expect(dialog.getByRole("log")).toContainText("Socios activos");
  expect(await dialog.locator(".coco-mascot").evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  await dialog.getByRole("button", { name: "Ampliar ventana" }).click();
  await expect(dialog.getByRole("button", { name: "Reducir ventana" })).toBeVisible();
  await admin.setViewportSize({ width: 360, height: 700 });
  await dialog.getByRole("button", { name: "Minimizar a Coco" }).click();
  const p = await admin.getByRole("button", { name: "Hablar con Coco" }).boundingBox();
  const nav = await admin.getByRole("navigation", { name: "Navegación rápida" }).boundingBox();
  expect(p!.y + p!.height).toBeLessThan(nav!.y);
  await admin.close();
});
