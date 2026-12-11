/**
 * Qué se le dice a alguien cuando no puede entrar, y qué se guarda para poder diagnosticarlo después.
 *
 * Regla que costó caro aprender: el mensaje tiene que decir **qué hacer**, no sólo que falló. Medido en
 * producción el 11/12: cuatro personas sin cuenta probaron la clave seis veces cada una (el caso más
 * repetido, `nanoteo2023@outlook.com`, 6 intentos en dos días) y una socia con cuenta de Google también
 * probó la clave tres veces. Todas recibían «Email o contraseña incorrectos» y ninguna tenía forma de
 * saber que las cuentas del club se crean con Google.
 *
 * El texto es el mismo para «no existe la cuenta» y «la clave no coincide» a propósito: distinguirlos
 * convierte el login en un buscador de emails registrados. La salida se ofrece igual en los dos casos.
 */

/** Por qué falló el intento. Se guarda en `AuditLog` para poder mirar los casos sin adivinar. */
export type CausaDeFallo = "sin_cuenta" | "sin_clave" | "clave_mala" | "inactiva" | "sin_legajo" | "clave_vencida";

/** Se muestra igual si el email no existe o si la clave no coincide. */
export const CREDENCIALES = "Email o contraseña incorrectos. Si es tu primera vez, creá tu cuenta con «Continuar con Google».";

/** La cuenta existe pero se creó con Google: nunca va a tener una clave válida. */
export function mensajeSinClave(activa: boolean) {
  return activa
    ? "Esa cuenta se creó con Google y no tiene clave: entrá con «Continuar con Google»."
    : "Esa cuenta se creó con Google y tu alta quedó a mitad de camino. Entrá con «Continuar con Google» y completá tus datos.";
}

/** La clave era correcta: recién acá se puede decir qué falta. */
export const CUENTA_INACTIVA = "Tu cuenta todavía no está habilitada. El club tiene que aprobarla.";
export const SIN_LEGAJO = "Tu cuenta no está vinculada a ningún legajo del padrón. Pedí el alta en la secretaría.";
export const CLAVE_VENCIDA = "Esa clave temporal venció. Pedí una nueva en la secretaría del club.";

/** Dónde se crea la cuenta: va debajo del formulario, que es donde la gente se traba. */
export const ALTA_CON_GOOGLE =
  "¿Es tu primera vez? Creá tu cuenta con «Continuar con Google»: el alta se hace así y no necesita clave.";
