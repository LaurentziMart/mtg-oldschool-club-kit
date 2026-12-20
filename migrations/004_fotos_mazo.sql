-- 004: fotos de los mazos que suben los jugadores desde su pantalla.
--
-- Durante el evento cada jugador puede subir unas pocas fotos de su mazo. Se
-- guardan privadas en evt_medios y, una vez terminado el evento, la mesa de
-- control las pasa a una galeria de la web del club (tablas `galleries`,
-- `photos` y `media`, que solo reciben filas nuevas). El id de esa galeria se
-- guarda en evt_ajustes (clave galeria_mazos).
--
-- Aditiva e idempotente: solo crea tablas e indices nuevos con prefijo evt_.
-- photo_id no lleva FK dura porque la tabla es de la web.

CREATE TABLE IF NOT EXISTS evt_fotos_mazo (
  id              TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  participante_id TEXT NOT NULL,
  medio_id        TEXT NOT NULL,             -- evt_medios.id (privado hasta publicarla)
  pie             TEXT,                      -- nombre del mazo o comentario del jugador
  estado          TEXT NOT NULL DEFAULT 'pendiente'
                  CHECK (estado IN ('pendiente','oculta','publicada')),
  photo_id        INTEGER,                   -- photos.id en la galeria de la web, al publicarla
  ancho           INTEGER,
  alto            INTEGER,
  creada_en       TEXT NOT NULL DEFAULT (datetime('now')),
  publicada_en    TEXT,
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE,
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_evt_fotos_mazo_evento ON evt_fotos_mazo (evento_id, estado, creada_en);
CREATE INDEX IF NOT EXISTS idx_evt_fotos_mazo_participante ON evt_fotos_mazo (participante_id, creada_en);
