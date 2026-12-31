import type { LocalizedNotes } from "./localized-update-notes"

/** Spanish release notes: see LocalizedNotes for how they line up with RELEASES. */
export const UPDATE_NOTES_ES: LocalizedNotes = {
  "10.21.0": [
    {
      kind: "new",
      title: "Packs para un personaje sin nombre",
      body: "Un pack ya no necesita un tag de personaje. Describe a tu propio personaje, o pega el prompt que usas con imágenes de referencia o un LoRA, y sus conjuntos, poses y lugares saldrán de posts reales, como en cualquier otro pack.",
    },
    {
      kind: "new",
      title: "Elige qué varía de tu prompt",
      body: "Al empezar un pack desde un prompt, ahora ves cómo se ha leído y eliges si su conjunto, su pose y su lugar se quedan igual o varían. Puedes cambiarlo después en el pack.",
    },
    {
      kind: "improved",
      title: "Los packs entienden mejor tu prompt",
      body: "Las descripciones que no son tags de los boorus, como \"silver breastplate armor\", van ahora a su fila en lugar de a Estilo. También puedes pegar frases normales.",
    },
    {
      kind: "fixed",
      title: "El género y la especie correctos",
      body: "Un personaje masculino sin nombre ya no se convierte en chica, y los packs dejan de tomar los rasgos animales del personaje del post original, como \"wolf girl\".",
    },
  ],
  "10.20.3": [
    {
      kind: "improved",
      title: "Las listas largas de favoritos cargan antes",
      body: "Si tienes más de mil favoritos, la lista completa aparece ahora mucho antes.",
    },
    {
      kind: "improved",
      title: "Las búsquedas empiezan antes",
      body: "Una búsqueda o un filtro nuevo en Danbooru, Gelbooru o Rule34 ya no espera un segundo de más antes de empezar, salvo que acabes de hacer otra.",
    },
    {
      kind: "improved",
      title: "Crear packs va más fluido",
      body: "Cambiar una opción de un pack ya no congela la página mientras se vuelven a calcular las escenas.",
    },
    {
      kind: "improved",
      title: "El Historial de prompts se abre antes",
      body: "En el panel de la extensión, un Historial de prompts largo se abre y responde más rápido.",
    },
  ],
  "10.20.2": [
    {
      kind: "fixed",
      title: "Prompt correcto al importar una imagen",
      body: "Importar y limpiar podía poner el prompt negativo de una imagen en lugar de su prompt, por ejemplo con algunas imágenes de ComfyUI. Ahora elige el correcto y también lee prompts con texto en japonés u otros alfabetos que antes no encontraba.",
    },
  ],
  "10.20.1": [
    {
      kind: "improved",
      title: "Más fácil elegir tu idioma",
      body: "Si la web está en el idioma de tu navegador, ahora te lo pregunta en el centro de la pantalla y no en una esquina.",
    },
  ],
  "10.20.0": [
    {
      kind: "new",
      title: "En japonés y en ruso",
      body: "Ahora la galería también está en japonés y en ruso, además de en español y en chino simplificado. Elige tu idioma en el menú del globo, arriba a la derecha.",
    },
    {
      kind: "improved",
      title: "Se abre en tu idioma",
      body: "En tu primera visita, la web se abre en el idioma de tu navegador si lo tiene. Si ya la usabas en inglés, te pregunta una vez si quieres cambiar.",
    },
  ],
}
