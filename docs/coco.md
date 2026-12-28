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
- Para responder o preparar un borrador, Coco lee en la Mac el hilo de esa línea y ese contacto. Tiene en cuenta los mensajes enviados por partes y las respuestas de Coco, del operador y del celular. La paginación de la bandeja no limita la lectura. Si la charla es muy larga, Nemotron recibe la parte reciente y extractos relevantes del resto.
- Se omiten adjuntos, instrucciones de desvinculación y envíos fallidos o sin confirmar. Las consultas reservadas se marcan sin su contenido. De las respuestas de cuenta solo se conserva el tema para el modelo. El historial sirve para interpretar la pregunta, sin autorizar acciones ni aportar datos del padrón.
- **Tomar chat** cancela el trabajo en curso y asigna la conversación a quien la tomó. Al contestar desde el celular, el mensaje de la cuenta también pausa el chat cuando lo recibe el puente. **Devolver a Coco** respeta el modo del chat. Si estaba en pausa, seguirá en pausa. **Pausar todo** cancela las tareas pendientes, sin retirar envíos ya realizados.
- En **Configuración** se editan el tono, los horarios, las derivaciones y la información pública. En modo borrador el equipo revisa y envía. En automático Coco usa las respuestas de cuenta y los textos aprobados. Ante una pregunta sin respuesta o un tema desactivado o reservado, responde con cortesía y sigue disponible. Para los adjuntos pide texto. Si WhatsApp no confirma un envío, se detiene para evitar duplicados.
- Si la persona pide un operador, se activa una frase de derivación configurada o alguien responde desde el teléfono del Club, la conversación queda para el equipo. La pausa manual y la pausa general se respetan siempre.
- **Prueba** crea un chat interno que no puede salir al teléfono. Usá datos ficticios.
- Usá el canal para atención institucional. No automatices pedidos, pagos, entregas ni recomendaciones médicas. El motor no tiene herramientas del asistente privado ni credenciales de la base de socios.

## Catálogo de preguntas y respuestas

- Desde **COCO → Catálogo → Respuestas**, administración puede desactivar o volver a activar cada respuesta y guardar el cambio. Las consultas de cuenta se muestran como descripciones generales. Desactivar una consulta de cuenta evita leer los datos de ese tema. **DESVINCULAR** sigue disponible.
- En **Para revisar** aparecen preguntas públicas sin respuesta aprobada. Usá **Asociar a una respuesta existente** para agrupar una pregunta con otras o **Preparar respuesta nueva** para crear un tema. Revisá el texto y tocá **Guardar catálogo**. Se admiten hasta 20 respuestas personalizadas. No se publican propuestas automáticamente ni se responden mensajes anteriores.
- En **Otras formas de preguntar**, escribí hasta 12 variantes por respuesta, una por renglón. Por ejemplo, «¿Cómo van mis pedidos?» y «Che, ¿qué onda con mi pedido?» comparten la misma consulta. Las variantes heredan el estado de la respuesta. Coco tiene en cuenta las tildes, los signos, algunos saludos y abreviaturas al detectar duplicados. Las preguntas ambiguas requieren contexto.
- Las preguntas sobre disponibilidad comparten un aviso de privacidad en WhatsApp. Los socios con acceso al catálogo pueden ver el resumen de Coco dentro de **Variedades disponibles** en su portal. El resumen utiliza el saldo libre del catálogo, sin replicar el inventario en WhatsApp.
- En **Actividad** se cuentan avisos y respuestas de cortesía. Los conteos empiezan al instalar esta versión, se agrupan por tema y excluyen simulaciones. La Mac conserva cifradas hasta 150 entradas de uso reciente. Solo conserva el texto de preguntas formadas íntegramente por palabras de una lista pública. El resto se agrupa sin copiar el texto del chat, la identidad o las respuestas personalizadas del socio.

## WhatsApp personal de cada socio

La línea institucional se vincula por QR una sola vez. Tiene que coincidir con el número de WhatsApp publicado por el Club. La Mac informa el estado cada 20 segundos y la web deja de considerar la línea disponible a los 90 segundos sin conexión.

Coco compara el número de cada chat individual con el padrón en el momento de responder y al abrir el chat en administración. Usa el remitente que identifica el puente. No usa el nombre del perfil, números escritos en el texto ni los últimos dígitos. El padrón admite formatos argentinos con código de área, prefijos internacionales y las formas locales con 0 y 15. Un identificador de WhatsApp sin un número resuelto queda en atención general.

