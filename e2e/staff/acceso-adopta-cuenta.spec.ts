import { PrismaClient } from "@prisma/client";
import { E2E_DATABASE_URL } from "../env";
import { expect, test } from "../fixtures";

/**
 * El club carga un socio a mano y le quiere dar la clave temporal: si el email ya lo usa una cuenta que
 * quedó a mitad de camino (alta con Google que nunca se completó), el acceso se bloqueaba con «Ese email
 * ya lo usa otra cuenta» y la persona quedaba sin portal. Pasó en producción con el legajo 46.
 *
 * Acá se prueba que esa cuenta abandonada se adopta, que la clave sirve para entrar de verdad, y que un
 * email que sí es de otro legajo sigue rechazándose con el legajo en el mensaje.
 */
test("dar acceso: adopta la cuenta abandonada y rechaza el email de otro legajo", async ({ page, browser }) => {
  const db = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  const sello = Date.now();
  const emailHuerfano = `huerfano-${sello}@club.test`;
  const emailOcupado = `ocupado-${sello}@club.test`;
  let memberId: string;
  let memberOcupadoId: string;
  try {
    const member = await db.member.create({
      data: { legajo: 9101, firstName: "Bianca", lastName: "Bustos", email: emailHuerfano, status: "ACTIVO" },
    });
    memberId = member.id;
    // La cuenta abandonada: creada por un alta con Google que nunca se completó.
    await db.user.create({ data: { email: emailHuerfano, name: "Bianca Bustos", role: "SOCIO", active: false } });

    // Otro legajo con su cuenta ya vinculada: ese email no se puede reasignar.
    const otro = await db.member.create({
      data: { legajo: 9102, firstName: "Otra", lastName: "Persona", email: emailOcupado, status: "ACTIVO" },
    });
    memberOcupadoId = otro.id;
    await db.user.create({ data: { email: emailOcupado, name: "Otra Persona", role: "SOCIO", memberId: otro.id } });
  } finally {
    await db.$disconnect();
  }

  const acceso = await page.request.post(`/api/members/${memberId}/access`, { data: {} });
  expect(acceso.status(), await acceso.text()).toBe(200);
  const { password } = (await acceso.json()) as { email: string; password: string };
  expect(password).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);

  const db2 = new PrismaClient({ datasourceUrl: E2E_DATABASE_URL });
  try {
    const user = await db2.user.findUniqueOrThrow({
      where: { email: emailHuerfano },
      select: { memberId: true, active: true, passwordHash: true, mustChangePassword: true },
    });
    expect(user.memberId).toBe(memberId);
    expect(user.active).toBe(true);
    expect(user.passwordHash).not.toBeNull();
    expect(user.mustChangePassword).toBe(true);
    // La adopción se registra: queda rastro de que esa cuenta era de un alta abandonada.
    const traza = await db2.auditLog.findFirst({
      where: { entityId: memberId, action: "PORTAL_GRANT" },
      orderBy: { createdAt: "desc" },
      select: { payload: true },
    });
    expect(JSON.stringify(traza?.payload)).toContain("adoptada");
  } finally {
    await db2.$disconnect();
  }

  // La clave temporal entra de verdad, en un contexto aparte para no pisar la sesión de staff.
  const contexto = await browser.newContext();
  try {
    const res = await contexto.request.post("/api/auth/login", { data: { email: emailHuerfano, password } });
    expect(res.status(), await res.text()).toBe(200);
  } finally {
    await contexto.close();
  }

  const choque = await page.request.post(`/api/members/${memberOcupadoId}/access`, { data: { email: emailHuerfano } });
  expect(choque.status()).toBe(409);
  const cuerpo = await choque.json();
  expect(cuerpo.error).toBe("EMAIL_TAKEN");
  expect(JSON.stringify(cuerpo)).toContain("9101");
});
