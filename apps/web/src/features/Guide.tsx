import { DataTable, Help, Muted, PageHeader, Panel } from '@deploy/ui';
import { PLACES } from './glossary.ts';
import { LINKS, Topic } from './help.tsx';

export function Guide() {
  return (
    <>
      <PageHeader title={PLACES.guide.name} term={PLACES.guide.term} subtitle="Lo básico primero; lo demás, plegado." />
      <Panel title="Los nombres del puerto">
        <Muted>Dársena usa palabras de puerto en algunas secciones. Al lado va siempre el nombre de toda la vida.</Muted>
        <DataTable caption="Glosario" columns={['En Dársena', 'Es', 'Para qué sirve']}
          rows={Object.entries(PLACES).map(([id, place]) => ({ id, cells: [<strong>{place.name}</strong>, place.term ?? place.name, place.about] }))} />
      </Panel>
      <Panel title="Publicar una app en 4 pasos">
        <Muted>1. En Puerto pulsa Añadir y elige tu repositorio.</Muted>
        <Muted>2. Si necesita una base de datos, añádela y conéctala en la pestaña Conexiones.</Muted>
        <Muted>3. Pon sus variables y, si debe verse en internet, un dominio en Configuración.</Muted>
        <Muted>4. Despliega eligiendo una release. El mapa te dice si quedó en verde.</Muted>
      </Panel>
      <Panel title="Palabras que verás">
        <Help title="Imagen, servicio y réplica" links={[LINKS.docker, LINKS.swarm]}>
          <p>La imagen es tu app empaquetada. Un servicio es esa imagen corriendo. Las réplicas son copias iguales para aguantar más o no cortar al actualizar.</p>
        </Help>
        <Help title="Volumen">
          <p>La carpeta donde una base guarda sus datos. Sobrevive a despliegues. Dársena nunca la borra sola.</p>
        </Help>
        <Help title="Entorno">
          <p>Una instalación separada de lo mismo, con sus variables y datos: por ejemplo Quality para probar y Producción para la gente.</p>
        </Help>
        <Help title="Red">
          <p>Quién puede hablar con quién. Cada servicio tiene la suya y solo entran las apps conectadas.</p>
        </Help>
      </Panel>
      <Panel title="Bases de datos">
        <Help title="Aprende cada una" links={[LINKS.postgres, LINKS.mysql, LINKS.mariadb, LINKS.mongodb, LINKS.redis]}>
          <p>PostgreSQL es la opción habitual si no sabes cuál. Redis es para caché y colas, no como único sitio de datos importantes.</p>
        </Help>
        <Help title="Avanzado: compartir una base">
          <p>Cada app recibe su usuario y su base. "Cuenta principal" da acceso total y solo tiene sentido para datos que ya existían.</p>
          <p>En Redis cada app tiene usuario y contraseña propios, pero las claves son comunes: usa un prefijo por app.</p>
        </Help>
      </Panel>
      <Panel title="Cuando algo va mal">
        <Topic id="logs" />
        <Help title="El despliegue falló">
          <p>Mira el mensaje en Despliegue y luego los logs. Lo habitual: falta una variable, el puerto interno no coincide o la base no está conectada.</p>
        </Help>
        <Help title="Avanzado: volver atrás">
          <p>En Despliegue, abre Historial y rollback. Recupera imagen y variables de aquella vez; no deshace cambios en los datos.</p>
        </Help>
      </Panel>
    </>
  );
}
