-- Oráculo del Norte Clandestina — esquema D1 (SQLite)
-- Ejecutar con: wrangler d1 execute oraculo-db --file=schema.sql
-- (usa --local para la BD de desarrollo, o --remote para producción)

PRAGMA foreign_keys = ON;

-- =========================================================
--  BLOG
-- =========================================================
CREATE TABLE IF NOT EXISTS posts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  slug        TEXT,
  excerpt     TEXT,
  body        TEXT    NOT NULL,            -- texto/markdown ligero
  cover_image TEXT,                        -- URL de portada (opcional)
  gallery_id  INTEGER,                     -- galería enlazada (opcional)
  lang        TEXT    NOT NULL DEFAULT 'es',
  published   INTEGER NOT NULL DEFAULT 1,  -- 1 = visible, 0 = borrador
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_published ON posts (published, created_at DESC);

-- =========================================================
--  EVENTOS
-- =========================================================
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  event_date  TEXT,                        -- texto libre: "14 de junio de 2026"
  place       TEXT,
  format      TEXT,
  description TEXT,
  cover_image TEXT,
  lang        TEXT    NOT NULL DEFAULT 'es',
  published   INTEGER NOT NULL DEFAULT 1,   -- 1 = visible en la web, 0 = oculto
  closed      INTEGER NOT NULL DEFAULT 0,   -- 1 = inscripciones cerradas (sin botón "Solicitar")
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_published ON events (published, sort_order, created_at DESC);

-- =========================================================
--  GALERÍAS y FOTOS
-- =========================================================
CREATE TABLE IF NOT EXISTS galleries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  description TEXT,
  published   INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  gallery_id  INTEGER NOT NULL,
  url         TEXT    NOT NULL,
  caption     TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (gallery_id) REFERENCES galleries (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_photos_gallery ON photos (gallery_id, sort_order);

-- =========================================================
--  SOLICITUDES DE ASISTENCIA A EVENTOS
-- =========================================================
CREATE TABLE IF NOT EXISTS signups (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id    INTEGER NOT NULL,
  name        TEXT    NOT NULL,
  email       TEXT    NOT NULL,
  message     TEXT,
  status      TEXT    NOT NULL DEFAULT 'pending',  -- pending | confirmed | rejected
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  decided_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_signups_event ON signups (event_id, created_at DESC);

-- Telefono de cada solicitud (migracion 005): tabla aparte para no alterar `signups`.
CREATE TABLE IF NOT EXISTS signups_telefono (
  signup_id  INTEGER PRIMARY KEY,
  telefono   TEXT NOT NULL,                  -- internacional sin "+", listo para wa.me
  FOREIGN KEY (signup_id) REFERENCES signups (id) ON DELETE CASCADE
);

-- =========================================================
--  IMÁGENES guardadas en la BD (cuando no se usa R2).
--  El navegador comprime cada imagen antes de subirla, así que
--  cada fila queda muy por debajo del límite de 2 MB de D1.
-- =========================================================
CREATE TABLE IF NOT EXISTS media (
  id           TEXT    PRIMARY KEY,          -- uuid; la URL será /media-db/<id>
  content_type TEXT    NOT NULL,
  data         BLOB    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- =========================================================
--  DATOS INICIALES (sembrado desde el contenido estático actual)
--  Solo se insertan si las tablas están vacías.
-- =========================================================

-- Eventos actuales (en español)
INSERT INTO events (title, event_date, place, format, description, sort_order)
SELECT 'Noche de Duelo bajo la Niebla', '14 de junio de 2026', 'Taberna reservada, Bilbao', 'Old School 93/94',
       'Una noche de rondas lentas, luz de vela y decisiones robadas a la oscuridad.', 1
WHERE NOT EXISTS (SELECT 1 FROM events);

INSERT INTO events (title, event_date, place, format, description, sort_order)
SELECT 'Torneo del Loto Marchito', '27 de junio de 2026', 'Sala norte, Vitoria-Gasteiz', 'Sueco con reprints permitidos',
       'Competitivo, sobrio y ceremonial: trae tu baraja más afinada y tu pacto mejor guardado.', 2
WHERE (SELECT COUNT(*) FROM events) = 1;

INSERT INTO events (title, event_date, place, format, description, sort_order)
SELECT 'Encuentro Clandestino del Norte', '12 de julio de 2026', 'Ubicación revelada por invitación', 'Casual, intercambio y colección',
       'Una reunión presencial para jugar, cambiar reliquias y hablar de cartón antiguo.', 3
WHERE (SELECT COUNT(*) FROM events) = 2;

-- Galería inicial con las fotos actuales
INSERT INTO galleries (title, description, sort_order)
SELECT 'Archivo secreto', 'Un códice visual de partidas, mazos, encuentros, cartas antiguas y recuerdos de mesa.', 1
WHERE NOT EXISTS (SELECT 1 FROM galleries);

INSERT INTO photos (gallery_id, url, caption, sort_order)
SELECT (SELECT id FROM galleries ORDER BY id LIMIT 1), 'assets/img/gallery-codex.jpg', 'Duelos a la luz de las velas', 1
WHERE (SELECT COUNT(*) FROM photos) = 0;
INSERT INTO photos (gallery_id, url, caption, sort_order)
SELECT (SELECT id FROM galleries ORDER BY id LIMIT 1), 'assets/img/hero-city-table.jpg', 'Bibliotecas de otra era', 2
WHERE (SELECT COUNT(*) FROM photos) = 1;
INSERT INTO photos (gallery_id, url, caption, sort_order)
SELECT (SELECT id FROM galleries ORDER BY id LIMIT 1), 'assets/img/assassin-gallery.jpg', 'La mesa vigilada', 3
WHERE (SELECT COUNT(*) FROM photos) = 2;
INSERT INTO photos (gallery_id, url, caption, sort_order)
SELECT (SELECT id FROM galleries ORDER BY id LIMIT 1), 'assets/img/texture-parchment.jpg', 'Tinta, desgaste y memoria', 4
WHERE (SELECT COUNT(*) FROM photos) = 3;
INSERT INTO photos (gallery_id, url, caption, sort_order)
SELECT (SELECT id FROM galleries ORDER BY id LIMIT 1), 'assets/img/events-board.jpg', 'Sellos del norte', 5
WHERE (SELECT COUNT(*) FROM photos) = 4;

-- Entrada de blog de bienvenida
INSERT INTO posts (title, excerpt, body, lang)
SELECT 'Bienvenidos al Oráculo',
       'La hermandad estrena bitácora. Aquí anunciaremos crónicas de partidas, mazos y encuentros.',
       'Esta es la primera entrada del blog del Oráculo del Norte Clandestina.' || char(10) || char(10) ||
       'A partir de ahora publicaremos crónicas de nuestras noches de duelo, listas de mazos old school y recuerdos de cada encuentro. Que la niebla os guíe.',
       'es'
WHERE NOT EXISTS (SELECT 1 FROM posts);
