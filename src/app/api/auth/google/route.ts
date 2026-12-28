import { NextResponse } from "next/server";
import { portalSearch, portalTarget } from "@/lib/coco/portal";
import { baseUrlDelFlujo, destinoDelFlujoGoogle, origenDelPedido } from "@/lib/google-base";
import {
  OAUTH_COOKIE,
  OAUTH_TTL_SECONDS,
  authorizationUrl,
  googleConfig,
  newNonce,
  pkcePair,
  sealState,
} from "@/lib/google";

/** Arranca el ingreso con Google. Si no está configurado, no rompe: vuelve al login con aviso. */
export async function GET(req: Request) {
  const cfg = googleConfig();
  const url = new URL(req.url);
  const target = portalTarget(url.searchParams);
  const search = portalSearch(target);
  const pedido = origenDelPedido(url, req.headers);
  // Google sólo acepta el `redirect_uri` de los hosts registrados en su consola; en los demás
  // (`.org.ar`, un deploy con hash) responde `400 redirect_uri_mismatch` y el socio ve «Acceso
  // bloqueado». El navegador va primero al canónico para que la cookie de `state` quede **ahí**:
  // mover sólo el `redirect_uri` dejaría la cookie en el host viejo y el ingreso moriría igual.
  const salto = destinoDelFlujoGoogle(pedido, process.env.APP_BASE_URL);
  if (salto) return NextResponse.redirect(salto + search, 307);

  // La base sale del pedido cuando el host es de la app: la cookie de `state` se guarda en ese host y
  // Google tiene que volver al mismo, si no la cookie no viaja y el ingreso se cae.
  const base = baseUrlDelFlujo(pedido, process.env.APP_BASE_URL);
  if (!cfg) return NextResponse.redirect(`${base}/login?error=google_no_configurado` + search.replace("?", "&"), 302);

  const { verifier, challenge } = pkcePair();
  const nonce = newNonce();
  const sealed = await sealState(nonce, verifier, target);

  // La cookie se setea sobre la respuesta: es la que se va a Google y la que tiene que volver con el socio.
  const response = NextResponse.redirect(authorizationUrl(cfg, base, nonce, challenge), 302);
  response.cookies.set(OAUTH_COOKIE, sealed, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    // `path: "/"`: con `/api/auth/google` alcanzaba para el callback, pero cualquier cambio de ruta o un
    // salto de host dejaba la cookie fuera de alcance. La cookie de un flujo de 10 minutos no molesta en `/`.
    path: "/",
    maxAge: OAUTH_TTL_SECONDS,
  });
  return response;
}
