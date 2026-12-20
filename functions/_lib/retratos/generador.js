// Autenticacion del generador de retratos: el programa del portatil con la
// GPU (agente-retratos/) que pinta con ComfyUI.
//
// Igual que la extension de WhatsApp pero con su PROPIO codigo: vincular uno no
// invalida el otro, y el codigo del generador solo sirve para reclamar y
// entregar retratos. En la base solo se guarda su SHA-256.
//
// El codigo es GLOBAL (migracion 008): se vincula una vez y el generador pinta
// los retratos de todos los eventos que no esten archivados. Los codigos de un
// solo evento de antes siguen valiendo para ese evento.

import { ajustes, guardarAjuste, eventoPorId } from "../evento/db.js";
import { generarToken, hashToken, tokenDePeticion } from "../evento/token.js";

const CLAVE_AJUSTE = "generador_token_hash";

/** Codigo nuevo para todos los eventos. Invalida el anterior. */
export async function vincularGenerador(env) {
  const token = generarToken();
  await env.DB.prepare(
    `INSERT INTO evt_generador_global (id, token_hash, creado_en) VALUES ('global', ?, datetime('now'))
       ON CONFLICT (id) DO UPDATE SET token_hash = excluded.token_hash, creado_en = excluded.creado_en, visto_en = NULL`
  )
    .bind(await hashToken(token))
    .run();
  return token;
}

/** Quita el codigo global y el de este evento, si lo tenia de antes. */
export async function desvincularGenerador(env, eventoId) {
  await env.DB.prepare(`DELETE FROM evt_generador_global WHERE id = 'global'`).run();
  if (eventoId) await guardarAjuste(env, eventoId, CLAVE_AJUSTE, null);
}

export async function generadorVinculado(env, eventoId) {
  const global = await env.DB.prepare(`SELECT 1 AS si FROM evt_generador_global WHERE id = 'global'`).first();
  if (global) return true;
  const config = await ajustes(env, eventoId);
  return Boolean(config[CLAVE_AJUSTE]);
}

/**
 * Los eventos que atiende el codigo de la peticion, o lanza un 401.
 * Global: todos los no archivados, del mas reciente al mas antiguo.
 */
export async function eventosDelGenerador(request, env) {
  const token = tokenDePeticion(request);
  if (!token) throw respuesta401("Falta el codigo del generador");
  const hash = await hashToken(token);

  const global = await env.DB.prepare(`SELECT 1 AS si FROM evt_generador_global WHERE id = 'global' AND token_hash = ?`)
    .bind(hash)
    .first();
  if (global) {
    const { results } = await env.DB.prepare(
      `SELECT * FROM evt_eventos WHERE estado <> 'archivado' ORDER BY fecha DESC, creado_en DESC`
    ).all();
    return results || [];
  }

  const fila = await env.DB.prepare(`SELECT evento_id FROM evt_ajustes WHERE clave = ? AND valor = ?`)
    .bind(CLAVE_AJUSTE, JSON.stringify(hash))
    .first();
  if (!fila) throw respuesta401("Codigo del generador no valido. Vuelve a vincularlo desde la mesa de control.");
  const evento = await eventoPorId(env, fila.evento_id);
  if (!evento || evento.estado === "archivado") throw respuesta401("El evento vinculado al generador ya no esta activo");
  return [evento];
}

/**
 * El evento de un trabajo que puede tocar el codigo de la peticion, o lanza
 * un 401 (codigo no valido) o un 404 (el trabajo no es de sus eventos).
 */
export async function exigirGenerador(request, env, trabajoId) {
  const eventos = await eventosDelGenerador(request, env);
  if (eventos.length === 1 && !trabajoId) return eventos[0];
  const fila = trabajoId
    ? await env.DB.prepare(`SELECT evento_id FROM evt_trabajos WHERE id = ?`).bind(String(trabajoId)).first()
    : null;
  const evento = fila && eventos.find((e) => e.id === fila.evento_id);
  if (!evento) {
    throw new Response(JSON.stringify({ error: "Trabajo no encontrado" }), {
      status: 404,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  return evento;
}

function respuesta401(mensaje) {
  return new Response(JSON.stringify({ error: mensaje, codigo: "generador_no_autorizado" }), {
    status: 401,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
