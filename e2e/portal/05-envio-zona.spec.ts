import { Prisma, PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * La zona de envío, de punta a punta: el club escribe el nombre de la zona en Configuración › Precios y el
 * socio tiene que ver **esa** zona (y su costo) en el checkout. El nombre es dato del club, no constante del
 * código, así que el test lo escribe como lo escribiría él.
 *
 * Existe por el issue #66: el club renombró la zona a «CABA, AMBA y conurbano bonaerense» y el matcher de
 * `zonaPorCp()` reconocía el conurbano sólo por «1er / primer / cordón / Gran Buenos Aires / GBA». Con el
 * nombre nuevo, un CP 1500–1999 quedaba **sin cobertura** y el socio no podía pedir. Los tests unitarios
 * prueban la función; esto prueba que el nombre viaja por la configuración, el server y la pantalla.
 */
const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
test.afterAll(() => db.$disconnect());

const AMBA = "CABA, AMBA y conurbano bonaerense";
const INTERIOR = "Interior del país";

const ENVIOS_CLUB = [
  { zona: AMBA, precioArs: 0, demora: "Costo a confirmar según distancia", aConfirmar: true, transportista: "Delivery" },
  { zona: INTERIOR, precioArs: 30000, demora: "5 días hábiles desde el despacho", transportista: "Andreani" },
];

let preciosOriginal: unknown;
let cpOriginal: string | null;
let socioId: string;

async function configurar(envios: unknown[]) {
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
  await db.club.update({
    where: { id: "singleton" },
    data: { precios: { ...(club.precios as Record<string, unknown>), envios } as Prisma.InputJsonValue },
  });
}

/** El CP se guarda antes de abrir la pantalla: la cobertura la resuelve el server con el padrón. */
async function conCodigoPostal(cp: string, localidad: string) {
  await db.member.update({
    where: { id: socioId },
    data: { postalCode: cp, locality: localidad, province: "Buenos Aires", address: "Calle Falsa 123" },
  });
}

async function abrirCheckoutDeEnvio(page: import("@playwright/test").Page) {
  await page.goto("/portal");
  await page.getByRole("button", { name: /^5 g/ }).first().click();
  await page.goto("/portal/pedido");
  await page.getByRole("button", { name: /Envío a domicilio/ }).first().click();
}

test.beforeAll(async () => {
  const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
  preciosOriginal = club.precios;
  const socio = await db.member.findFirstOrThrow({ where: { legajo: 1 }, select: { id: true, postalCode: true } });
  socioId = socio.id;
  cpOriginal = socio.postalCode;
  await configurar(ENVIOS_CLUB);
});

test.afterAll(async () => {
  await db.club.update({ where: { id: "singleton" }, data: { precios: preciosOriginal as object } });
  await db.member.update({ where: { id: socioId }, data: { postalCode: cpOriginal } });
});

test.describe("envío por código postal", () => {
  test("un CP del conurbano cae en la zona AMBA, con el nombre que escribió el club", async ({ page }) => {
    await conCodigoPostal("1650", "San Martín");
    await abrirCheckoutDeEnvio(page);

    await expect(page.locator("body")).toContainText(`Enviamos a ${AMBA}`);
    await expect(page.locator("body")).toContainText(/costo a confirmar según la distancia/i);
    await expect(page.locator("body")).not.toContainText(/No llegamos a 1650/i);
  });

  test("La Plata también es AMBA: 1900", async ({ page }) => {
    await conCodigoPostal("1900", "La Plata");
    await abrirCheckoutDeEnvio(page);
    await expect(page.locator("body")).toContainText(`Enviamos a ${AMBA}`);
  });

  test("San Nicolás corre como interior: $30.000 con Andreani", async ({ page }) => {
    await conCodigoPostal("2900", "San Nicolás");
    await abrirCheckoutDeEnvio(page);

    await expect(page.locator("body")).toContainText(`Enviamos a ${INTERIOR}`);
    await expect(page.locator("body")).toContainText(/30\.000/);
    await expect(page.locator("body")).toContainText(/Andreani/i);
    // El envío se suma al total: el socio paga lo que ve.
    await expect(page.getByRole("button", { name: /Continuar al pago/ })).toContainText(/36\.000/);
  });

  test("San Martín de los Andes también es interior", async ({ page }) => {
    await conCodigoPostal("8370", "San Martín de los Andes");
    await abrirCheckoutDeEnvio(page);
    await expect(page.locator("body")).toContainText(`Enviamos a ${INTERIOR}`);
  });

  test("si el socio edita el CP en el formulario, la zona y el costo se recalculan (#69)", async ({ page }) => {
    // El padrón dice 1650 (AMBA), pero el socio escribe 8370 porque se mudó o manda a un familiar.
    // Antes, el bloque seguía hablando de AMBA y la zona quedaba en AMBA: pagaba de menos.
    await conCodigoPostal("1650", "San Martín");
    await abrirCheckoutDeEnvio(page);
    await expect(page.locator("body")).toContainText(`Enviamos a ${AMBA}`);

    await page.getByRole("button", { name: /Cambiar/ }).click();
    await page.getByLabel("Código postal").fill("8370");

    await expect(page.locator("body")).toContainText(`Enviamos a ${INTERIOR}`);
    await expect(page.locator("body")).toContainText(/30\.000/);
    await expect(page.getByRole("button", { name: new RegExp(INTERIOR) })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /Continuar al pago/ })).toContainText(/36\.000/);
  });

  test("si el socio eligió la zona a mano, editar el CP no se la cambia", async ({ page }) => {
    await conCodigoPostal("1650", "San Martín");
    await abrirCheckoutDeEnvio(page);
    // La eligió él: pide delivery al interior aunque su padrón diga AMBA.
    await page.getByRole("button", { name: new RegExp(INTERIOR) }).click();

    // Cambia el CP a otro del conurbano: la cobertura dice AMBA, pero la elección manual manda.
    await page.getByRole("button", { name: /Cambiar/ }).click();
    await page.getByLabel("Código postal").fill("1900");
    await expect(page.locator("body")).toContainText(`Enviamos a ${AMBA}`);
    await expect(page.getByRole("button", { name: new RegExp(INTERIOR) })).toHaveAttribute("aria-pressed", "true");
  });

  test("sin zona para ese CP lo dice en vez de dejar seguir", async ({ page }) => {
    // Con sólo la zona AMBA configurada, un CP del interior no tiene a dónde ir.
    await configurar([ENVIOS_CLUB[0]]);
    try {
      await conCodigoPostal("8370", "San Martín de los Andes");
      await abrirCheckoutDeEnvio(page);
      await expect(page.locator("body")).toContainText(/No llegamos a 8370/i);
    } finally {
      await configurar(ENVIOS_CLUB);
    }
  });
});