- Cuando el número coincide con una única cuenta activa y verificada, Coco saluda por el primer nombre del padrón. El nombre del perfil de WhatsApp no se usa para identificar al socio. En la bandeja se muestra **Teléfono de socio**.
- **¿Cómo van mis pedidos?** informa cuántos están pendientes de confirmación y cuántos confirmó el Club. Se cuentan los mismos estados activos que en el portal. No se envían artículos, importes, comprobantes, datos de envío ni números de pedido.
- **¿Cuándo vence mi REPROCANN?** informa el estado y la fecha que constan en el Club. Calcula los días según la fecha de Buenos Aires. Si no hay fecha, lo aclara. Las repreguntas como **¿Cuánto me queda?** usan el contexto del chat y vuelven a consultar la ficha. El equipo puede leer estas respuestas. Los valores privados se excluyen del contexto de Nemotron.
- **Me mudé** o **¿Cómo cambio mi teléfono?** llevan a [Mis datos](https://republicacannabis.com.ar/portal/datos). Cada socio edita y confirma los datos con su propia sesión. Un cambio de domicilio no modifica un pedido anterior.
- Si falta la coincidencia, se comparte el número entre distintos legajos vigentes o el socio desactivó el reconocimiento, Coco ofrece la orientación pública sobre el alta.
- **MI CUENTA** muestra las opciones disponibles y **MIS AVISOS** informa la preferencia de comunicaciones. El reconocimiento no permite abrir una sesión web, cambiar datos de cuenta, realizar operaciones del Club o consultar otro legajo.
- Se puede desactivar con **DESVINCULAR** desde la línea personal incluso en pausa, o en **Portal → Mis datos → WhatsApp con Coco**. La preferencia se conserva hasta que el socio la vuelva a activar desde el portal. No cambia los consentimientos de comunicaciones.

El número identifica la línea que escribió. Mantené el teléfono del legajo al día cuando lo cambies o dejes de usarlo. No compartas claves, documentos ni datos médicos en el chat.

Las operaciones y los comprobantes se mantienen en la web. Consultá la [política de WhatsApp Business](https://business.whatsapp.com/policy?lang=es_LA) sobre bienes regulados antes de definir las respuestas públicas.

## Operación en la Mac

El servicio independiente corre con la imagen fijada de Hermes y usa Ollama local con Nemotron. No publica puertos y no comparte los directorios de OpenClaw ni de Hermes privado. La sesión de dispositivo y SQLite están en el volumen privado de la Mac. Respaldá el volumen y el archivo de claves por separado, con acceso restringido. Los textos de chat se cifran en disco.

El navegador cifra cada solicitud con la clave pública del nodo y recibe la respuesta con una clave efímera. El servidor del Club autentica la cuenta y agrega su rol. El esquema aislado `coco_rele` en Neon mantiene temporalmente los sobres cifrados y metadatos de administración. Se eliminan al responder o al entrar otra petición después del vencimiento. El servicio usa una conexión saliente directa con TLS y LISTEN, sin el pooler. La cuenta técnica accede a ese buzón y a funciones limitadas del esquema. La disponibilidad depende de la Mac, la red y el servicio de base de datos. La conexión activa puede aumentar el uso de cómputo de Neon.

- El despliegue web usa GitHub y Vercel. El servicio de la Mac se actualiza por separado. Desde la raíz del repositorio compilá con `docker build -f coco-local/Dockerfile -t hermes-club-atencion:local .`.
- Para ver el estado, ejecutar `docker compose -p coco-atencion ps` desde `~/Hermes-Club/atencion`. Para una actualización controlada, usar `docker compose -p coco-atencion up -d` desde la misma carpeta. Al reiniciar se descartan trabajos pendientes. Solo persiste la selección explícita para el mismo dispositivo, línea y contacto. Un nuevo QR invalida la selección.
- La configuración de Compose espera `datos/` y `privado/servicio.json` en el directorio del despliegue. El archivo privado contiene claves y una cuenta de base limitada. Nunca subir esos archivos. El esquema y los permisos se crean una sola vez por entorno con `coco-local/rele.sql`. Staging tiene su cuenta, sus claves y su servicio sin acceso a WhatsApp real.
- Después de `rele.sql`, aplicar en orden y una sola vez `coco-local/socios.sql`, `coco-local/padron.sql` y `coco-local/consultas.sql` con la variable de psql `rol` del entorno. El rol de la Mac puede informar presencia y resolver la coincidencia y ejecutar consultas acotadas por línea y remitente. No tiene lectura directa de socios, pedidos ni exclusiones. Verificar los permisos con `coco-local/test/vinculo.sql` solo en una base local vacía `coco_sandbox` con el esquema de Prisma y el rol de prueba `prueba_coco`.
- Pruebas con `npm test`, `npm run build` y, dentro de `coco-local`, `npm ci --ignore-scripts && npm test`. El recorrido completo de navegador requiere un servicio de pruebas conectado a la base de E2E y `COCO_E2E=1`.
