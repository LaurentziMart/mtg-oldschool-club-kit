// Utilidades compartidas de acceso a D1 para la plataforma del evento.
//
// Todas las tablas del evento llevan prefijo evt_ y no se toca ninguna tabla
// del sitio. Las fechas se guardan SIEMPRE en UTC en formato ISO 8601.

// Identificadores publicos no enumerables.
export function nuevoId() {
  return crypto.randomUUID();
}

export function ahora() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

export function enMinutos(minutos, desde = new Date()) {
  return new Date(desde.getTime() + minutos * 60000).toISOString().replace("T", " ").slice(0, 19);
}

// Lectura tolerante del cuerpo JSON: devuelve null en vez de reventar.
export async function leerJson(request) {
  try {
    const cuerpo = await request.json();
    return cuerpo && typeof cuerpo === "object" ? cuerpo : null;
  } catch {
    return null;
  }
}

export function texto(valor, maximo = 200) {
  const s = String(valor == null ? "" : valor).trim();
  return s.length > maximo ? s.slice(0, maximo) : s;
}

// El evento sobre el que opera la plataforma. Se permite mas de uno en la base
// (para reutilizarla en eventos futuros), pero solo uno esta activo a la vez.
export async function eventoActivo(env) {
  return env.DB.prepare(
    `SELECT * FROM evt_eventos
      WHERE estado IN ('inscripcion','en_curso','top_cut')
      ORDER BY creado_en DESC, rowid DESC LIMIT 1`
  ).first();
}

export async function eventoPorId(env, id) {
  return env.DB.prepare(`SELECT * FROM evt_eventos WHERE id = ?`).bind(id).first();
}

/**
 * El evento sobre el que trabaja administracion.
 *
 * Si se indica un id explicito, manda ese. Es importante: con varios eventos
 * en la base (el sistema se reutiliza en cada evento del club), dar por hecho
 * "el actual" llevaria a dar de alta participantes en el evento equivocado.
 * El id explicito es la via correcta; el implicito solo es comodidad para
 * cuando hay un unico evento en juego.
 */
export async function eventoDeTrabajo(env, idExplicito = null) {
  if (idExplicito) {
    const elegido = await eventoPorId(env, idExplicito);
    if (elegido) return elegido;
    return null;
  }
  const activo = await eventoActivo(env);
  if (activo) return activo;
  return env.DB.prepare(`SELECT * FROM evt_eventos ORDER BY creado_en DESC, rowid DESC LIMIT 1`).first();
}

// Lee el evento indicado en la peticion: ?evento_id=... o { evento_id } del cuerpo.
export function idDePeticion(request, cuerpo = null) {
  if (cuerpo && cuerpo.evento_id) return String(cuerpo.evento_id);
  try {
    return new URL(request.url).searchParams.get("evento_id");
  } catch {
    return null;
  }
}

export async function ajustes(env, eventoId) {
  const { results } = await env.DB.prepare(`SELECT clave, valor FROM evt_ajustes WHERE evento_id = ?`)
    .bind(eventoId)
    .all();
  const salida = {};
  for (const fila of results || []) {
    try {
      salida[fila.clave] = JSON.parse(fila.valor);
    } catch {
      salida[fila.clave] = fila.valor;
    }
  }
  return salida;
}

export async function guardarAjuste(env, eventoId, clave, valor) {
  return env.DB.prepare(
    `INSERT INTO evt_ajustes (evento_id, clave, valor) VALUES (?, ?, ?)
     ON CONFLICT (evento_id, clave) DO UPDATE SET valor = excluded.valor`
  )
    .bind(eventoId, clave, JSON.stringify(valor))
    .run();
}

// Hash de IP para limitar intentos sin guardar la direccion en claro.
export async function hashIp(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "desconocida";
  const semilla = env.SESSION_SECRET || "sin-secreto";
  const datos = new TextEncoder().encode(`${semilla}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", datos);
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 8; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}

/**
 * Registro de auditoria. Nunca debe recibir PIN, cookies ni tokens.
 */
export async function auditar(env, { eventoId = null, actor, accion, entidad = null, entidadId = null, detalle = null, ipHash = null }) {
  try {
    await env.DB.prepare(
      `INSERT INTO evt_auditoria (id, evento_id, actor, accion, entidad, entidad_id, detalle_json, ip_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(nuevoId(), eventoId, actor, accion, entidad, entidadId, detalle ? JSON.stringify(detalle) : null, ipHash)
      .run();
  } catch (e) {
    // La auditoria nunca puede tumbar una operacion legitima del torneo.
    registrar("warn", "auditoria_fallida", { accion, error: String(e && e.message) });
  }
}

// Log estructurado en JSON y solo ASCII, como exige el encargo.
export function registrar(nivel, evento, datos = {}) {
  const linea = {
    ts: new Date().toISOString(),
    nivel,
    servicio: "evento-api",
    evento,
    ...datos,
  };
  const texto = JSON.stringify(linea).replace(/[^\x20-\x7E]/g, "?");
  if (nivel === "error") console.error(texto);
  else if (nivel === "warn") console.warn(texto);
  else console.log(texto);
}
