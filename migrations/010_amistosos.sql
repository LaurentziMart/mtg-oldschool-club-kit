-- Mesas amistosas de una ronda (18/19-12-2026).
--
-- Cuando alguien no puede jugar una ronda (se apunto a mediodia, se fue a
-- comer, llego tarde), pierde esa ronda 0-2 y su rival gana 2-0... pero se
-- queda sentado sin jugar. Esta tabla junta a esos rivales entre si, y con el
-- del bye, para que echen una partida amistosa mientras los demas juegan.
--
-- NO cuenta para la clasificacion: no es un evt_emparejamientos, no tiene
-- resultado y el emparejador ni la mira. Es solo "con quien juegas mientras
-- tanto". Una fila con jugador_b_id NULL es alguien esperando pareja.

CREATE TABLE IF NOT EXISTS evt_amistosos (
  id            TEXT PRIMARY KEY,
  ronda_id      TEXT NOT NULL,
  mesa          INTEGER,
  jugador_a_id  TEXT NOT NULL,
  jugador_b_id  TEXT,
  motivo        TEXT,
  creado_en     TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (ronda_id) REFERENCES evt_rondas (id) ON DELETE CASCADE,
  FOREIGN KEY (jugador_a_id) REFERENCES evt_participantes (id) ON DELETE CASCADE,
  FOREIGN KEY (jugador_b_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);

-- Nadie puede estar en dos amistosos de la misma ronda.
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_amistoso_a ON evt_amistosos (ronda_id, jugador_a_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_amistoso_b ON evt_amistosos (ronda_id, jugador_b_id)
  WHERE jugador_b_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_evt_amistoso_ronda ON evt_amistosos (ronda_id);
