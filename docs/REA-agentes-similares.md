# REA — Agentes de atención parecidos a Coco → qué mejorar

> Fecha: 2027-01-01 · Autor: Ramita · Encargo de Jugue: «ver el repo, investigar a Coco, hacer un REA de
> agentes similares y plantear mejoras».
> Método REA: **observado** (fuente citada) / **inferido** / **decisión de producto**. Nada de los
> terceros se copia: se copia el *mecanismo*.
> Línea base del repo: `origin/main` = `2d47c0b` (PR #123, 31/12).

## 0. Límites del estudio (lo que no pude ver)

- El servicio de Coco corre en la **Mac mini** (`~/Hermes-Club/atencion`, compose `coco-atencion`). Desde
  esta máquina no hay acceso: no vi `docker ps`, ni el SQLite `club.sqlite`, ni las mediciones reales
  del Centro de aprendizaje. Todo lo de la Mac es **lectura de código** (`coco-local/`), no ejecución.
- La base de producción se leyó sólo con el rol de lectura de Coco: `/api/health` responde
  `{"ok":true,"db":true,"huella":"f04e602c11be","entorno":"production"}`. Las tablas `CocoWebEvent` y
  `CocoWebRule` existen (migración `20261228215100_coco_aprendizaje_web`), pero **el rol de Coco no
  tiene SELECT sobre `CocoWebEvent`** (`permission denied for table CocoWebEvent`) y no ve el esquema
  `coco_rele`; sólo ve que las funciones `coco_rele.*` existen (`latido`, `consulta_socio`,
  `disponibilidad`, `pase_turno`, `avisar`, …).
- En `AuditLog` de los últimos 30 días hay **3 filas `COCO_WEB_REVIEW`**. No hay más rastro de uso de
  Coco en la base: la actividad de WhatsApp vive en la Mac (SQLite cifrado).
- Las cifras de terceros (Dutchie, Jane, Meadow) son **marketing de ellos**, no auditoría.

## 1. Coco hoy, según el repo (observado)

**Dos mitades que se hablan por un buzón cifrado.**

| Mitad | Dónde vive | Qué hace |
|---|---|---|
| Servicio de atención | `coco-local/` en la Mac mini, Docker (`compose.coco.yaml`: read-only, sin puertos, 2,5 CPU / 2304 MiB, `cap_drop: ALL`) | Vincula la línea de WhatsApp por QR con el puente Baileys de Hermes (`channel.mjs`), guarda el hilo en SQLite cifrado AES-256-GCM (`store.mjs`), decide la respuesta y la envía. |
| Web del club | Next.js (`src/lib/coco/*`, `/api/coco*`, `/api/portal/coco*`, `(staff)/coco`, `portal/coco`) | Bandeja, Centro de aprendizaje, conocimiento compartido (`knowledge.ts`), consultas web, turnos, avisos. Funciona **aunque la Mac esté apagada**. |
| Puente | Neon, esquema `coco_rele` (`relay.mjs`, `rele.sql`) | El navegador cifra el pedido con la clave pública del nodo (RSA-OAEP-256 + A256GCM); la Mac escucha `LISTEN coco_club_v1` con una conexión directa y responde por el mismo buzón. |

**Cómo decide (orden fijo, en `store.mjs` → `generate()`):**
1. Filtros duros: `handoff()` (temas reservados), horario (`onDuty`), media, pausa, dueño del chat.
2. Catálogo determinístico: `registered()`, variantes, vocabulario aprendido (`language.mjs`), pares de
   consultas, avisos, turnos. **Sin modelo** — funciona con Ollama apagado.
3. Modelo local sólo si hizo falta: `qwen3:4b-instruct-2507-q4_K_M` vía Ollama (fallback
   `nemotron-3.5-lightning:30b-mlx`), `think:false`, `format:"json"`, `num_ctx:8192` (`model.mjs`).
   Recibe el mensaje, hasta 6 temas recientes y extractos; **no** recibe padrón, ni catálogo con
   nombres, ni respuestas de cuenta. No tiene herramientas.
4. Los datos del socio se piden por número de teléfono a funciones `coco_rele.*` (p. ej.
   `disponibilidad(canal, emisor)`); el contenedor **no** ve tablas de socios, stock ni pedidos.

**Seguridad operativa (observado):** borrador por defecto y automático por chat (`selectMode`); pausa
general; «tomar chat» y prioridad humana; `revision` en cada escritura contra carreras; envío con
`requestId` y estado `sending → sent/unknown` sin reintento (si WhatsApp no confirma, pide verificar);
permisos de un solo uso de 30 s (`pase_turno`, `avisar`); medios y transcripciones con vencimiento 7
días; auditoría local `audit`; `redact()` sobre texto entrante.

**Aprendizaje (observado):** catálogo de respuestas aprobadas (`src/lib/coco/knowledge.ts`, 15 temas
institucionales), variantes, «Corregir y enseñar», vocabulario compartido WhatsApp↔portal
(`language.mjs`), propuestas semanales (no se publican solas), informe semanal por 30 min sin envío
externo (`weekly.mjs`), metas publicadas en `docs/coco.md`: ≥85 % borradores sin cambios, <2 %
automáticas incorrectas, <1 % repetidas, 100 % derivación, <10 s del motor.

**Pruebas (observado):** 91 `test()` en 6 archivos `coco-local/test/*.check.mjs` (55 de atención);
8 archivos unitarios `src/lib/__tests__/coco-*.test.ts`; 6 e2e Playwright de portal y staff.

**Lo que no existe en el código (verificado por grep):**
- **Instagram**: `instagram` aparece sólo como dato de contacto en la web. No hay canal de atención por
  Instagram, aunque el 28/12 el club dijo que Coco contestaría «Whatsapp e Instagram».
- **Aviso de que es un bot**: no hay ningún texto que se le mande al contacto diciendo que Coco es
  automático/IA (`knowledge.ts` no lo menciona; el prompt de `model.mjs` describe el rol por dentro,
  pero eso no sale al chat).
- **Alerta**: nada avisa a nadie si la línea cae, si Ollama no está o si la Mac se apagó; el estado sólo
  se ve como cartel en **Conexiones** (la web deja de considerarla disponible a los 90 s, `docs/coco.md`).
- **Set de evaluación con datos reales**: hay tests de reglas pero no un banco de preguntas aprobadas
  que se re-ejecute al cambiar `knowledge.ts`.

## 2. Targets: agentes de atención parecidos

| Target | Qué es | Por qué sirve |
|---|---|---|
| **Dutchie Consumer AI** (`dutchie.com/business/consumer-ai`) | Suite para dispensarios de EE. UU.: Voice AI (teléfono), Register Co-Pilot (mostrador) y Agentic Commerce (web). | Es el estándar de mercado: una identidad de cliente por teléfono, web y mostrador; «compliance by default» (edad, cupo, reglas estatales); «calls disclose they're AI; anything sensitive hands off to a person». |
| **Jane AI Budtender / MyHigh** (`iheartjane.com`) | Asistente de compra guiado sobre el menú vivo. | Es el único que **midió**: test A/B de 19 tiendas y ~290.000 compradores → +16 % conversión y +8 % ticket; 70 mil compradores en 3 meses (su página aclara que hay autoselección). |
| **Meadow — «Fin», asistente de soporte** (`getmeadow.com/features/customer-support`) | IA para dudas de cualquier hora + persona real en horario comercial. | Patrón «IA ahora, humano cuando importa»; su venta es que la IA **no tapa** a la persona. |
| **springbig AI Assistant** (GlobeNewswire, 27/6/2023) | Generador de textos de campaña con GPT-3.5 + «AI audience builder» para segmentar. | IA aplicada a **tareas internas** del equipo (marketing), no a hablarle al cliente. |
| **Meta Business Agent** (TechCrunch, 3/6/2026) | Agente nativo de WhatsApp Business, global desde junio 2026; también en DMs de Instagram; regurgita a persona; briefing nocturno. | Es lo que el club tendría si fuera por la API oficial. |
| **WhatsApp Business Policy** (`whatsappbusiness.com/policy`, vigente 1/1/2026) | Regla del canal. | «You may use automation when responding during the 24-hour window, but must also have prompt, clear, and direct escalation paths»; y **Drugs** está en los rubros regulados: prohibido vender/promocionar en la plataforma, salvo excepciones por país y nunca en la app Business. |
| **Botmaker** (argentino, `botmaker.com`) | Plataforma multi-canal: agentes de IA y equipos humanos en la misma consola, derivación con contexto, métricas. | Es el competidor local de «IA + humano»; le faltaría lo que Coco ya tiene: reglas duras y límites de datos. |

## 3. Patrones que valen (y a Coco le faltan)

1. **Decir que es una IA, una vez** (Dutchie: «Calls disclose they're AI»). Coco no lo dice en ningún
   texto; el club pide transparencia y el reglamento lo menciona. Barato: una línea en la bienvenida o
   en el pie de **MI CUENTA**.
2. **Medir contra una línea base** (Jane: A/B). Coco publica metas y dice «sin datos» hasta tener
   muestra, pero no tiene cómo comparar antes/después de un cambio de catálogo.
3. **Un banco de evaluación reproducible** (patrón estándar en agentes; no lo mostró ninguno en detalle
   pero todos publican métricas). Sin set fijo, cada cambio en `knowledge.ts` o en las variantes se
   valida «a ojo» en el simulador.
4. **Avisar cuando el servicio se calla** (Meadow vende la persona al lado de la IA; Meta hace briefing
   de lo que pasó de noche). Coco es callado: si la Mac se apaga, el socio escribe y no pasa nada hasta
   que alguien abre **Conexiones**.
5. **Cerrar el círculo del informe semanal**: hoy el rendimiento queda en un tablero que sólo ve quien
   entra a **Rendimiento**. Nadie recibe los números.
6. **Una identidad, dos canales** (Dutchie). El portal y WhatsApp reconocen cosas distintas: WhatsApp
   identifica por teléfono del padrón; la web por sesión. Un socio puede preguntar lo mismo en los dos
   y no se comparte ni la continuidad ni el aprendizaje de vocabulario (el vocabulario sí se comparte;
   el hilo, no).

## 4. Lo que NO se copia

- **Recomendar producto y empujar la venta** (Jane, Dutchie): prohibido por el marco del club y por la
  política de WhatsApp. Coco ya está bien: institucional y derivando al portal.
- **Cerrar pedidos o cobros en el chat** (Dutchie Agentic Commerce): riesgo legal y de política. El
  patrón de Coco (enlace al borrador del portal) es el correcto.
- **Voz telefónica** (Dutchie Voice AI): costo y riesgo altos, sin necesidad del club.
- **Campañas y plantillas masivas**: la política de WhatsApp las restringe justo en esta vertical.
- **Agente nativo de Meta / API oficial**: es la vía oficial pero exige aprobación y puede rechazar la
  vertical; hoy el puente Baileys es una decisión tomada (`docs/coco.md`). No propongo cambiar de riel
  ahora; sí tener un plan si el número cae.

## 5. Mejoras propuestas (ordenadas por costo/valor)

### P0 — baratas, alto impacto

1. **Aviso de caída.** Detectar `channel.state !== "connected"` u `online === false` por más de 5 min y
   avisar al grupo o a Jugue (banner ya existe; falta el aviso). Sin esto, la calidad de Coco depende de
   que alguien mire. Archivos: `coco-local/main.mjs` (estado ya expuesto) + la campana de la web o un
   cron del club. *Decidir el canal del aviso.*
2. **Decir que es un asistente.** Una frase en la bienvenida de **MI CUENTA** y en la primera respuesta
   automática de un chat nuevo: «Te responde Coco, el asistente automático del club; si querés, pedime
   un operador». Archivo: `src/lib/coco/knowledge.ts` + variantes. Cuesta un renglón y cierra un
   reclamo de transparencia.
3. **Contar la verdad sobre Instagram.** O se hace (requiere API oficial de Instagram y aprobación) o
   se responde en el grupo que **Coco sólo atiende WhatsApp** y en Instagram se deriva a WhatsApp/portal.
   Hoy hay una expectativa creada el 28/12 que el repo no cumple.

### P1 — inversión media, efecto duradero

4. **Banco de evaluación de respuestas.** Un archivo con N preguntas reales anonimizadas (pregunta →
   tema aprobado) y un script `coco-local/evaluacion.mjs` que corre el clasificador real (Ollama en la
   Mac) y escupe aciertos por tema y tiempo medio. Se corre antes y después de tocar `knowledge.ts`.
   En CI corren los checks existentes; el banco se corre manual en la Mac.
5. **Publicar el informe semanal.** `weekly.mjs` ya lo arma y no lo manda. Que el lunes llegue un
   resumen de 5 líneas al grupo/Jugue (volumen, borradores sin cambios, incorrectas, derivaciones,
   tiempo del motor). *Decidir destinatario.*
6. **Plan de contingencia del número.** Documentar en `docs/coco.md` qué pasa si WhatsApp suspende la
   línea (el club ya perdió la API oficial por vertical): Coco web sigue (aunque sin IA en las
   consultas libres si no hay Mac), y qué texto se le da al equipo.

### P2 — higiene

7. **Rol `hermes_club_coco_ro`.** El 28/12 se le dio SELECT sobre las 32 tablas del padrón para el
   «asistente privado» de la Mac; el servicio de Coco ya no lo usa (va por `coco_rele`). Confirmar si
   sigue en uso; si no, darlo de baja o dejar por escrito para qué es. Archivo: nota del 28/12 en
   Obsidian.
8. **Unir la identidad web ↔ WhatsApp** (patrón Dutchie): si el socio inició sesión en el portal y
   escribió desde el número del padrón, que la web muestre el mismo hilo y el Centro de aprendizaje
   Una sola cuenta. Es trabajo grande; lo dejo anotado para evaluar.
9. **Dar acceso de lectura del rol a `CocoWebEvent`** (hoy el rol de lectura de Coco no la ve): sirve
   para auditar desde afuera sin pedir acceso de admin.

## 6. Lo que necesito que decidas

1. **Aviso de caída**: ¿al grupo «Web republica» o sólo a vos?
2. **Instagram**: ¿lo hacemos con la API oficial (más trabajo y aprobación), derivamos en el perfil, o
   se avisa en el grupo que Coco es sólo WhatsApp?
3. **¿Querés que convierta P0 y P1 en issues/PRs** (con Iván trabajando el repo, conviene un issue por
   tema y PR chico)?

---
*Fuentes citadas verificadas el 1-ene-2027: `dutchie.com/business/consumer-ai`;
`iheartjane.com/business/resources/partner-hub/jane-intelligence/jane-ai-budtender`;
`getmeadow.com/features/customer-support`; GlobeNewswire 27-6-2023 (springbig AI Assistant);
TechCrunch 3-6-2026 (Meta Business Agent); `whatsappbusiness.com/policy`; `botmaker.com/en/channels/whatsapp`;
`republicacannabis.com.ar/api/health`; `origin/main` del repo.*
