---
nombre: copia-antes-de-migrar
descripcion: Copia de la base de produccion antes de cualquier migracion o cambio de datos
tipo: decision
fecha: 2026-12-20
---

Antes de aplicar una migracion en produccion o de modificar datos con
`--remote`, se hace una copia:

```bash
npm run copia
```

**Por que:** D1 tiene viaje en el tiempo 30 dias, pero depende de acordarse del
momento exacto y de que nadie haya escrito encima. Un fichero `.sql` en el
disco se restaura sin depender de nada.

**Como aplicarlo:** copia, migracion, comprobar que la web responde. Si algo va
mal, se restaura la copia.
