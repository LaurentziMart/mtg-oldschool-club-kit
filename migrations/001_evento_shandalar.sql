-- =====================================================================
--  Evento Shandalar - esquema adicional para D1
-- =====================================================================
--
--  REGLAS DE SEGURIDAD DE ESTA MIGRACION
--
--  1. Es ESTRICTAMENTE ADITIVA. No hay ningun DROP, ALTER, DELETE ni
--     UPDATE sobre nada. No toca posts, events, galleries, photos,
--     signups ni media.
--  2. Todas las tablas nuevas llevan el prefijo evt_ para que sea
--     imposible colisionar con una tabla existente o futura del sitio.
--  3. Todo es CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS,
--     asi que se puede ejecutar varias veces sin efecto.
--  4. No contiene datos sembrados: el evento se crea desde el panel.
--
--  Ejecutar en local:   npm run evt:db:local
--  Ejecutar en remoto:  npm run evt:db:remote
--
--  Fechas SIEMPRE en UTC (ISO 8601). Los identificadores publicos son
--  UUID v4 generados con crypto.randomUUID() en las Functions, para que
--  no sean enumerables.
-- =====================================================================

-- Sin "PRAGMA foreign_keys = ON": D1 aplica siempre las claves foraneas y
-- en remoto puede no admitir ese PRAGMA.

