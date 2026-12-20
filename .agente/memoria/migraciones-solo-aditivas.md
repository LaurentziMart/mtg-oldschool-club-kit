---
nombre: migraciones-solo-aditivas
descripcion: Las migraciones solo anaden: nunca DROP, ni ALTER que borre, ni renombrar
tipo: decision
fecha: 2026-12-20
---

Cada cambio en las tablas va en un fichero nuevo `migrations/NNN_*.sql` con
`CREATE TABLE IF NOT EXISTS` o `CREATE INDEX IF NOT EXISTS`, y se anade a los
scripts `evt:db:local` y `evt:db:remote` del `package.json`. Nunca se borra ni
se renombra nada.

**Por que:** la base de produccion tiene el contenido real del club. Una
migracion que borra no se puede deshacer, y si falla a medias deja la web rota
en el peor momento.

**Como aplicarlo:** si hay que cambiar algo que ya existe, se crea una tabla
nueva al lado y se deja la vieja. SQLite ademas no deja modificar un `CHECK`:
ahi la tabla nueva es la unica salida.
