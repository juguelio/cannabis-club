import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { PNG_1X1 } from "../helpers";
import { expect, test } from "../fixtures";

/**
 * La ficha del lote de «Pens y extracciones»: el club carga código, gramos y THC a mano, y hasta ahora no
 * podía corregir un tipeo ni adjuntar foto o descripción. Lo que se prueba acá es exactamente eso:
 * el código se puede arreglar, el THC también, la descripción se guarda y la foto se sube y se sirve.
 *
 * La cantidad no se toca desde la ficha: son gramos que entraron al stock y se corrigen con un ajuste.
 */
test("ficha del lote: editar código, THC y descripción, y subir la foto", async ({ page }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  let productoId: string;
  let unidad: string;
  try {
    const club = await db.club.findUniqueOrThrow({ where: { id: "singleton" }, select: { precios: true } });
    const precios = (club.precios ?? {}) as { productos?: { id?: string; unidad?: string; activo?: boolean }[] };
    let producto = (precios.productos ?? []).find((p) => p.id && p.unidad && p.activo !== false);
    if (!producto?.id || !producto.unidad) {
      // El club de prueba arranca sin productos cargados: se crea uno para poder probar la ficha.
      producto = { id: crypto.randomUUID(), unidad: "gramo", activo: true };
      await db.club.update({
        where: { id: "singleton" },
        data: { precios: { ...precios, productos: [{ ...producto, nombre: "Live Rosin 90u", precioArs: 110000 }] } },
      });
    }
    if (!producto.id || !producto.unidad) throw new Error("no se pudo preparar un producto para la prueba");
    productoId = producto.id;
    unidad = producto.unidad;
  } finally {
    await db.$disconnect();
  }

  const codigo = `E2E-FICHA-${Date.now()}`;
  const alta = await page.request.post("/api/preparaciones/lotes", {
    data: { productoId, codigo, cantidad: unidad === "unidad" ? 2 : 5, thcPct: 18, liberado: true },
  });
  expect(alta.status(), await alta.text()).toBe(200);
  const { id } = (await alta.json()) as { id: string };

  const corregido = `E2E-CORREGIDO-${Date.now()}`;
  const patch = await page.request.patch(`/api/preparaciones/lotes/${id}`, {
    data: { codigo: corregido, thcPct: 21.5, descripcion: "Live rosin prensado en frío, 90u." },
  });
  expect(patch.status(), await patch.text()).toBe(200);
  expect(await patch.json()).toMatchObject({ codigo: corregido, thcPct: 21.5, descripcion: "Live rosin prensado en frío, 90u." });

  // Sin foto todavía: 404.
  expect((await page.request.get(`/api/preparaciones/lotes/${id}/foto`)).status()).toBe(404);

  const subida = await page.request.post(`/api/preparaciones/lotes/${id}/foto`, {
    headers: { "Content-Type": "image/png" },
    data: PNG_1X1,
  });
  expect(subida.status(), await subida.text()).toBe(201);
  expect((await subida.json()).version).toBe(1);

  const foto = await page.request.get(`/api/preparaciones/lotes/${id}/foto`);
  expect(foto.status()).toBe(200);
  expect(foto.headers()["content-type"]).toBe("image/png");

  // Un código repetido se rechaza con el nombre del código, no con un P2002.
  const alta2 = await page.request.post("/api/preparaciones/lotes", {
    data: { productoId, codigo: `E2E-OTRO-${Date.now()}`, cantidad: unidad === "unidad" ? 1 : 1, thcPct: null, liberado: true },
  });
  expect(alta2.status()).toBe(200);
  const repetido = await page.request.patch(`/api/preparaciones/lotes/${(await alta2.json()).id}`, { data: { codigo: corregido } });
  expect(repetido.status()).toBe(409);
  expect(JSON.stringify(await repetido.json())).toContain("CODIGO_EN_USO");

  // La pantalla: la ficha se ve en el panel, con su descripción y el botón de editar.
  await page.goto("/dispensario");
  await expect(page.getByText(corregido).first()).toBeVisible();
  await expect(page.getByText("Live rosin prensado en frío, 90u.").first()).toBeVisible();
  await expect(page.getByText("Editar ficha y foto").first()).toBeVisible();

  const db2 = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  try {
    const lote = await db2.loteProducto.findUniqueOrThrow({
      where: { id },
      select: { codigo: true, thcPct: true, descripcion: true, cantidad: true, fotoVersion: true },
    });
    expect(lote.codigo).toBe(corregido);
    expect(Number(lote.thcPct)).toBe(21.5);
    expect(lote.descripcion).toBe("Live rosin prensado en frío, 90u.");
    expect(lote.fotoVersion).toBe(1);
    // La cantidad quedó como se ingresó: la ficha no la reescribe.
    expect(Number(lote.cantidad)).toBe(unidad === "unidad" ? 2 : 5);
  } finally {
    await db2.$disconnect();
  }
});
