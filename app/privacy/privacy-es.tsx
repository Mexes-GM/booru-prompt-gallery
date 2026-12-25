import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="glass-effect">
      <CardHeader><CardTitle>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  )
}

const LINK = "underline hover:text-primary-text"
const LIST = "list-disc pl-5 space-y-2 text-muted-foreground"

export function PrivacyEs() {
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-2">Política de privacidad</h1>
      <p className="text-muted-foreground mb-6">Última actualización: 11 de julio de 2026</p>
      <div className="grid gap-6">
        <Section title="1. Resumen">
          <p>Booru Prompt Gallery (“la aplicación”, “nosotros”) es una herramienta para explorar sitios de imágenes de tipo booru y convertir sus tags en prompts limpios. Se basa en la <strong>minimización de datos</strong>: puedes usar casi todas las funciones sin una cuenta y la mayor parte de tus datos nunca sale de tu navegador.</p>
          <p>Esta página explica exactamente qué datos se guardan, dónde están y qué terceros intervienen.</p>
        </Section>
        <Section title="2. Datos guardados en tu dispositivo">
          <p>De forma predeterminada, la aplicación guarda todo en el <strong>almacenamiento local</strong> de tu navegador. No hace falta una cuenta y no se envía nada a nuestros servidores:</p>
          <ul className={LIST}>
            <li>Favoritos (cuando no has iniciado sesión)</li>
            <li>Historial de copias y tags recientes</li>
            <li>Preajustes, lista negra, pesos de tags y preferencias del filtro de contenido</li>
            <li>Ajustes de la interfaz, como la fuente elegida, el tamaño de las tarjetas y los avisos cerrados</li>
          </ul>
          <p>Puedes borrar todo esto en cualquier momento eliminando los datos de este sitio en tu navegador.</p>
        </Section>
        <Section title="3. Cuentas y sincronización en la nube (opcional)">
          <p>Iniciar sesión es totalmente opcional y solo sirve para <strong>sincronizar tus favoritos y preferencias entre dispositivos</strong>. Se hace con un <strong>enlace mágico</strong> sin contraseña que enviamos a tu correo, así que nunca manejamos ni guardamos una contraseña.</p>
          <p><strong>Qué recopilamos:</strong> solo tu <strong>dirección de correo</strong>, que se usa únicamente como identificador para vincular tu cuenta con tus favoritos y ajustes sincronizados. No la usamos para marketing, ni la vendemos ni la compartimos.</p>
          <p><strong>Dónde está:</strong> los datos de la cuenta y los sincronizados se guardan en <strong>Supabase</strong> (un proveedor de PostgreSQL alojado), que actúa como encargado del tratamiento. Consulta la <a href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>política de privacidad de Supabase</a>.</p>
        </Section>
        <Section title="4. Analítica y uso del producto">
          <p>Usamos analítica para entender cómo se usa la aplicación y decidir qué mejorar. <strong>No</strong> vendemos estos datos, no los usamos para publicidad ni te seguimos por otros sitios web.</p>
          <ul className={LIST}>
            <li>
              <strong>PostHog (analítica de producto):</strong> registramos acciones concretas dentro de la aplicación para entender qué funciones se usan. PostHog guarda un identificador de sesión anónimo en el almacenamiento local de tu navegador (no es una cookie de seguimiento). Registramos, entre otras cosas:
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Búsquedas hechas (longitud, fuente y modo aleatorio activado o no; <em>nunca</em> el texto de la búsqueda)</li>
                <li>Prompts copiados (si era texto convertido con IA o tags sin convertir, y la fuente; <em>nunca</em> el contenido del prompt)</li>
                <li>Tags copiados por categoría (por ejemplo, “apariencia” o “ropa”; <em>nunca</em> el texto de los tags)</li>
                <li>Imágenes descargadas (solo la fuente)</li>
                <li>Conversiones de tags con IA iniciadas y terminadas (nombre del proveedor y si funcionó o no; <em>nunca</em> los tags)</li>
                <li>Función usada: modo Combinar, modo Variantes, ventana Enseñar, tag dinámico abierto o copiado; <em>no se registra ningún contenido</em></li>
                <li>Favorito añadido o quitado; <em>no se registra el ID del post ni su contenido, solo que ocurrió la acción</em></li>
                <li>Formulario de comentarios enviado (solo el tipo: error, función u otro; <em>nunca</em> el mensaje)</li>
                <li>Ajustes de generación cambiados (cuál y si quedó activado o desactivado)</li>
                <li>Opción de fondo cambiada (qué modo se eligió)</li>
                <li>Importación usada (arrastrar y soltar o selector de archivos, y tipo de archivo)</li>
                <li>Filtro de contenido cambiado (valor de la preferencia SFW / NSFW)</li>
                <li>Fuente cambiada (qué booru se eligió)</li>
                <li>Inicio de sesión (no se envía a PostHog ni el correo ni tu identidad)</li>
              </ul>
            </li>
          </ul>
          <p>Si <strong>no has iniciado sesión</strong>, todo lo anterior es completamente anónimo: no se puede vincular contigo. Si <strong>inicias sesión</strong>, la telemetría se asocia al ID anónimo de tu cuenta (un UUID aleatorio) para ayudarnos a resolver problemas. Tu dirección de correo <em>nunca</em> se envía a PostHog.</p>
          <p>PostHog lo opera PostHog, Inc. Consulta su <a href="https://posthog.com/privacy" target="_blank" rel="noopener noreferrer" className={LINK}>política de privacidad</a> para saber cómo trata estos datos.</p>
          <p><strong>Repetición de sesiones:</strong> también podemos grabar repeticiones visuales anonimizadas de cómo se usa la interfaz (clics, desplazamiento y disposición) para corregir problemas. Están configuradas para proteger tu privacidad: <strong>todas las imágenes se bloquean</strong> y nunca se capturan (las miniaturas y las imágenes completas de los boorus, incluido cualquier contenido NSFW, no salen de tu navegador), y <strong>todo el texto de la página se oculta</strong> (los prompts, tags, búsquedas y campos de texto se sustituyen por bloques del mismo tamaño y nunca se envían a PostHog). Los parámetros de búsqueda de la dirección de la página también se eliminan antes de la captura.</p>
        </Section>
        <Section title="5. Seguimiento de errores">
          <p>Para diagnosticar fallos usamos el <strong>seguimiento de errores</strong> de PostHog, el mismo servicio descrito arriba. Los datos de diagnóstico (como el error, su traza e información básica del dispositivo y el navegador) solo se transmiten <strong>cuando ocurre un error</strong>. En el uso normal no enviamos tus prompts, tus favoritos ni el contenido que exploras.</p>
        </Section>
        <Section title="6. Fuentes de terceros">
          <p>Las imágenes y los tags se obtienen de sitios externos (Danbooru, Gelbooru, e621, Floofgens, Aibooru y Rule34). Al explorar, las solicitudes a esos sitios (a veces a través de nuestro proxy de imágenes) pueden revelarles tu dirección IP, como en cualquier solicitud web. No controlamos cómo tratan los datos y te recomendamos leer la política de privacidad de las fuentes que uses.</p>
        </Section>
        <Section title="7. Cookies y almacenamiento local">
          <p>No usamos cookies publicitarias ni de seguimiento entre sitios. Solo usamos cookies funcionales y almacenamiento local para:</p>
          <ul className={LIST}>
            <li>Mantener tu sesión iniciada y segura.</li>
            <li>Guardar tus preferencias y favoritos en tu dispositivo.</li>
            <li>Mantener un identificador de sesión anónimo para nuestra analítica de producto (PostHog) y así entender el uso continuado.</li>
          </ul>
        </Section>
        <Section title="8. Conservación de datos y tus derechos">
          <p>Los datos locales permanecen hasta que los borras. Los datos de la cuenta se conservan mientras la cuenta exista. Tienes derecho a <strong>acceder a tus datos, corregirlos o eliminarlos</strong>.</p>
          <p><strong>Exportar o eliminar tu cuenta:</strong> abre el menú de tu cuenta (tu avatar) y elige “Exportar mis datos” para descargar en JSON todo lo que guardamos sobre ti, o “Eliminar cuenta” para borrar de forma permanente el registro de tu cuenta, tus favoritos, carpetas, artistas guardados y preferencias sincronizadas. Al cerrar sesión, tus preferencias sincronizadas se eliminan de ese navegador. Las direcciones IP que guardamos para prevenir abusos se eliminan a los 7 días (límite de solicitudes) o a los 90 días (sugerencias de tags).</p>
          <p><strong>Desactivar la analítica de producto:</strong> PostHog respeta la señal <strong>Do Not Track</strong> del navegador. También puedes bloquear la analítica con un bloqueador de contenido (por ejemplo, uBlock Origin); la aplicación seguirá funcionando por completo. Borrar el almacenamiento local de este sitio también restablece tu identificador de sesión anónimo de PostHog.</p>
        </Section>
        <Section title="9. Restricción de edad y contenido para adultos">
          <p>Algunas de las fuentes disponibles alojan contenido explícito o para adultos (NSFW). La aplicación está pensada para adultos y debes tener la mayoría de edad legal en tu jurisdicción (al menos 18 años) para ver ese contenido. Hay un filtro de contenido activado donde corresponde, pero eres responsable del material que decidas mostrar.</p>
        </Section>
        <Section title="10. Cambios y contacto">
          <p>Podemos actualizar esta política; los cambios importantes se reflejarán en la fecha de “Última actualización” de arriba. Consulta también nuestros <Link href="/terms" className={LINK}>Términos del servicio</Link>.</p>
          <p>¿Tienes preguntas sobre tus datos o esta política? Escríbenos con la herramienta de <strong>comentarios</strong> de la aplicación.</p>
        </Section>
      </div>
    </main>
  )
}
