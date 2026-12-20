// Autenticacion de la extension de Chrome que publica en WhatsApp.
//
// El organizador "vincula" la extension desde la mesa de control: se genera un
// token de 256 bits, se muestra una sola vez y se pega en la extension. En la
// base solo se guarda su SHA-256, asociado a UN evento. Vincular de nuevo
// invalida el token anterior.

import { ajustes, guardarAjuste, eventoPorId } from "./db.js";
import { generarToken, hashToken, tokenDePeticion } from "./token.js";

const CLAVE_AJUSTE = "agente_token_hash";

export async function vincularAgente(env, eventoId) {
  const token = generarToken();
  await guardarAjuste(env, eventoId, CLAVE_AJUSTE, await hashToken(token));
  return token;
}

export async function desvincularAgente(env, eventoId) {
  await guardarAjuste(env, eventoId, CLAVE_AJUSTE, null);
}

export async function agenteVinculado(env, eventoId) {
  const config = await ajustes(env, eventoId);
  return Boolean(config[CLAVE_AJUSTE]);
}

/**
 * Devuelve el evento al que pertenece el token de la extension, o lanza un
 * 401. El token solo sirve para su evento: no da acceso a nada mas.
 */
export async function exigirAgente(request, env) {
  const token = tokenDePeticion(request);
  if (!token) throw respuesta401("Falta el token de la extension");

  const hash = await hashToken(token);
  const fila = await env.DB.prepare(
    `SELECT evento_id FROM evt_ajustes WHERE clave = ? AND valor = ?`
  )
    .bind(CLAVE_AJUSTE, JSON.stringify(hash))
    .first();
  if (!fila) throw respuesta401("Token de la extension no valido. Vuelve a vincularla desde la mesa de control.");

  const evento = await eventoPorId(env, fila.evento_id);
  if (!evento || evento.estado === "archivado") {
    throw respuesta401("El evento vinculado a la extension ya no esta activo");
  }
  return evento;
}

function respuesta401(mensaje) {
  return new Response(JSON.stringify({ error: mensaje, codigo: "agente_no_autorizado" }), {
    status: 401,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
