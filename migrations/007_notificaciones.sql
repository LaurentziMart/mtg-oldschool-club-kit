-- 007: notificaciones push para los jugadores.
--
-- Cada jugador puede activar las notificaciones desde su pantalla (el enlace
-- personal /evento/#t=...). El navegador entrega una suscripcion Web Push
-- (endpoint del servicio push + claves p256dh y auth) que se guarda aqui, con
-- el idioma en que quiere los avisos. Un jugador puede tener varias (movil y
-- tablet, por ejemplo).
--
-- evt_push_avisos solo sirve para no repetir un aviso que se dispara desde un
-- sondeo (los avisos de tiempo de ronda, con cada latido de la extension).
--
-- Aditiva e idempotente: solo crea tablas e indices nuevos con prefijo evt_.

CREATE TABLE IF NOT EXISTS evt_push_suscripciones (
  id              TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  participante_id TEXT NOT NULL,
  endpoint        TEXT NOT NULL UNIQUE,     -- URL del servicio push del navegador
  p256dh          TEXT NOT NULL,            -- clave publica del navegador (base64url)
  auth            TEXT NOT NULL,            -- secreto de autenticacion (base64url)
  idioma          TEXT NOT NULL DEFAULT 'es' CHECK (idioma IN ('es','en','da')),
  creada_en       TEXT NOT NULL DEFAULT (datetime('now')),
  actualizada_en  TEXT NOT NULL DEFAULT (datetime('now')),
  ultimo_envio_en TEXT,
  ultimo_error    TEXT,
  fallos          INTEGER NOT NULL DEFAULT 0, -- fallos seguidos; se pone a 0 con un envio correcto
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_push_suscripciones_evento ON evt_push_suscripciones (evento_id, participante_id);
CREATE INDEX IF NOT EXISTS idx_evt_push_suscripciones_participante ON evt_push_suscripciones (participante_id, creada_en);

CREATE TABLE IF NOT EXISTS evt_push_avisos (
  clave           TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_push_avisos_evento ON evt_push_avisos (evento_id, creado_en);
