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

export function TermsEs() {
  return (
    <main className="container mx-auto px-4 py-8 max-w-4xl">
      <h1 className="text-3xl font-bold mb-2">Términos del servicio</h1>
      <p className="text-muted-foreground mb-6">Última actualización: 28 de septiembre de 2026</p>
      <div className="grid gap-6">
        <Section title="1. Aceptación de los términos">
          <p>Al acceder a Booru Prompt Gallery (“la aplicación”) o usarla, aceptas estos Términos del servicio y nuestra <Link href="/privacy" className={LINK}>Política de privacidad</Link>. Si no estás de acuerdo, no uses la aplicación.</p>
        </Section>
        <Section title="2. Qué es la aplicación">
          <p>La aplicación es una herramienta gratuita que obtiene imágenes y tags de sitios de imágenes de terceros de tipo booru y los convierte en prompts de texto para herramientas de arte con IA. No aloja imágenes; las imágenes y los tags los sirven sus respectivos proveedores.</p>
        </Section>
        <Section title="3. Requisitos y contenido para adultos">
          <p>Algunos de los proveedores disponibles (incluidos Rule34, e621 y Floofgens) contienen material explícito o para adultos (NSFW). Debes tener la mayoría de edad legal en tu jurisdicción, <strong>al menos 18 años</strong>, para ver ese contenido. Activar o desactivar el filtro de contenido y elegir el material que muestras es responsabilidad exclusivamente tuya.</p>
        </Section>
        <Section title="4. Uso aceptable">
          <p>Te comprometes a no:</p>
          <ul className={LIST}>
            <li>Usar la aplicación con fines ilícitos o en contra de cualquier ley aplicable.</li>
            <li>Abusar de la aplicación o de las API de terceros que utiliza, sobrecargarlas, extraer sus datos de forma masiva o eludir sus límites de solicitudes.</li>
            <li>Intentar interrumpir el servicio, hacerle ingeniería inversa con fines maliciosos u obtener acceso no autorizado.</li>
            <li>Usar la aplicación para acceder a contenido ilegal en tu jurisdicción o generarlo.</li>
          </ul>
          <p>Podemos restringir o suspender el acceso si se hace un mal uso del servicio o si el uso pone en riesgo la estabilidad de la aplicación o de sus proveedores.</p>
        </Section>
        <Section title="5. Proveedores de terceros y su contenido">
          <p>Todas las imágenes, tags, clasificaciones y metadatos que muestra la aplicación los suministran proveedores independientes a través de sus API públicas. Booru Prompt Gallery no está afiliada a ninguno de ellos ni cuenta con su respaldo o patrocinio, y no controla lo que publican.</p>
          <ul className={LIST}>
            <li><strong>Sin revisión ni respaldo.</strong> No creamos, subimos, revisamos previamente, moderamos ni respaldamos contenido de terceros. Que aparezca en la aplicación no significa que lo aprobemos ni que garanticemos su legalidad, exactitud o idoneidad.</li>
            <li><strong>El contenido puede ser objetable.</strong> El contenido de terceros puede ser ofensivo, explícito, inexacto, infringir derechos o resultar objetable por otros motivos. Accedes a él bajo tu propia responsabilidad.</li>
            <li><strong>Las clasificaciones y los tags pueden estar mal.</strong> El filtro de contenido depende de las clasificaciones y los tags que asignan los proveedores y sus usuarios. Pueden faltar o ser incorrectos, así que el filtro no puede garantizar que nunca aparezca contenido para adultos.</li>
            <li><strong>Solo retransmisión técnica.</strong> Cuando la aplicación retransmite o guarda temporalmente imágenes o respuestas de las API, lo hace de forma automática y solo por rendimiento y compatibilidad, sin inspeccionar ni alterar el contenido.</li>
            <li><strong>Disponibilidad de los proveedores.</strong> Los proveedores pueden cambiar, limitar, restringir o retirar sus API en cualquier momento. No somos responsables de las interrupciones, pérdidas de datos o cambios que provoquen.</li>
            <li><strong>Enlaces externos.</strong> Los enlaces a los sitios de los proveedores o a las fuentes originales se ofrecen por comodidad; esos sitios se rigen por sus propios términos y políticas de privacidad.</li>
          </ul>
          <p>Cualquier reclamación sobre contenido de terceros, incluidas las de derechos de autor o las solicitudes de retirada, debe dirigirse al proveedor que lo aloja. Si nos informas de un contenido con la herramienta de comentarios, podemos ocultarlo en la aplicación a nuestro criterio, pero retirarlo de la fuente sigue siendo responsabilidad del proveedor.</p>
        </Section>
        <Section title="6. Propiedad intelectual y prompts generados">
          <p>Todas las imágenes, tags y metadatos son propiedad de sus respectivos dueños y proveedores, y están sujetos a los términos de esos proveedores. La aplicación no reclama la propiedad del contenido de terceros. Puedes usar los prompts que generes; eres responsable de cómo los usas y de cumplir los términos de cualquier modelo o plataforma de IA con los que los utilices.</p>
        </Section>
        <Section title="7. Cuentas">
          <p>Las cuentas son opcionales y solo se usan para sincronizar favoritos y preferencias. Eres responsable de mantener el acceso al correo asociado a tu cuenta. Puedes solicitar la eliminación de la cuenta en cualquier momento con la herramienta de comentarios de la aplicación.</p>
        </Section>
        <Section title="8. Exención de garantías">
          <p>La aplicación se ofrece <strong>“tal cual”</strong> y <strong>“según disponibilidad”</strong>, sin garantías de ningún tipo, expresas o implícitas. No garantizamos que el servicio sea ininterrumpido o esté libre de errores, ni que los proveedores de terceros sigan disponibles. La disponibilidad de cualquier proveedor o función puede cambiar o eliminarse en cualquier momento.</p>
        </Section>
        <Section title="9. Limitación de responsabilidad">
          <p>En la máxima medida que permita la ley, Booru Prompt Gallery y su creador no serán responsables de ningún daño indirecto, incidental o consecuente derivado de tu uso de la aplicación o del contenido que sirven los proveedores de terceros. Como la aplicación se ofrece gratis, cualquier responsabilidad directa queda limitada en la mayor medida que permita la ley.</p>
          <p>Sin perjuicio de lo anterior, no somos responsables del contenido, las clasificaciones, los tags o los metadatos que suministre un proveedor de terceros, ni de las pérdidas o daños que resulten de verlos, descargarlos, compartirlos o confiar en ellos.</p>
        </Section>
        <Section title="10. Indemnización">
          <p>Aceptas indemnizar y eximir de responsabilidad a Booru Prompt Gallery y a su creador frente a cualquier reclamación, daño o gasto (incluidos los honorarios legales razonables) que se derive de tu uso de la aplicación, de tu uso de contenido de terceros o de prompts generados, o de tu incumplimiento de estos Términos o de los de cualquier proveedor.</p>
        </Section>
        <Section title="11. Cambios en estos términos">
          <p>Podemos actualizar estos Términos de vez en cuando. Los cambios importantes se reflejarán en la fecha de “Última actualización” de arriba. Si sigues usando la aplicación después de los cambios, aceptas los Términos revisados.</p>
        </Section>
        <Section title="12. Contacto">
          <p>¿Tienes preguntas sobre estos Términos? Escríbenos con la herramienta de <strong>comentarios</strong> de la aplicación.</p>
        </Section>
      </div>
    </main>
  )
}
