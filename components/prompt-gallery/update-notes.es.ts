import type { LocalizedNotes } from "./localized-update-notes"

/** Spanish release notes: see LocalizedNotes for how they line up with RELEASES. */
export const UPDATE_NOTES_ES: LocalizedNotes = {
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
  "10.19.0": [
    {
      kind: "new",
      title: "En español y en chino",
      body: "Ya puedes usar la galería en español o en chino simplificado. Elige tu idioma en el menú del globo, arriba a la derecha. Los tags y los prompts siguen en inglés, porque es lo que entienden los sitios y los modelos de imagen.",
    },
    {
      kind: "improved",
      title: "Errores de búsqueda más claros",
      body: "Cuando una búsqueda falla, el mensaje explica el motivo con palabras sencillas: por ejemplo, que la fuente va lenta, que está limitando las solicitudes o que no se puede conectar con ella.",
    },
  ],
  "10.18.0": [
    {
      kind: "new",
      title: "Tus propias listas de personajes",
      body: "Los personajes aleatorios de un pack ahora pueden salir de una lista hecha por ti. En Quién, abre Personajes aleatorios, elige Mis listas y añade personajes por su nombre, o pega varios separados por comas. Cada prompt recibe uno al azar. Puedes tener varias listas y editarlas cuando quieras.",
    },
  ],
}
