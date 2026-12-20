// Script dentro de la pestana de WhatsApp Web.
//
// Solo obedece a la propia extension. Nunca lee ni guarda conversaciones: su
// unico trabajo es comprobar el chat abierto, escribir el mensaje de la cola y
// confirmar que ha salido. Mientras actua, muestra un aviso discreto para que
// el organizador sepa por que aparece texto en la caja.

(function () {
  "use strict";
  if (window.__oraculoPublicador) return;
  window.__oraculoPublicador = true;

  var W = globalThis.WhatsAppDom;
  var aviso = null;

  function mostrarAviso(texto) {
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.setAttribute("role", "status");
      aviso.style.cssText = [
        "position:fixed", "left:12px", "bottom:12px", "z-index:2147483647",
        "background:#1b100d", "color:#f0d38c", "border:1px solid #d9b66f", "border-radius:8px",
        "padding:8px 12px", "font:13px/1.3 Georgia,serif", "box-shadow:0 6px 20px rgba(0,0,0,.4)",
        "pointer-events:none", "max-width:320px"
      ].join(";");
      document.documentElement.appendChild(aviso);
    }
    aviso.textContent = texto;
    aviso.style.display = "block";
  }

  function ocultarAviso() {
    if (aviso) aviso.style.display = "none";
  }

  chrome.runtime.onMessage.addListener(function (mensaje, remitente, responder) {
    if (remitente.id !== chrome.runtime.id || !mensaje) return;

    if (mensaje.tipo === "estado") {
      responder({ grupoAbierto: W.esElGrupo(document, mensaje.grupo) });
      return;
    }

    if (mensaje.tipo === "diagnostico") {
      responder(W.diagnostico(document, mensaje.grupo));
      return;
    }

    if (mensaje.tipo === "buscar") {
      responder({ encontrado: Boolean(W.buscarEnviado(document, mensaje.texto)) });
      return;
    }

    if (mensaje.tipo === "enviar") {
      var manual = mensaje.opciones && mensaje.opciones.confirmarManual;
      var conImagen = mensaje.opciones && mensaje.opciones.imagen;
      mostrarAviso(manual
        ? "Oráculo del Norte: mensaje preparado. Revísalo y pulsa Enviar."
        : conImagen ? "Oráculo del Norte: publicando una imagen en el grupo…" : "Oráculo del Norte: publicando en el grupo…");
      W.enviar(document, mensaje.texto, mensaje.grupo, mensaje.opciones).then(
        function (r) { ocultarAviso(); responder(r); },
        function (e) {
          ocultarAviso();
          // No se sabe en que punto fallo: se trata como incierto para que
          // nunca se reenvie a ciegas.
          responder({ resultado: "sin_confirmar", motivo: "excepcion", detalle: String((e && e.message) || e) });
        }
      );
      return true;
    }
  });
})();
