-- 008: codigo del generador de retratos para TODOS los eventos.
--
-- Hasta ahora el codigo del generador (agente-retratos/) iba ligado a un
-- evento: con dos eventos seguidos habia que vincularlo y cambiarlo cada vez.
-- Con un codigo global se vincula una sola vez y el generador pinta los
-- retratos de cualquier evento que no este archivado. Solo se guarda su hash.
--
-- Aditiva e idempotente: solo crea una tabla nueva con prefijo evt_.

CREATE TABLE IF NOT EXISTS evt_generador_global (
  id          TEXT PRIMARY KEY,               -- siempre 'global': un solo codigo vigente
  token_hash  TEXT NOT NULL,
  creado_en   TEXT NOT NULL DEFAULT (datetime('now')),
  visto_en    TEXT
);
