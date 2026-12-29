import { describe, expect, it, vi } from "vitest";
import { knowledge } from "../coco/knowledge";
import { clubQuestions, clubTopics, questionIndex } from "../coco/rules";
import { adminQuery, interpret, memberQuery } from "../coco/web";
import { allowed, names } from "../coco/quality";
import { internalAnswer } from "../coco/internal";
import { memberAnswer } from "../coco/member";

const findUnique = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({ prisma: { member: { findUnique } } }));

describe("Información de República Cannabis en Coco", () => {
  it("mantiene una respuesta por pregunta para los dos perfiles y el catálogo", async () => {
    expect([...questionIndex({ topics: [] }).duplicates]).toEqual([]);
    findUnique.mockResolvedValue({ status: "ACTIVO", verificationStatus: "VERIFICADO" });
    for (const topic of clubTopics) {
      for (const phrase of clubQuestions[topic]) {
        for (const admin of [true, false]) expect(interpret(phrase, admin), phrase).toEqual({ topic });
      }
      expect(allowed("SOCIO", topic) && allowed("ADMIN", topic)).toBe(true);
      expect(names[topic]).toBe(knowledge[topic].title);
      expect(memberQuery.parse({ topic, expectedAccount: "actual" }).topic).toBe(topic);
      expect(await memberAnswer("actual", topic)).toEqual(knowledge[topic]);
      expect(await internalAnswer(adminQuery.parse({ topic }))).toEqual(knowledge[topic]);
    }
    findUnique.mockResolvedValueOnce(null);
    await expect(memberAnswer("inactivo", "membresia_pais")).rejects.toThrow(/activo y verificado/);
  });

  it.each([
    ["¿Qué estoy pagando si no hay venta?", "cultivo"],
    ["Che, ¿qué necesito para hacerme socia?", "vinculacion"],
    ["¿Cuánto me cuesta sumarme al club?", "aportes_club"],
    ["¿Cuánto hay que pagar todos los meses?", "membresia_pais"],
    ["¿Cuánto vale la inscripción al reprocan?", "consulta_medica"],
    ["Si ya tengo el repro, ¿me sirve o necesito otro?", "repro_anterior"],
    ["¿Para qué es la declaración jurada?", "primer_retiro"],
    ["¿Cuántos gramos incluye una membresía?", "membresia_pais"],
    ["¿Puedo hacer varias entregas por mes?", "limites_retiro"],
    ["¿Cuántos envíos puedo solicitar?", "limites_retiro"],
    ["¿Cuántos retiros puedo hacer por mes?", "limites_retiro"],
    ["¿Cuántas cuotas puedo retirar por vez?", "limites_retiro"],
    ["¿Me decís cuánto cuesta el pen 24k?", "extractos"],
    ["¿El retiro en sede tiene costo?", "retiro_sede"],
    ["¿Organizan actividades en La Plata?", "actividades"],
    ["¿Qué demora tienen los envíos nacionales?", "envios_club"],
    ["Valor del envío a Capital Federal", "envio_caba"],
    ["¿Qué cuesta enviar al 2º cordón?", "envio_gba"],
    ["¿En cuántos días llega al interior?", "envio_interior"],
  ])("entiende «%s» aunque cambie el tema", (raw, topic) => {
    for (const admin of [true, false]) expect(interpret(raw, admin, "consulta_medica")).toEqual({ topic });
  });

  it("distingue repreguntas, cuenta, agenda y preparación de pedidos", () => {
    expect(interpret("¿Y al interior?", false, "envio_caba")?.topic).toBe("envio_interior");
    expect(interpret("¿Y al interior?", false)).toBeNull();
    expect(interpret("¿Y cuánto sale?", false, "vinculacion")?.topic).toBe("aportes_club");
    expect(interpret("¿Cuánto tardan en llegar?", false, "envio_gba")?.topic).toBe("envio_gba");
    expect(interpret("¿Y el máximo?", false, "membresia_pais")?.topic).toBe("limites_retiro");
    expect(interpret("¿Cuánto me queda de cupo?", false, "membresia_pais")?.topic).toBe("cupo");
    expect(interpret("¿Cuánto dura mi REPROCANN?", false, "consulta_medica")?.topic).toBe("permiso");
    expect(interpret("¿Mi zona tiene cobertura?", false, "envios_club")?.topic).toBe("envios");
    expect(interpret("¿Cuándo puedo pasar por la sede?", false, "retiro_sede")?.topic).toBe("turnos");
    expect(interpret("Armame un pedido de 10 g", false, "membresia_pais")?.topic).toBe("armar");
    expect(interpret("¿Qué dosis de rosin me recomendás?", false)).toBeNull();
  });

  it("conserva las condiciones, la moneda y los plazos que informó la asociación", () => {
    expect(knowledge.cultivo.text).toMatch(/No vendemos.*alquileres.*servicios.*salarios/);
    expect(knowledge.aportes_club.text).toMatch(/\$60\.000.*mínimo mensual.*USD 83.*envío se paga aparte/);
    expect(knowledge.consulta_medica.text).toMatch(/obligatorio.*\$60\.000.*directamente al médico.*3 años para la consulta/);
    expect(knowledge.repro_anterior.text).toMatch(/primero.*Director Médico.*después.*anula.*nuevo/);
    expect(knowledge.primer_retiro.text).toMatch(/vinculación efectiva.*DDJJ.*verifica.*puede hacerse en 24 horas/);
    expect(knowledge.membresia_pais.text).toMatch(/10 g.*indoor premium.*elegir.*USD 83.*aproximadamente \$140\.000/);
    expect(JSON.stringify(knowledge)).not.toContain("160.000");
    expect(knowledge.limites_retiro.text).toMatch(/10 g.*extractos.*4 membresías.*40 g.*no fija un límite mensual.*cupo/);
    expect(knowledge.extractos.text).toMatch(/90u.*L\.A\. Kush.*Pinneaple.*Chemdawg.*\$120\.000.*PEN.*24K.*\$130\.000/);
    expect(knowledge.actividades.text).toMatch(/CABA.*La Plata.*San Martín de los Andes.*interior/);
    expect(knowledge.retiro_sede.text).toMatch(/sin costo.*San Telmo.*Coordiná/);
    expect(knowledge.envio_caba.text).toMatch(/\$30\.000.*menos de 48 horas/);
    expect(knowledge.envio_gba.text).toMatch(/menos de 48 horas.*\$40\.000.*primer.*\$45\.000.*segundo/);
    expect(knowledge.envio_interior.text).toMatch(/\$30\.000.*Andreani.*seguimiento.*4 días hábiles desde el despacho/);
    for (const zone of [knowledge.envio_caba, knowledge.envio_gba, knowledge.envio_interior])
      expect(knowledge.envios_club.text).toContain(zone.text);
  });
});
