// Tarjeta "Listado para los jugadores" de la pestana Inscripcion.
//
// Comparte con los jugadores un enlace con la lista de inscritos, donde cada
// uno puede dejar su telefono si no lo tiene. El enlace lleva un codigo
// aleatorio; "Cambiar el enlace" invalida el anterior y "Dejar de compartir" lo
// apaga.

(function () {
  "use strict";

  var M = window.MesaControl;
  if (!M) return;

  var $ = function (id) { return document.getElementById(id); };
  var estado = null; // { activo, codigo }

  function eventoId() {
    var d = M.estado.datos;
    return d && d.evento ? d.evento.id : null;
  }

  function enlace() {
    return estado && estado.codigo ? location.origin + "/evento/lista/#c=" + estado.codigo : "";
  }

  function mensaje() {
    var d = M.estado.datos;
    var nombre = d && d.evento ? d.evento.nombre : "el evento";
    return "Lista de inscritos de " + nombre + ". Si te falta el teléfono, ponlo junto a tu nombre y te mandamos tu enlace personal por WhatsApp:\n" + enlace();
  }

  function cargar() {
    var id = eventoId();
    if (!id) return;
    M.api("/api/evento/admin/listado?evento_id=" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) return;
      estado = r.datos;
      pintar();
    });
  }

  function pintar() {
    var activo = Boolean(estado && estado.activo);
    $("ls-inactivo").classList.toggle("hidden", activo);
    $("ls-activo").classList.toggle("hidden", !activo);
    $("ls-enlace").value = activo ? enlace() : "";
  }

  function accion(nombre, ok) {
    return M.api("/api/evento/admin/listado", {
      method: "POST",
      body: JSON.stringify({ evento_id: eventoId(), accion: nombre })
    }).then(function (r) {
      if (!r.ok) { M.avisar(r.datos.error || "No se pudo cambiar el listado", true); return false; }
      estado = r.datos;
      pintar();
      if (ok) M.avisar(ok);
      return true;
    });
  }

  document.addEventListener("mesa:evento", function () { estado = null; cargar(); });
  document.addEventListener("mesa:pestana", function (ev) { if (ev.detail === "inscripcion") cargar(); });

  $("ls-compartir").addEventListener("click", function () {
    accion("compartir", "Listado compartido: manda el enlace al grupo.");
  });

  $("ls-whatsapp").addEventListener("click", function () {
    // Sin numero: WhatsApp deja elegir el chat o el grupo.
    window.open("https://wa.me/?text=" + encodeURIComponent(mensaje()), "_blank", "noopener");
  });

  $("ls-copiar").addEventListener("click", function () {
    var texto = enlace();
    var hecho = function () { M.avisar("Enlace copiado."); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(hecho, function () { prompt("Copia el enlace:", texto); });
    } else {
      prompt("Copia el enlace:", texto);
    }
  });

  $("ls-abrir").addEventListener("click", function () { window.open(enlace(), "_blank", "noopener"); });

  $("ls-nuevo").addEventListener("click", function () {
    if (!confirm("Se crea un enlace nuevo y el que ya enviaste deja de funcionar. ¿Seguir?")) return;
    accion("nuevo_enlace", "Enlace nuevo creado. El anterior ya no funciona.");
  });

  $("ls-dejar").addEventListener("click", function () {
    if (!confirm("Los jugadores dejarán de ver el listado. ¿Seguir?")) return;
    accion("dejar", "El listado ya no se comparte.");
  });
})();
