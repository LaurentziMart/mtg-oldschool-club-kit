# La memoria del agente

Un asistente de IA empieza cada conversación en blanco. Lo que aprendió ayer
—por qué se hizo algo así, qué salió mal, qué no hay que volver a tocar— se
pierde cuando se cierra la ventana. Esta carpeta es el remedio: **memoria en
ficheros, dentro del repositorio, que viaja con el proyecto.**

No es un diario ni documentación. La documentación (`docs/`) explica **cómo se
usa** la web. Aquí se guarda **lo que costó aprender**: las decisiones con su
porqué, los fallos que ya se pagaron una vez y las cosas que no se pueden
cambiar.

## Cómo está organizada

```
.agente/
  LEEME.md            esto
  MEMORIA.md          el índice: una línea por recuerdo. SE LEE SIEMPRE
  memoria/            un fichero por recuerdo, un solo hecho cada uno
```

El índice es lo que el agente lee al empezar. Cada línea dice de qué va un
recuerdo; solo abre los que le hagan falta para lo que está haciendo. Así la
memoria puede crecer sin llenarle la cabeza de cosas que no vienen a cuento.

## El formato de un recuerdo

```markdown
---
nombre: migraciones-solo-aditivas
descripcion: Las migraciones nunca borran ni renombran, solo añaden
tipo: decision
fecha: 2026-12-20
---

Lo que pasa, en una o dos frases.

**Por qué:** la razón. Sin esto el recuerdo no sirve: dentro de seis meses
alguien lo leerá sin contexto y, si no entiende el motivo, lo saltará.

**Cómo aplicarlo:** qué hacer en la práctica.

Relacionado: [[otro-recuerdo]]
```

Los cuatro tipos:

| Tipo | Para qué |
| --- | --- |
| `decision` | Por qué el proyecto hace algo de una manera y no de otra |
| `incidencia` | Algo que falló de verdad, su causa y cómo se arregló |
| `club` | Lo propio de vuestra asociación: cómo lleváis los torneos, qué decidisteis |
| `pendiente` | Trabajo empezado o prometido, para que no se pierda entre conversaciones |

`[[nombre]]` enlaza con otro recuerdo. Si el enlace apunta a uno que aún no
existe, no pasa nada: es una nota de algo que merece escribirse.

## Las reglas

1. **Un hecho por fichero.** Si el fichero necesita dos encabezados, son dos
   recuerdos.
2. **Nunca un secreto.** Ni contraseñas, ni claves, ni códigos de vinculación,
   ni tokens. Esta carpeta se sube a git. Lo que va aquí es *«la contraseña
   está en el .env»*, nunca la contraseña.
3. **Fechas absolutas.** «El 19 de diciembre de 2026», no «ayer».
4. **Antes de escribir, busca.** Si ya hay un recuerdo sobre el tema, se
   actualiza ese; no se crea uno nuevo al lado.
5. **Lo que se demuestre falso, se borra.** Una memoria equivocada es peor que
   no tener memoria.
6. **Nada que ya esté en el código.** Si se puede averiguar leyendo el
   repositorio o el historial de git, no hace falta guardarlo.

## Mantenerla

```bash
npm run memoria            # lista los recuerdos y comprueba que el índice cuadra
npm run memoria -- --nuevo # crea un recuerdo en blanco con el formato ya puesto
```

El comprobador falla si un recuerdo no está en el índice, si le falta un campo,
si dos tienen el mismo nombre o si parece que alguien ha pegado un secreto.
También se ejecuta con `npm test`.

## Para la persona que lee esto y no es programadora

No tienes que escribir nada aquí a mano. Dile al asistente cosas como:

> «Recuerda que nuestros torneos son de cinco rondas, no de tres.»
> «Apunta que el generador de retratos lo tenemos en el portátil de Ana.»

y él creará el recuerdo. Si alguna vez te da una respuesta que no encaja con
cómo hacéis las cosas, probablemente falte un recuerdo: díselo y lo añade.
