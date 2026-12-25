import type { LocalizedNotes } from "./localized-update-notes"

/** Spanish release notes: see LocalizedNotes for how they line up with RELEASES. */
export const UPDATE_NOTES_ES: LocalizedNotes = {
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
  "10.17.0": [
    {
      kind: "new",
      title: "Fondos detallados en los packs",
      body: "Cada prompt de escena recibe un lugar, una luz y un ambiente que encajan con ella, en vez de un fondo liso. Una escena que ya tiene lugar lo conserva y recibe una luz a juego, y las escenas para adultos solo ocurren en lugares privados o apartados. Para conservar el fondo de cada escena, elige Fondos originales junto a Lugar.",
    },
    {
      kind: "new",
      title: "Repetir tags generales",
      body: "Un nuevo interruptor en Personalizar prompt pone el tag general antes de los tags concretos de ropa y pelo, como skirt, black skirt. Algunos modelos, como Anima, siguen mejor los prompts más densos.",
    },
    {
      kind: "improved",
      title: "Prompts de pack más limpios",
      body: "Los prompts de escena dejan fuera lo que los modelos de imagen suelen dibujar mal: objetos pequeños como tazas o teléfonos, manos juntas, pendientes y anillos en planos de cuerpo entero, y contenido para adultos de dos personas en prompts de una sola, salvo que lo pidas. Un plano de cuerpo entero de pie en una imagen alta pasa a ser un cowboy shot para que la figura no salga aplastada.",
    },
    {
      kind: "fixed",
      title: "Personajes con su propia ropa",
      body: "Con el conjunto habitual elegido, muchos personajes populares se quedaban con la ropa de cada escena porque la web no conocía su conjunto. Ahora lo tienen muchos más, y los packs de personajes aleatorios esperan al conjunto de cada personaje nuevo antes de crear los prompts. Los sorteos tampoco eligen ya un disfraz o un acompañante de un personaje como si fuera otra persona.",
    },
    {
      kind: "fixed",
      title: "Packs cuestionables y explícitos",
      body: "Con tu personaje en su conjunto habitual o en uno que hayas elegido, cada prompt conserva lo que muestra su escena, así que la pose y la ropa ya no se contradicen. Las escenas en las que el sitio no cuenta a la pareja aparecen ahora en la opción correcta de Personas, en lugar de salir como A solas con los tags de la pareja dentro.",
    },
  ],
  "10.16.1": [
    {
      kind: "fixed",
      title: "Reglas de tags en prompts con frases",
      body: "Con una regla como girl a woman, los prompts escritos con frases ahora describen “a woman”. Antes decían “a figure” y añadían 1woman al final como un detalle más. El conjunto aleatorio también vuelve a funcionar en esos prompts.",
    },
  ],
  "10.16.0": [
    {
      kind: "new",
      title: "Flujos de trabajo sincronizados con ComfyUI",
      body: "Guarda un flujo de trabajo en ComfyUI y la galería recoge el cambio sola, con la opción de deshacer y una lista breve de lo que cambió. Los nodos que elegiste se conservan. Para tenerlo, actualiza el nodo Booru Prompt Gallery en ComfyUI; con un nodo más antiguo, los ajustes rápidos avisan del cambio y lo traes con un clic.",
    },
    {
      kind: "new",
      title: "Ajustes rápidos junto a Enviar",
      body: "El botón de controles junto al indicador de ComfyUI cambia la fuerza de los LoRA, el modelo, los pasos, el CFG, el sampler, el scheduler, la semilla y el prompt negativo de tus próximos envíos, sin tocar el flujo de trabajo. Puedes crear hasta 8 imágenes por envío, cada una con su semilla. Tus valores se conservan cuando el flujo se actualiza y puedes guardarlos como preajustes.",
    },
    {
      kind: "improved",
      title: "Comprobaciones de ComfyUI más rápidas",
      body: "Ctrl+Shift+Enter vuelve a enviar el último prompt. La imagen a tamaño completo muestra los ajustes que usó ComfyUI. Los ajustes rápidos avisan si a tu ComfyUI le falta un modelo o un LoRA del flujo de trabajo, y señalan el ajuste en el que ComfyUI se detuvo con un error.",
    },
  ],
}
