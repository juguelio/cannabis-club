# COCO y WhatsApp Business

## Vinculación

1. Abrí **COCO → Conexiones** con una cuenta ADMIN u OPERADOR. La Mac del club debe estar encendida y conectada, con Docker Desktop y Ollama activos.
2. Con el teléfono de la asociación en la mano, revisá el aviso y elegí **Generar QR**. El código se presenta solo a la cuenta que lo solicitó y se renueva durante un período breve. No lo reenvíes.
3. En WhatsApp Business entrá a **Configuración → Dispositivos vinculados → Vincular un dispositivo** y escaneá el código desde otra pantalla. Verificá los últimos cuatro dígitos de la línea.
4. La sesión arranca con Coco en pausa. Probá la recepción desde otro teléfono del equipo. Si es necesario desvincularla, entrá en Dispositivos vinculados en el celular de la asociación y cerrá la sesión de Hermes Agent.

El [puente de Hermes](https://hermesagent.com/docs/user-guide/messaging/whatsapp) usa Baileys y WhatsApp Web. Es una conexión no oficial. WhatsApp puede interrumpir el servicio, limitar la cuenta o suspender la línea. No se utiliza la API de Meta.

## Uso

- El rol OPERADOR puede vincular la línea, ver el estado y cancelar su propio intento. ADMIN también accede a chats, configuración y respuestas. El resto de los roles no accede a COCO.
- La bandeja guarda los chats individuales que reciba el puente a partir de la vinculación. El historial anterior, los grupos y los archivos quedan en el teléfono.
- **Tomar chat** cancela el trabajo en curso y asigna la conversación al administrador. Al contestar desde el celular, el mensaje de la cuenta también pausa el chat cuando lo recibe el puente. **Devolver a Coco** permite atender la próxima consulta. **Pausar todo** cancela las tareas pendientes, sin retirar envíos ya realizados.
- En **Configuración** se editan el tono, los horarios, las derivaciones y la información pública. En modo borrador el equipo revisa y envía. En automático solo se puede elegir una respuesta aprobada. El cambio de modo pausa a Coco. Si un envío no se confirma, revisá el celular antes de repetirlo.
- **Prueba** crea un chat interno que no puede salir al teléfono. Usá datos ficticios.
- Usá el canal para atención institucional. No automatices pedidos, pagos, entregas ni recomendaciones médicas. El motor no tiene herramientas del asistente privado ni credenciales de la base de socios.

## Operación en la Mac

El servicio independiente corre con la imagen fijada de Hermes y usa Ollama local con Nemotron. No publica puertos y no comparte los directorios de OpenClaw ni de Hermes privado. La sesión de dispositivo y SQLite están en el volumen privado de la Mac. Respaldá el volumen y el archivo de claves por separado, con acceso restringido. Los textos de chat se cifran en disco.

El navegador cifra cada solicitud con la clave pública del nodo y recibe la respuesta con una clave efímera. El servidor del Club autentica la cuenta y agrega su rol. El esquema aislado `coco_rele` en Neon mantiene temporalmente los sobres cifrados y metadatos de administración. Se eliminan al responder o al entrar otra petición después del vencimiento. El servicio usa una conexión saliente directa con TLS y LISTEN, sin el pooler. La cuenta técnica solo accede a ese buzón. La disponibilidad depende de la Mac, la red y el servicio de base de datos. La conexión activa puede aumentar el uso de cómputo de Neon.

- El despliegue web usa GitHub y Vercel. El servicio de la Mac se actualiza por separado. Desde la raíz del repositorio compilá con `docker build -f coco-local/Dockerfile -t hermes-club-atencion:local .`.
- Para ver el estado, ejecutar `docker compose -p coco-atencion ps` desde `~/Hermes-Club/atencion`. Para una actualización controlada, usar `docker compose -p coco-atencion up -d` desde la misma carpeta. Reiniciar el servicio deja la automatización en pausa.
- La configuración de Compose espera `datos/` y `privado/servicio.json` en el directorio del despliegue. El archivo privado contiene claves y una cuenta de base limitada. Nunca subir esos archivos. El esquema y los permisos se crean una sola vez por entorno con `coco-local/rele.sql`. Staging tiene su cuenta, sus claves y su servicio sin acceso a WhatsApp real.
- Pruebas con `npm test`, `npm run build` y, dentro de `coco-local`, `npm ci --ignore-scripts && npm test`. El recorrido completo de navegador requiere un servicio de pruebas conectado a la base de E2E y `COCO_E2E=1`.
