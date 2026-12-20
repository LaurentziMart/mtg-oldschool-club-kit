-- 006: concurso de mazo original.
--
-- Cada jugador puede apuntarse desde su pantalla al concurso y subir unas
-- fotos de su mazo hasta la fecha limite (evt_ajustes, clave concurso_mazo:
-- { "activo": true, "limite": "<ISO UTC>" }). Estas fotos son PRIVADAS: solo
-- las ve la organizacion en la mesa de control, que vota el mazo mas original.
-- No tienen nada que ver con las fotos de mazo de la 004, que acaban en la
-- galeria publica de la web.
--
-- Aditiva e idempotente: solo crea tablas e indices nuevos con prefijo evt_.

CREATE TABLE IF NOT EXISTS evt_concurso_mazo (
  participante_id TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  nombre_mazo     TEXT,
  inscrito_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_concurso_mazo_evento ON evt_concurso_mazo (evento_id, inscrito_en);

CREATE TABLE IF NOT EXISTS evt_concurso_fotos (
  id              TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  participante_id TEXT NOT NULL,
  medio_id        TEXT NOT NULL,             -- evt_medios.id (siempre privado)
  ancho           INTEGER,
  alto            INTEGER,
  creada_en       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_concurso_fotos_participante ON evt_concurso_fotos (participante_id, creada_en);
CREATE INDEX IF NOT EXISTS idx_evt_concurso_fotos_evento ON evt_concurso_fotos (evento_id, creada_en);

-- Un voto por organizador y evento: votar otro mazo cambia el voto.
CREATE TABLE IF NOT EXISTS evt_concurso_votos (
  evento_id       TEXT NOT NULL,
  votante         TEXT NOT NULL,             -- nombre del organizador
  participante_id TEXT NOT NULL,
  votado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (evento_id, votante),
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
