# COCO y WhatsApp Business

## Vinculación

1. Abrí **COCO → Conexiones** con una cuenta ADMIN u OPERADOR. La Mac del club debe estar encendida y conectada, con Docker Desktop y Ollama activos.
2. Con el teléfono de la asociación en la mano, revisá el aviso y elegí **Generar QR**. El código se presenta solo a la cuenta que lo solicitó y se renueva durante un período breve. No lo reenvíes.
3. En WhatsApp Business entrá a **Configuración → Dispositivos vinculados → Vincular un dispositivo** y escaneá el código desde otra pantalla. Verificá los últimos cuatro dígitos de la línea.
4. La sesión arranca con Coco en pausa. Probá la recepción desde otro teléfono del equipo. Si es necesario desvincularla, entrá en Dispositivos vinculados en el celular de la asociación y cerrá la sesión de Hermes Agent.

El [puente de Hermes](https://hermesagent.com/docs/user-guide/messaging/whatsapp) usa Baileys y WhatsApp Web. Es una conexión no oficial. WhatsApp puede interrumpir el servicio, limitar la cuenta o suspender la línea. No se utiliza la API de Meta.

## Uso

- ADMIN y OPERADOR pueden vincular la línea, abrir chats, revisar sugerencias, tomar una conversación y responder. ADMIN elige los chats habilitados, puede reasignar conversaciones, configurar, hacer simulaciones y pausar todo. Los demás roles no acceden a COCO.
- Los chats reales empiezan en pausa. Debajo del número elegí **Solo borradores** o **Automático** y tocá **Coco en pausa**. La activación vale para los próximos mensajes de ese contacto en esa línea. Para pausar la conversación, tocá **Coco activo**. El filtro **Con Coco** reúne los chats seleccionados.
- **Preparar borrador** propone una respuesta al último mensaje recibido aunque el chat esté en pausa. **Usar borrador** toma el chat y copia la sugerencia en el editor. Revisá o editá el texto y presioná **Enviar**. Solo la persona a cargo puede enviar. Si ya respondieron, no se vuelve a procesar el mensaje.
- La bandeja guarda los chats individuales que reciba el puente a partir de la vinculación. El historial anterior, los grupos y los archivos quedan en el teléfono.
- Para responder o preparar un borrador, Coco lee en la Mac el hilo de esa línea y ese contacto. Tiene en cuenta los mensajes enviados por partes y las respuestas de Coco, del operador y del celular. La paginación de la bandeja no limita la lectura. Si la charla es muy larga, el modelo recibe la parte reciente y extractos relevantes del resto.
- Las preguntas libres se interpretan en la Mac. Para sugerir un enlace el modelo recibe el mensaje actual, hasta tres fragmentos recientes del contacto y el tema previo. No recibe listados de socios, nombres del catálogo ni el contenido del borrador anterior. Se excluyen los adjuntos, los mensajes de desvinculación y las consultas que contienen datos reservados. Las respuestas privadas se ocultan en el historial del modelo.
- **Tomar chat** cancela el trabajo en curso y asigna la conversación a quien la tomó. Al contestar desde el celular, el mensaje de la cuenta también pausa el chat cuando lo recibe el puente. **Devolver a Coco** respeta el modo del chat. Si estaba en pausa, seguirá en pausa. **Pausar todo** cancela las tareas pendientes, sin retirar envíos ya realizados.
- En **Configuración** se editan el tono, los horarios, las derivaciones y la información pública. En modo borrador el equipo revisa y envía. En automático Coco usa las respuestas de cuenta y los textos aprobados. Ante una pregunta sin respuesta o un tema desactivado o reservado, responde con cortesía y sigue disponible. Para los adjuntos pide texto. Si WhatsApp no confirma un envío, se detiene para evitar duplicados.
- Si la persona pide un operador, se activa una frase de derivación configurada o alguien responde desde el teléfono del Club, la conversación queda para el equipo. La pausa manual y la pausa general se respetan siempre.
- **Prueba** crea un chat interno que no puede salir al teléfono. Usá datos ficticios.
- Usá el canal para atención institucional. No automatices pedidos, pagos, entregas ni recomendaciones médicas. El motor no tiene herramientas del asistente privado ni credenciales de la base de socios.

## Centro de aprendizaje

- **Conocimiento** contiene el catálogo. ADMIN conserva el control de las respuestas, variantes y temas habilitados.
- En los chats, ADMIN y OPERADOR pueden evaluar cada respuesta automática confirmada y cada borrador. El último voto por respuesta cuenta una sola vez. La marca «Debió derivar» registra una omisión para revisión. Para atender la conversación, usá **Tomar chat**.
- **Corregir y enseñar** abre un formulario en blanco. Escribí una pregunta y respuesta generales, sin copiar el chat ni incluir datos personales. Hay controles sobre información de cuenta, números, enlaces, nombres y temas reservados. Pueden quedar datos identificables en un texto libre. Revisá la redacción antes de proponer o aprobar. La propuesta no guarda el remitente, la conversación ni el mensaje original.
- **Correcciones** permite a ADMIN descartar o aprobar. Antes de confirmar, revisá la respuesta actual y el alcance del cambio. Al aprobar se actualiza el catálogo de forma persistente. No se reentrena el modelo, no se habilitan chats, no se modifican consultas privadas ni se envían respuestas anteriores. Para retirar un cambio desactivá la respuesta desde Conocimiento.
- **Simulador** crea una prueba interna con un contacto sin cuenta y sin acceso a WhatsApp. El hilo queda en Chats hasta que se elimine o se reinicie la prueba. Usá datos ficticios. Las pruebas no se evalúan ni se incluyen en las estadísticas.
- **Rendimiento** presenta la semana en curso y el mismo lapso de la anterior. Los informes cerrados abarcan lunes a domingo en horario argentino. El servicio comprueba si hay semanas por cerrar al arrancar y cada 30 minutos. Recupera semanas pendientes tras un apagado. No envía informes externos. Cuando está disponible, el modelo local puede proponer hasta tres cambios a partir de preguntas públicas sin respuesta. Puede sugerir asociarlas a otro grupo o usar una línea de «Información para nuevos socios» como respuesta nueva. Se omite el análisis si hay actividad del motor. Toda sugerencia requiere aprobación.

### Cómo se mide

La medición empieza al instalar el servicio. Las metas todavía no son resultados. Sin muestra se informa «Sin datos». Las calificaciones tardías no reescriben los informes cerrados. El Club puede evaluar mensajes anteriores, sin inventar una medición de tiempo o de calidad histórica.

| Indicador | Objetivo | Cálculo |
| --- | --- | --- |
| Borradores sin cambios | Al menos 85 % | Envíos con el texto original sobre borradores generados, incluidos los no enviados. |
| Automáticas incorrectas | Menos de 2 % | Incorrectas o corregidas sobre automáticas calificadas. Se muestra la cobertura. |
| Repetidas | Menos de 1 % | Marca explícita o coincidencia normalizada con alguna de las últimas cuatro respuestas en 24 h del mismo chat, sobre las automáticas. |
| Derivación | 100 % | Casos que quedaron a cargo del equipo sobre solicitudes de atención humana y derivaciones configuradas de chats activos, más omisiones señaladas por el equipo. No detecta omisiones que nadie identifica. |
| Tiempo del motor | Menos de 10 s | Promedio del procesamiento local desde que comienza hasta generar una respuesta o borrador. Excluye cola, demora y entrega. |

La memoria se calcula con el hilo de cada chat. Muestra tema, respuestas previas, pendientes e intervención humana. No guarda una ficha paralela del socio. La memoria breve pierde el tema después de 24 horas sin actividad. La base SQLite guarda mediciones y propuestas cifradas, con una referencia opaca por respuesta para evitar contar dos veces. La auditoría local registra las acciones del equipo por cuenta. Las mediciones y las decisiones se depuran a las 13 semanas. Desde Rendimiento, ADMIN puede abrir la conversación marcada por pérdida de contexto con una referencia interna. El informe no contiene el texto del chat. Las propuestas pendientes se conservan hasta su revisión y las respuestas aprobadas, hasta que se cambien en el catálogo.

### Catálogo de preguntas y respuestas

- Desde **COCO → Centro de aprendizaje → Conocimiento → Respuestas**, administración puede desactivar o volver a activar cada respuesta y guardar el cambio. Las consultas de cuenta se muestran como descripciones generales. Desactivar una consulta de cuenta evita leer los datos de ese tema. **DESVINCULAR** sigue disponible.
- En **Para revisar** aparecen preguntas públicas sin respuesta aprobada. Usá **Asociar a una respuesta existente** para agrupar una pregunta con otras o **Preparar respuesta nueva** para crear un tema. Revisá el texto y tocá **Guardar catálogo**. Se admiten hasta 20 respuestas personalizadas. No se publican propuestas automáticamente ni se responden mensajes anteriores.
- En **Otras formas de preguntar**, escribí hasta 12 variantes por respuesta, una por renglón. Por ejemplo, «¿Cómo van mis pedidos?» y «Che, ¿qué onda con mi pedido?» comparten la misma consulta. Las variantes heredan el estado de la respuesta. Coco tiene en cuenta las tildes, los signos, algunos saludos y abreviaturas al detectar duplicados. Las preguntas ambiguas requieren contexto.
- **¿Qué variedades hay hoy?** consulta el catálogo con el número del remitente. Cuando la línea institucional está conectada y el socio está activo, verificado y reconocido, Coco informa solo los nombres de las variedades activas con saldo libre. Si el Club exige REPROCANN, se aplica la misma condición de vigencia que en el resumen del portal. Se descuentan las reservas abiertas. La consulta no cambia el estado de los pedidos.
- Si el acceso no se puede verificar, falla la conexión o se usa el simulador, Coco remite al portal privado. Solo informa que no hay stock si la consulta autorizada devuelve una lista vacía. Las respuestas del catálogo se excluyen del contexto del modelo. Desactivar **Disponibilidad** evita la consulta.
- En **Actividad** se cuentan avisos y respuestas de cortesía. Los conteos empiezan al instalar esta versión, se agrupan por tema y excluyen simulaciones. La Mac conserva cifradas hasta 150 entradas de uso reciente. Solo conserva el texto de preguntas formadas íntegramente por palabras de una lista pública. El resto se agrupa sin copiar el texto del chat, la identidad o las respuestas personalizadas del socio.

## WhatsApp personal de cada socio

La línea institucional se vincula por QR una sola vez. Tiene que coincidir con el número de WhatsApp publicado por el Club. La Mac informa el estado cada 20 segundos y la web deja de considerar la línea disponible a los 90 segundos sin conexión.

Coco compara el número de cada chat individual con el padrón en el momento de responder y al abrir el chat en administración. Usa el remitente que identifica el puente. No usa el nombre del perfil, números escritos en el texto ni los últimos dígitos. El padrón admite formatos argentinos con código de área, prefijos internacionales y las formas locales con 0 y 15. Un identificador de WhatsApp sin un número resuelto queda en atención general.

- Cuando el número coincide con una única cuenta activa y verificada, Coco saluda por el primer nombre del padrón. El nombre del perfil de WhatsApp no se usa para identificar al socio. En la bandeja se muestra **Teléfono de socio**.
- **¿Cómo van mis pedidos?** informa cuántos están pendientes de confirmación y cuántos confirmó el Club. Se cuentan los mismos estados activos que en el portal. No se envían artículos, importes, comprobantes, datos de envío ni números de pedido.
- **Armar un pedido** admite frases libres y envía un enlace al borrador del portal. Si el socio indica una variedad y una cantidad, Coco verifica la coincidencia con el catálogo autorizado para ese número. El enlace lleva únicamente la cantidad y la referencia de la variedad reconocida, además del tema. Si la cuenta no está verificada o no hay una coincidencia única, la selección queda a cargo del socio en el portal. Desactivar **Pedidos** también desactiva el enlace para armar uno nuevo.
- Para corregir el borrador en el mismo chat, el socio puede indicar «mejor 15» o «cambiame la variedad» dentro de los 15 minutos siguientes. Se toma como referencia el último enlace de Coco. El portal vuelve a validar la cuenta, el permiso, el cupo y el stock. Solo hay reserva cuando el socio confirma en el portal.
- **Mi cupo**, **Mis comprobantes**, **Mi saldo**, **Mis turnos**, **Envíos** y **Horarios y contacto** abren la consulta correspondiente. Cada consulta se resuelve con la cuenta que inició sesión en el portal.
- **¿Cuándo vence mi REPROCANN?** informa el estado y la fecha que constan en el Club. Calcula los días según la fecha de Buenos Aires. Si no hay fecha, lo aclara. Las repreguntas como **¿Cuánto me queda?** usan el contexto del chat y vuelven a consultar la ficha. El equipo puede leer estas respuestas. Los valores privados se excluyen del contexto del modelo local.
- **Me mudé** o **¿Cómo cambio mi teléfono?** llevan a [Mis datos](https://republicacannabis.com.ar/portal/datos). Cada socio edita y confirma los datos con su propia sesión. Un cambio de domicilio no modifica un pedido anterior.
- Si falta la coincidencia, se comparte el número entre distintos legajos vigentes o el socio desactivó el reconocimiento, Coco ofrece la orientación pública sobre el alta.
- **MI CUENTA** muestra las opciones disponibles y **MIS AVISOS** informa la preferencia de comunicaciones. El reconocimiento no permite abrir una sesión web, cambiar datos de cuenta, realizar operaciones del Club o consultar otro legajo.
- Se puede desactivar con **DESVINCULAR** desde la línea personal incluso en pausa, o en **Portal → Mis datos → WhatsApp con Coco**. La preferencia se conserva hasta que el socio la vuelva a activar desde el portal. No cambia los consentimientos de comunicaciones.

El número identifica la línea que escribió. Mantené el teléfono del legajo al día cuando lo cambies o dejes de usarlo. No compartas claves, documentos ni datos médicos en el chat.

Las operaciones y los comprobantes se mantienen en la web. Consultá la [política de WhatsApp Business](https://business.whatsapp.com/policy?lang=es_LA) sobre bienes regulados antes de definir las respuestas públicas.

## Operación en la Mac

El servicio independiente corre con la imagen fijada de Hermes y usa Ollama en la Mac. Para separar la cola de mensajes de las tareas largas de Nemotron, instalá el modelo de Coco con `ollama pull qwen3:4b-instruct-2507-q4_K_M`. En **Conexiones** se muestra el modelo elegido. En instalaciones anteriores que todavía no tengan Qwen3, el servicio puede usar Nemotron. No publica puertos y no comparte los directorios de OpenClaw ni de Hermes privado. La sesión de dispositivo y SQLite están en el volumen privado de la Mac. Respaldá el volumen y el archivo de claves por separado, con acceso restringido. Los textos de chat se cifran en disco.

El navegador cifra cada solicitud con la clave pública del nodo y recibe la respuesta con una clave efímera. El servidor del Club autentica la cuenta y agrega su rol. El esquema aislado `coco_rele` en Neon mantiene temporalmente los sobres cifrados y metadatos de administración. Se eliminan al responder o al entrar otra petición después del vencimiento. El servicio usa una conexión saliente directa con TLS y LISTEN, sin el pooler. La cuenta técnica accede a ese buzón y a funciones limitadas del esquema. La disponibilidad depende de la Mac, la red y el servicio de base de datos. La conexión activa puede aumentar el uso de cómputo de Neon.

- El despliegue web usa GitHub y Vercel. El servicio de la Mac se actualiza por separado. Desde la raíz del repositorio compilá con `docker build -f coco-local/Dockerfile -t hermes-club-atencion:local .`.
- Para ver el estado, ejecutar `docker compose -p coco-atencion ps` desde `~/Hermes-Club/atencion`. Para una actualización controlada, usar `docker compose -p coco-atencion up -d` desde la misma carpeta. Al reiniciar se descartan trabajos pendientes. Solo persiste la selección explícita para el mismo dispositivo, línea y contacto. Un nuevo QR invalida la selección.
- La configuración de Compose espera `datos/` y `privado/servicio.json` en el directorio del despliegue. El archivo privado contiene claves y una cuenta de base limitada. Nunca subir esos archivos. El esquema y los permisos se crean una sola vez por entorno con `coco-local/rele.sql`. Staging tiene su cuenta, sus claves y su servicio sin acceso a WhatsApp real.
- Después de `rele.sql`, aplicar en orden y una sola vez `coco-local/socios.sql`, `coco-local/padron.sql`, `coco-local/consultas.sql` y `coco-local/disponibilidad.sql` con la variable de psql `rol` del entorno. En instalaciones que ya tienen `consulta_socio`, aplicar solo `disponibilidad.sql` antes de actualizar la imagen. El servicio usa su conexión autenticada para llamar a `coco_rele.disponibilidad(canal, emisor)`. No necesita sesión de personal ni acceso directo a las tablas de socios, pedidos o inventario. Verificar los permisos con `coco-local/test/vinculo.sql` solo en una base local vacía `coco_sandbox` con el esquema de Prisma y el rol de prueba `prueba_coco`.
- Pruebas con `npm test`, `npm run build` y, dentro de `coco-local`, `npm ci --ignore-scripts && npm test`. El recorrido completo de navegador requiere un servicio de pruebas conectado a la base de E2E y `COCO_E2E=1`.
