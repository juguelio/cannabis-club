FROM nousresearch/hermes-agent@sha256:9f8dd7b15c93167a77a9fc0b72eca822d1ff35c322f5cdd0381c3bb18ca3d312 AS dependencias
WORKDIR /opt/hermes/scripts/whatsapp-bridge
RUN npm ci --no-fund --no-audit --ignore-scripts && node -e "import('@whiskeysockets/baileys')"
# Solo entran mensajes individuales. Mantener los adjuntos en el teléfono.
RUN node --input-type=module -e 'import fs from "node:fs"; const file="bridge.js", src=fs.readFileSync(file,"utf8"); const out=src.replace(/downloadMedia: async .*downloadMediaMessage.*\n/, "downloadMedia: undefined,\n"); if(src===out)throw Error("Revisar versión del puente de Hermes");fs.writeFileSync(file,out)' && node --check bridge.js
WORKDIR /srv/coco
COPY coco-local/package.json coco-local/package-lock.json ./
RUN npm ci --ignore-scripts --no-fund --no-audit
FROM dependencias
COPY src/lib/coco/rules.ts src/lib/coco/portal.ts src/lib/coco/visits.ts /srv/src/lib/coco/
COPY src/lib/variedad-rules.ts /srv/src/lib/variedad-rules.ts
RUN ln -s /srv/coco/node_modules /srv/src/node_modules
COPY coco-local/*.mjs ./
ENTRYPOINT ["/usr/local/bin/node","/srv/coco/main.mjs"]
CMD []
