-- 009: idioma de las notificaciones push, sin el limite de la 007.
--
-- evt_push_suscripciones.idioma tiene un CHECK que solo admite es, en y da, y
-- en SQLite un CHECK no se puede cambiar sin rehacer la tabla. Para anadir el
-- aleman (y los idiomas que vengan) el idioma de cada suscripcion se guarda
-- aqui, por endpoint; la columna antigua se sigue rellenando con un idioma que
-- su CHECK admite, como respaldo.
--
-- Aditiva e idempotente: solo crea una tabla nueva con prefijo evt_.

CREATE TABLE IF NOT EXISTS evt_push_idiomas (
  endpoint        TEXT PRIMARY KEY,         -- el de evt_push_suscripciones
  idioma          TEXT NOT NULL,            -- es, en, da, de...
  actualizado_en  TEXT NOT NULL DEFAULT (datetime('now'))
);