-- ---------------------------------------------------------------------
--  EVENTO Y CONFIGURACION
-- ---------------------------------------------------------------------
-- Un evento del club puede tener (o no) una plataforma de torneo asociada.
-- evento_web_id enlaza opcionalmente con la tabla events ya existente,
-- para que el evento siga apareciendo en la web publica como hasta ahora.
CREATE TABLE IF NOT EXISTS evt_eventos (
  id             TEXT PRIMARY KEY,
  evento_web_id  INTEGER,                     -- events.id (opcional, sin FK dura)
  nombre         TEXT NOT NULL,
  fecha          TEXT,                        -- ISO 8601 UTC
  direccion      TEXT,
  zona_horaria   TEXT NOT NULL DEFAULT 'Europe/Madrid',
  formato        TEXT NOT NULL DEFAULT 'Old School 93/94',
  estado         TEXT NOT NULL DEFAULT 'preparacion'
                 CHECK (estado IN ('preparacion','inscripcion','en_curso','top_cut','finalizado','archivado')),
  semilla        TEXT NOT NULL,               -- semilla persistida del torneo
  creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_evt_eventos_estado ON evt_eventos (estado, fecha DESC);

-- Configuracion editable desde administracion. Nada de esto vive en codigo.
CREATE TABLE IF NOT EXISTS evt_ajustes (
  evento_id  TEXT NOT NULL,
  clave      TEXT NOT NULL,
  valor      TEXT,                            -- JSON o escalar en texto
  PRIMARY KEY (evento_id, clave),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
--  PARTICIPANTES, IDENTIDAD Y SESIONES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evt_participantes (
  id               TEXT PRIMARY KEY,
  evento_id        TEXT NOT NULL,
  nombre           TEXT NOT NULL,
  alias            TEXT,
  pin_hash         TEXT NOT NULL,             -- PBKDF2-SHA256, nunca el PIN
  pin_salt         TEXT NOT NULL,
  pin_iteraciones  INTEGER NOT NULL,
  pin_version      INTEGER NOT NULL DEFAULT 1,
  estado           TEXT NOT NULL DEFAULT 'activo'
                   CHECK (estado IN ('activo','retirado','excluido')),
  -- Consentimientos explicitos, por defecto denegados.
  consiente_foto        INTEGER NOT NULL DEFAULT 0,
  consiente_whatsapp    INTEGER NOT NULL DEFAULT 0,
  excluido_reconocimiento INTEGER NOT NULL DEFAULT 0,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta   TEXT,
  creado_en        TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en   TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_participantes_evento ON evt_participantes (evento_id, estado, nombre);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_participantes_nombre ON evt_participantes (evento_id, nombre);

CREATE TABLE IF NOT EXISTS evt_sesiones (
  id             TEXT PRIMARY KEY,            -- identificador aleatorio de sesion
  participante_id TEXT NOT NULL,
  creada_en      TEXT NOT NULL DEFAULT (datetime('now')),
  expira_en      TEXT NOT NULL,
  revocada_en    TEXT,
  user_agent     TEXT,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_sesiones_participante ON evt_sesiones (participante_id, expira_en DESC);

-- Fotografia de referencia. El binario va a evt_medios (o a R2 cuando se active).
CREATE TABLE IF NOT EXISTS evt_fotos (
  id             TEXT PRIMARY KEY,
  participante_id TEXT NOT NULL,
  medio_id       TEXT NOT NULL,
  es_principal   INTEGER NOT NULL DEFAULT 1,
  estado         TEXT NOT NULL DEFAULT 'pendiente_validacion'
                 CHECK (estado IN ('pendiente_validacion','valida','rechazada','borrada')),
  motivo_rechazo TEXT,
  ancho          INTEGER,
  alto           INTEGER,
  creada_en      TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_fotos_participante ON evt_fotos (participante_id, es_principal DESC);

-- Binarios propios del evento, separados de la tabla media del sitio para no
-- mezclar fotos de personas con imagenes publicas del blog.
CREATE TABLE IF NOT EXISTS evt_medios (
  id             TEXT PRIMARY KEY,
  evento_id      TEXT NOT NULL,
  tipo_contenido TEXT NOT NULL,
  bytes          BLOB,                        -- null si vive en R2
  clave_r2       TEXT,                        -- ruta en R2 cuando este activo
  tamano         INTEGER,
  hash_sha256    TEXT,
  privado        INTEGER NOT NULL DEFAULT 1,
  creado_en      TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_medios_evento ON evt_medios (evento_id, creado_en DESC);

-- ---------------------------------------------------------------------
--  QUIZ
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evt_preguntas (
  id           TEXT PRIMARY KEY,
  evento_id    TEXT,                          -- null = banco global reutilizable
  enunciado    TEXT NOT NULL,
  imagen_medio_id TEXT,
  categoria    TEXT NOT NULL DEFAULT 'general',
  dificultad   INTEGER NOT NULL DEFAULT 2 CHECK (dificultad BETWEEN 1 AND 3),
  estado       TEXT NOT NULL DEFAULT 'borrador'
               CHECK (estado IN ('borrador','revisada','retirada')),
  fuente       TEXT,
  creada_en    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_evt_preguntas_uso ON evt_preguntas (estado, categoria, dificultad);

CREATE TABLE IF NOT EXISTS evt_opciones (
  id          TEXT PRIMARY KEY,
  pregunta_id TEXT NOT NULL,
  texto       TEXT NOT NULL,
  correcta    INTEGER NOT NULL DEFAULT 0,
  orden       INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (pregunta_id) REFERENCES evt_preguntas (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_opciones_pregunta ON evt_opciones (pregunta_id, orden);

-- Un intento por participante, salvo reapertura auditada del organizador.
CREATE TABLE IF NOT EXISTS evt_intentos (
  id              TEXT PRIMARY KEY,
  participante_id TEXT NOT NULL,
  estado          TEXT NOT NULL DEFAULT 'en_curso'
                  CHECK (estado IN ('en_curso','terminado','anulado')),
  aciertos        INTEGER,
  total           INTEGER NOT NULL DEFAULT 10,
  iniciado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  terminado_en    TEXT,
  reabierto_por   TEXT,
  reabierto_en    TEXT,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
-- Impide dos intentos vivos a la vez para la misma persona.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_intento_vivo
  ON evt_intentos (participante_id) WHERE estado IN ('en_curso','terminado');

-- Las 10 preguntas quedan fijadas al empezar, con el orden de opciones ya
-- barajado y guardado: recargar la pagina no puede cambiar nada.
CREATE TABLE IF NOT EXISTS evt_intento_preguntas (
  id           TEXT PRIMARY KEY,
  intento_id   TEXT NOT NULL,
  pregunta_id  TEXT NOT NULL,
  orden        INTEGER NOT NULL,
  orden_opciones TEXT NOT NULL,               -- JSON con los ids de opcion barajados
  FOREIGN KEY (intento_id) REFERENCES evt_intentos (id) ON DELETE CASCADE,
  FOREIGN KEY (pregunta_id) REFERENCES evt_preguntas (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_intento_pregunta_unica ON evt_intento_preguntas (intento_id, pregunta_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_intento_pregunta_orden ON evt_intento_preguntas (intento_id, orden);

CREATE TABLE IF NOT EXISTS evt_respuestas (
  id                   TEXT PRIMARY KEY,
  intento_pregunta_id  TEXT NOT NULL,
  opcion_id            TEXT,
  correcta             INTEGER,
  respondida_en        TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (intento_pregunta_id) REFERENCES evt_intento_preguntas (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_respuesta_unica ON evt_respuestas (intento_pregunta_id);

-- ---------------------------------------------------------------------
--  PERSONAJES
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evt_niveles (
  id            TEXT PRIMARY KEY,
  evento_id     TEXT NOT NULL,
  nombre        TEXT NOT NULL,
  aciertos_min  INTEGER NOT NULL,
  aciertos_max  INTEGER NOT NULL,
  orden         INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_niveles_evento ON evt_niveles (evento_id, orden);

CREATE TABLE IF NOT EXISTS evt_personajes (
  id                TEXT PRIMARY KEY,
  nivel_id          TEXT NOT NULL,
  nombre            TEXT NOT NULL,
  scryfall_id       TEXT,
  carta_nombre      TEXT,
  artista           TEXT,
  coleccion         TEXT,
  anio              INTEGER,
  url_original      TEXT,
  art_crop_medio_id TEXT,
  prompt            TEXT NOT NULL DEFAULT '',
  negative_prompt   TEXT NOT NULL DEFAULT '',
  fuerza_identidad  REAL NOT NULL DEFAULT 0.75,
  fuerza_estilo     REAL NOT NULL DEFAULT 0.65,
  workflow          TEXT NOT NULL DEFAULT 'group_v1',
  habilitado        INTEGER NOT NULL DEFAULT 1,
  creado_en         TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (nivel_id) REFERENCES evt_niveles (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_personajes_nivel ON evt_personajes (nivel_id, habilitado);

-- La asignacion es unica y permanente: reabrir la pagina no la cambia.
CREATE TABLE IF NOT EXISTS evt_participante_personaje (
  participante_id TEXT PRIMARY KEY,
  personaje_id    TEXT NOT NULL,
  intento_id      TEXT NOT NULL,
  aciertos        INTEGER NOT NULL,
  semilla_asignacion TEXT NOT NULL,
  asignado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE,
  FOREIGN KEY (personaje_id) REFERENCES evt_personajes (id),
  FOREIGN KEY (intento_id) REFERENCES evt_intentos (id)
);

-- ---------------------------------------------------------------------
--  TORNEO
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evt_torneos (
  id              TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  rondas_suizas   INTEGER NOT NULL DEFAULT 5,
  minutos_ronda   INTEGER NOT NULL DEFAULT 50,
  plazas_corte    INTEGER NOT NULL DEFAULT 8,
  clasificacion_visible INTEGER NOT NULL DEFAULT 1,
  estado          TEXT NOT NULL DEFAULT 'preparacion'
                  CHECK (estado IN ('preparacion','suizo','corte','finalizado')),
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_torneo_evento ON evt_torneos (evento_id);

CREATE TABLE IF NOT EXISTS evt_rondas (
  id             TEXT PRIMARY KEY,
  torneo_id      TEXT NOT NULL,
  numero         INTEGER NOT NULL,
  fase           TEXT NOT NULL DEFAULT 'suizo'
                 CHECK (fase IN ('suizo','cuartos','semifinales','final')),
  estado         TEXT NOT NULL DEFAULT 'propuesta'
                 CHECK (estado IN ('propuesta','publicada','en_curso','pausada','esperando_resultados','cerrada','anulada')),
  minutos        INTEGER NOT NULL DEFAULT 50,
  -- El reloj es autoridad del servidor; el movil solo sincroniza la diferencia.
  iniciada_en    TEXT,
  fin_previsto_en TEXT,
  pausada_en     TEXT,
  pausa_acumulada_seg INTEGER NOT NULL DEFAULT 0,
  cerrada_en     TEXT,
  propuesta_json TEXT,                        -- avisos y metadatos del emparejador
  creada_en      TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (torneo_id) REFERENCES evt_torneos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_ronda_numero ON evt_rondas (torneo_id, numero);

CREATE TABLE IF NOT EXISTS evt_emparejamientos (
  id            TEXT PRIMARY KEY,
  ronda_id      TEXT NOT NULL,
  mesa          INTEGER,                      -- null en un bye
  jugador_a_id  TEXT NOT NULL,
  jugador_b_id  TEXT,                         -- null en un bye
  es_bye        INTEGER NOT NULL DEFAULT 0,
  puntos_a      INTEGER NOT NULL DEFAULT 0,
  puntos_b      INTEGER,
  repeticiones  INTEGER NOT NULL DEFAULT 0,
  anulado       INTEGER NOT NULL DEFAULT 0,
  motivo_anulacion TEXT,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (ronda_id) REFERENCES evt_rondas (id) ON DELETE CASCADE,
  FOREIGN KEY (jugador_a_id) REFERENCES evt_participantes (id),
  FOREIGN KEY (jugador_b_id) REFERENCES evt_participantes (id)
);
CREATE INDEX IF NOT EXISTS idx_evt_emparejamientos_ronda ON evt_emparejamientos (ronda_id, mesa);
-- Un jugador no puede tener dos mesas en la misma ronda.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_emparejamiento_jugador_a ON evt_emparejamientos (ronda_id, jugador_a_id) WHERE anulado = 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_emparejamiento_jugador_b ON evt_emparejamientos (ronda_id, jugador_b_id) WHERE anulado = 0 AND jugador_b_id IS NOT NULL;

-- Lo que comunica un jugador, todavia sin valor oficial.
CREATE TABLE IF NOT EXISTS evt_resultados_propuestos (
  id                TEXT PRIMARY KEY,
  emparejamiento_id TEXT NOT NULL,
  propuesto_por     TEXT NOT NULL,
  juegos_a          INTEGER NOT NULL,
  juegos_b          INTEGER NOT NULL,
  juegos_empatados  INTEGER NOT NULL DEFAULT 0,
  estado            TEXT NOT NULL DEFAULT 'pendiente'
                    CHECK (estado IN ('pendiente','confirmado','rechazado','sustituido')),
  clave_idempotencia TEXT,
  creado_en         TEXT NOT NULL DEFAULT (datetime('now')),
  resuelto_en       TEXT,
  FOREIGN KEY (emparejamiento_id) REFERENCES evt_emparejamientos (id) ON DELETE CASCADE,
  FOREIGN KEY (propuesto_por) REFERENCES evt_participantes (id)
);
CREATE INDEX IF NOT EXISTS idx_evt_propuestos_emparejamiento ON evt_resultados_propuestos (emparejamiento_id, estado);
-- Repetir la peticion por mala cobertura no puede duplicar nada.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_propuestos_idempotencia
  ON evt_resultados_propuestos (clave_idempotencia) WHERE clave_idempotencia IS NOT NULL;
-- Solo puede haber UNA propuesta pendiente por mesa.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_propuesta_pendiente_unica
  ON evt_resultados_propuestos (emparejamiento_id) WHERE estado = 'pendiente';

-- El resultado oficial. Nunca se borra al corregir: se crea una version nueva.
CREATE TABLE IF NOT EXISTS evt_resultados (
  id                TEXT PRIMARY KEY,
  emparejamiento_id TEXT NOT NULL,
  version           INTEGER NOT NULL DEFAULT 1,
  juegos_a          INTEGER NOT NULL,
  juegos_b          INTEGER NOT NULL,
  juegos_empatados  INTEGER NOT NULL DEFAULT 0,
  origen            TEXT NOT NULL DEFAULT 'jugadores'
                    CHECK (origen IN ('jugadores','organizador','bye')),
  estado            TEXT NOT NULL DEFAULT 'confirmado'
                    CHECK (estado IN ('confirmado','en_disputa','anulado')),
  confirmado_por    TEXT,
  motivo            TEXT,
  vigente           INTEGER NOT NULL DEFAULT 1,
  creado_en         TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (emparejamiento_id) REFERENCES evt_emparejamientos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_resultados_emparejamiento ON evt_resultados (emparejamiento_id, version DESC);
-- Una sola version vigente por mesa: impide dos resultados contradictorios.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_resultado_vigente
  ON evt_resultados (emparejamiento_id) WHERE vigente = 1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_resultado_version
  ON evt_resultados (emparejamiento_id, version);

CREATE TABLE IF NOT EXISTS evt_clasificacion_snapshots (
  id         TEXT PRIMARY KEY,
  torneo_id  TEXT NOT NULL,
  ronda      INTEGER NOT NULL,
  filas_json TEXT NOT NULL,
  creado_en  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (torneo_id) REFERENCES evt_torneos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_snapshot_ronda ON evt_clasificacion_snapshots (torneo_id, ronda);

CREATE TABLE IF NOT EXISTS evt_extensiones (
  id                TEXT PRIMARY KEY,
  ronda_id          TEXT NOT NULL,
  emparejamiento_id TEXT,                     -- null = extension global
  minutos           INTEGER NOT NULL,
  motivo            TEXT,
  creado_por        TEXT,
  creado_en         TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (ronda_id) REFERENCES evt_rondas (id) ON DELETE CASCADE,
  FOREIGN KEY (emparejamiento_id) REFERENCES evt_emparejamientos (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS evt_bajas (
  id              TEXT PRIMARY KEY,
  participante_id TEXT NOT NULL,
  tipo            TEXT NOT NULL CHECK (tipo IN ('retirada','reincorporacion')),
  ronda           INTEGER,
  motivo          TEXT,
  creado_por      TEXT,
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_bajas_participante ON evt_bajas (participante_id, creado_en DESC);

CREATE TABLE IF NOT EXISTS evt_cuadro (
  id            TEXT PRIMARY KEY,
  torneo_id     TEXT NOT NULL,
  fase          TEXT NOT NULL CHECK (fase IN ('cuartos','semifinales','final')),
  llave         INTEGER NOT NULL,
  semilla_a     INTEGER,
  semilla_b     INTEGER,
  jugador_a_id  TEXT,
  jugador_b_id  TEXT,
  ganador_id    TEXT,
  juegos_a      INTEGER,
  juegos_b      INTEGER,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (torneo_id) REFERENCES evt_torneos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_cuadro_llave ON evt_cuadro (torneo_id, fase, llave);

-- ---------------------------------------------------------------------
--  PHOTOCALL
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evt_photocall_sesiones (
  id           TEXT PRIMARY KEY,
  evento_id    TEXT NOT NULL,
  medio_id     TEXT NOT NULL,                 -- fotografia original
  modo         TEXT NOT NULL DEFAULT 'group_scene'
               CHECK (modo IN ('recreate_art','group_scene')),
  estado       TEXT NOT NULL DEFAULT 'subida'
               CHECK (estado IN ('subida','detectando','revision','generando','completada','fallida','cancelada')),
  caras_detectadas INTEGER NOT NULL DEFAULT 0,
  creada_por   TEXT,
  creada_en    TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_photocall_evento ON evt_photocall_sesiones (evento_id, creada_en DESC);

CREATE TABLE IF NOT EXISTS evt_photocall_caras (
  id             TEXT PRIMARY KEY,
  sesion_id      TEXT NOT NULL,
  indice         INTEGER NOT NULL,
  caja_json      TEXT NOT NULL,               -- x, y, ancho, alto y landmarks
  participante_id TEXT,                       -- identidad asignada (puede corregirse)
  confianza      TEXT CHECK (confianza IN ('alta','dudosa','desconocida')),
  distancia      REAL,
  corregida_manualmente INTEGER NOT NULL DEFAULT 0,
  calidad_aviso  TEXT,
  FOREIGN KEY (sesion_id) REFERENCES evt_photocall_sesiones (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_cara_indice ON evt_photocall_caras (sesion_id, indice);
-- Una misma persona no puede ocupar dos caras de la misma foto.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_cara_identidad_unica
  ON evt_photocall_caras (sesion_id, participante_id) WHERE participante_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS evt_imagenes_generadas (
  id            TEXT PRIMARY KEY,
  sesion_id     TEXT NOT NULL,
  medio_id      TEXT,
  estado        TEXT NOT NULL DEFAULT 'pendiente'
                CHECK (estado IN ('pendiente','generando','lista','fallida')),
  workflow      TEXT,
  semilla       TEXT,
  parametros_json TEXT,                       -- modelos, hashes, tiempos
  error         TEXT,
  duracion_ms   INTEGER,
  creada_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (sesion_id) REFERENCES evt_photocall_sesiones (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_generadas_sesion ON evt_imagenes_generadas (sesion_id, creada_en DESC);

-- ---------------------------------------------------------------------
--  TRABAJOS DEL AGENTE LOCAL, SALIDA DE WHATSAPP Y AUDITORIA
-- ---------------------------------------------------------------------
-- El agente del MSI reclama trabajos hacia fuera por HTTPS: no hace falta
-- abrir ningun puerto entrante en el router del local.
CREATE TABLE IF NOT EXISTS evt_trabajos (
  id                 TEXT PRIMARY KEY,
  evento_id          TEXT NOT NULL,
  tipo               TEXT NOT NULL,           -- validar_cara | reconocer_grupo | generar_imagen
  carga_json         TEXT NOT NULL,
  estado             TEXT NOT NULL DEFAULT 'encolado'
                     CHECK (estado IN ('encolado','reclamado','ejecutando','completado','fallido','cancelado')),
  clave_idempotencia TEXT,
  agente_id          TEXT,
  lease_expira_en    TEXT,
  latido_en          TEXT,
  intentos           INTEGER NOT NULL DEFAULT 0,
  max_intentos       INTEGER NOT NULL DEFAULT 3,
  error              TEXT,
  resultado_json     TEXT,
  prioridad          INTEGER NOT NULL DEFAULT 100,
  creado_en          TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_trabajos_cola ON evt_trabajos (estado, prioridad, creado_en);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_trabajos_idempotencia
  ON evt_trabajos (clave_idempotencia) WHERE clave_idempotencia IS NOT NULL;

-- Patron outbox: el servidor solo crea eventos de salida. Reiniciar un worker
-- no puede reenviar nada gracias a la clave de idempotencia.
CREATE TABLE IF NOT EXISTS evt_outbox (
  id                 TEXT PRIMARY KEY,
  evento_id          TEXT NOT NULL,
  canal              TEXT NOT NULL DEFAULT 'whatsapp',
  clave_idempotencia TEXT NOT NULL,           -- p.ej. match-result:<id>:v<version>
  texto              TEXT NOT NULL,
  medio_id           TEXT,
  estado             TEXT NOT NULL DEFAULT 'pendiente'
                     CHECK (estado IN ('pendiente','reclamado','enviado','fallido','cancelado','silenciado')),
  intentos           INTEGER NOT NULL DEFAULT 0,
  proximo_intento_en TEXT,
  error              TEXT,
  enviado_en         TEXT,
  referencia         TEXT,                    -- id del resultado o aviso origen
  creado_en          TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_outbox_idempotencia ON evt_outbox (clave_idempotencia);
CREATE INDEX IF NOT EXISTS idx_evt_outbox_cola ON evt_outbox (estado, proximo_intento_en);

CREATE TABLE IF NOT EXISTS evt_integraciones (
  id            TEXT PRIMARY KEY,
  evento_id     TEXT NOT NULL,
  nombre        TEXT NOT NULL,                -- agente | comfyui | whatsapp
  estado        TEXT NOT NULL DEFAULT 'desconocido'
                CHECK (estado IN ('desconocido','conectado','degradado','caido')),
  detalle       TEXT,
  visto_en      TEXT,
  actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_integracion_nombre ON evt_integraciones (evento_id, nombre);

CREATE TABLE IF NOT EXISTS evt_auditoria (
  id          TEXT PRIMARY KEY,
  evento_id   TEXT,
  actor       TEXT NOT NULL,                  -- admin | participante:<id> | agente:<id>
  accion      TEXT NOT NULL,
  entidad     TEXT,
  entidad_id  TEXT,
  detalle_json TEXT,
  ip_hash     TEXT,
  creado_en   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_evt_auditoria_evento ON evt_auditoria (evento_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_evt_auditoria_entidad ON evt_auditoria (entidad, entidad_id, creado_en DESC);
