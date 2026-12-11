/**
 * Quién puede quedarse con un email que ya está tomado cuando el club da acceso al portal.
 *
 * Caso real (11/12, legajo 46): el club cargó una socia a mano y al darle la clave temporal recibió
 * «Ese email ya lo usa otra cuenta». Lo que había era una cuenta huérfana: alguien empezó el alta con
 * Google, el email quedó reservado, y la cuenta nunca se activó ni se vinculó a un legajo. Bloquear el
 * acceso por eso deja a la socia sin portal y al club sin salida.
 *
 * Se adopta sólo lo que está abandonado: sin legajo asignado y sin clave. Si la cuenta ya es de otro
 * legajo, o ya tiene clave y actividad, el email está realmente en uso y hay que decirlo.
 */

export type CuentaExistente = {
  memberId: string | null;
  passwordHash: string | null;
  active: boolean;
};

/** ¿Es una cuenta que quedó a mitad de camino y puede pasar a nombre de este legajo? */
export function puedeAdoptarCuenta(cuenta: CuentaExistente | null | undefined) {
  if (!cuenta) return false;
  return cuenta.memberId === null && cuenta.passwordHash === null;
}

/** Qué se le dice al club cuando el email no se puede usar. */
export function motivoEmailTomado(cuenta: CuentaExistente & { legajo?: number | null }) {
  if (cuenta.memberId && cuenta.legajo) {
    return `Ese email ya está en uso por el legajo ${cuenta.legajo}. Si es la misma persona, unificá los legajos antes de dar el acceso.`;
  }
  if (cuenta.passwordHash)
    return "Ese email ya tiene una cuenta con clave en el club. Si la persona no la recuerda, renová la clave desde ese mismo legajo.";
  return "Ese email ya lo usa otra cuenta activa del club.";
}
