-- 003: participantes que vienen de la web y datos de contacto.
--
-- La web del club guarda las solicitudes de inscripcion en `signups` (nombre,
-- email y estado). Al traer a alguien de esa lista al torneo se anota aqui el
-- enlace, para que nadie se inscriba dos veces. Y cada participante puede tener
-- telefono (para mandarle su enlace o avisos por WhatsApp) y el email de su
-- solicitud.
--
-- Aditiva e idempotente: solo crea tablas nuevas con prefijo evt_. No toca
-- `signups` ni ninguna tabla existente; signup_id no lleva FK dura porque la
-- tabla es de la web.

CREATE TABLE IF NOT EXISTS evt_participantes_web (
  participante_id TEXT PRIMARY KEY,
  evento_id       TEXT NOT NULL,
  signup_id       INTEGER NOT NULL,          -- signups.id de la web
  creado_en       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE,
  FOREIGN KEY (evento_id) REFERENCES evt_eventos (id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_participantes_web_signup ON evt_participantes_web (evento_id, signup_id);

-- Datos de contacto. Solo los ve la mesa de control; nunca otros jugadores.
CREATE TABLE IF NOT EXISTS evt_participantes_contacto (
  participante_id TEXT PRIMARY KEY,
  telefono        TEXT,                      -- internacional sin "+", listo para wa.me
  email           TEXT,                      -- el de su solicitud en la web, si vino de alli
  actualizado_en  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (participante_id) REFERENCES evt_participantes (id) ON DELETE CASCADE
);
