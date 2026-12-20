-- 005: telefono en las solicitudes de la web.
--
-- El formulario de "Solicitar asistencia" pide tambien un telefono, para que
-- al traer a alguien de la lista de apuntados al torneo su ficha ya lo tenga y
-- se le pueda mandar el QR y su enlace por WhatsApp sin volver a pedirlo.
--
-- Aditiva e idempotente: tabla aparte en vez de ALTER TABLE sobre `signups`,
-- para poder relanzar todas las migraciones sin errores. Al borrar una
-- solicitud se borra su telefono.

CREATE TABLE IF NOT EXISTS signups_telefono (
  signup_id  INTEGER PRIMARY KEY,
  telefono   TEXT NOT NULL,                  -- internacional sin "+", listo para wa.me
  FOREIGN KEY (signup_id) REFERENCES signups (id) ON DELETE CASCADE
);
