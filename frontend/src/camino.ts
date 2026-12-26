// Cuenta el camino de quien llega sin cuenta (portada, camara, foto, respuesta, entrar) para ver donde se va la gente.
// Es un numero por dia en el servidor: no se manda el dispositivo, ni la sesion, ni nada escrito, y no se guarda nada
// en el telefono. Por eso no depende del aviso de cookies. Cada paso cuenta una vez por cada vez que se abre la app.
import { API, getToken } from "@/src/api";
import { isNoTrack } from "@/src/analytics";

export type Step = "front" | "ask" | "sent" | "answer" | "steps" | "login" | "code" | "account" | "week_open" | "week_answer";

const seen = new Set<Step>();

function send(step: Step) {
  if (seen.has(step) || isNoTrack()) return;
  seen.add(step);
  // Sin esperar ni reintentar: si falla, se pierde un numero, nunca se molesta a la persona.
  fetch(`${API}/camino`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-BeHappy-Client": "app" },
    body: JSON.stringify({ step }),
    keepalive: true,
  }).catch(() => {});
}

/** Un paso del camino sin cuenta. Con la sesion abierta no cuenta. */
export function anonStep(step: "front" | "ask" | "sent" | "answer" | "steps" | "login" | "code") {
  if (getToken()) return;
  // Respuesta y pasos solo si la foto se mando en esta misma visita: volver a abrir una respuesta vieja no es avanzar.
  if ((step === "answer" || step === "steps") && !seen.has("sent")) return;
  send(step);
}

/** Cuenta recien creada, o correo de la semana abierto y contestado (con cuenta o sin ella). */
export const countStep = (step: "account" | "week_open" | "week_answer") => send(step);
