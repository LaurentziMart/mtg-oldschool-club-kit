-- =====================================================================
--  Evento Shandalar - migracion 002: acceso por QR personal
-- =====================================================================
--
--  Misma regla que la 001: ESTRICTAMENTE ADITIVA. Solo CREATE ... IF NOT
--  EXISTS, ningun DROP, ALTER, DELETE ni UPDATE, y no toca ninguna tabla del
--  sitio del club. Se puede ejecutar varias veces sin efecto.
--
--  Cada jugador recibe en la inscripcion un QR con un token personal. El
--  movil lo guarda y lo envia en cada peticion. Aqui solo se guarda el HASH
--  SHA-256 del token: con la base de datos no se puede suplantar a nadie.
--
--  Un token de 256 bits aleatorios no se puede adivinar, asi que no necesita
--  un hash lento como el del PIN: SHA-256 es suficiente y no gasta CPU.
-- =====================================================================

-- Sin "PRAGMA foreign_keys = ON": D1 aplica siempre las claves foraneas y
-- en remoto puede no admitir ese PRAGMA.

CREATE TABLE IF NOT EXISTS evt_tokens_participante (
  id              TEXT PRIMARY KEY,
  participante_id TEXT NOT NULL,
  token_hash      TEXT NOT NULL,
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  -- Volver a mostrar el QR de alguien genera un token nuevo y revoca el
  -- anterior: el movil que tuviera el viejo deja de tener acceso.
  revocado_en     TEXT,
  ultimo_uso_en   TEXT,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_token_hash
  ON evt_tokens_participante (token_hash);

CREATE INDEX IF NOT EXISTS idx_evt_token_participante
  ON evt_tokens_participante (participante_id, revocado_en);
