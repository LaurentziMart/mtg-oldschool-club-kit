// Medicion de lo que gasta cada peticion en D1 (solo para pruebas en local).
//
// Con la variable EVT_MEDIR_D1=1 (p. ej. `wrangler pages dev ... --binding
// EVT_MEDIR_D1=1`) el middleware envuelve env.DB y anade a la respuesta las
// cabeceras X-D1-Consultas, X-D1-Filas-Leidas y X-D1-Filas-Escritas. Sirve
// para ver que endpoint se come el cupo diario del plan gratuito (5 millones
// de filas leidas). En produccion no se activa. Ver docs/LIMITES-Y-RENDIMIENTO.md.

export function medicionActiva(env) {
  return Boolean(env && env.EVT_MEDIR_D1 === "1" && env.DB);
}

export function envolverD1(db, cuenta) {
  const anotar = (r) => {
    cuenta.consultas++;
    const m = (r && r.meta) || {};
    cuenta.leidas += Number(m.rows_read) || 0;
    cuenta.escritas += Number(m.rows_written) || 0;
    return r;
  };
  const sentencia = (real) => ({
    __real: real,
    bind: (...v) => sentencia(real.bind(...v)),
    all: async () => anotar(await real.all()),
    run: async () => anotar(await real.run()),
    // first() no devuelve meta: se mide con all(), que lee lo mismo.
    first: async (columna) => {
      const r = anotar(await real.all());
      const fila = (r.results || [])[0];
      if (fila === undefined) return null;
      return columna ? fila[columna] : fila;
    },
    raw: async (o) => {
      anotar(await real.all());
      return real.raw(o);
    },
  });
  return {
    prepare: (sql) => sentencia(db.prepare(sql)),
    batch: async (lista) => {
      const res = await db.batch(lista.map((s) => (s && s.__real) || s));
      res.forEach(anotar);
      return res;
    },
    exec: (sql) => db.exec(sql),
    dump: () => db.dump(),
  };
}

export function cabecerasDeMedicion(response, cuenta) {
  const r = new Response(response.body, response);
  r.headers.set("X-D1-Consultas", String(cuenta.consultas));
  r.headers.set("X-D1-Filas-Leidas", String(cuenta.leidas));
  r.headers.set("X-D1-Filas-Escritas", String(cuenta.escritas));
  return r;
}
