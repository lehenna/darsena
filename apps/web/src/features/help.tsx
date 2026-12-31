import { Help } from '@deploy/ui';

const link = (label: string, href: string) => ({ label, href });
export const LINKS = {
  docker: link('Qué es Docker', 'https://docs.docker.com/get-started/docker-overview/'),
  swarm: link('Conceptos de Docker Swarm', 'https://docs.docker.com/engine/swarm/key-concepts/'),
  releases: link('Crear releases en GitHub', 'https://docs.github.com/en/repositories/releasing-projects-on-github'),
  env: link('Configuración en variables de entorno', 'https://12factor.net/es/config'),
  tailscale: link('Instalar Tailscale', 'https://tailscale.com/kb/1017/install'),
  origin: link('Certificados de origen de Cloudflare', 'https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/'),
  postgres: link('Tutorial de PostgreSQL', 'https://www.postgresql.org/docs/current/tutorial.html'),
  mysql: link('Tutorial de MySQL', 'https://dev.mysql.com/doc/refman/8.4/en/tutorial.html'),
  mariadb: link('Documentación de MariaDB', 'https://mariadb.com/kb/en/documentation/'),
  mongodb: link('Manual de MongoDB', 'https://www.mongodb.com/docs/manual/'),
  redis: link('Documentación de Redis', 'https://redis.io/docs/latest/'),
};

const TOPICS = {
  map: {
    title: '¿Cómo leo este mapa?',
    body: ['Cada tarjeta es algo que corre en tus servidores. Arriba van las bases de datos y servicios; debajo, las apps de cada proyecto.',
      'Verde: funciona. Ámbar: revísalo (faltan réplicas, hay cambios sin aplicar o no tiene copia). Rojo: no funciona o falló. Morado: está trabajando.',
      'Las etiquetas de una tarjeta dicen qué usa o quién la usa.'],
    links: [LINKS.docker],
  },
  deploy: {
    title: '¿Qué pasa al desplegar?',
    body: ['Se descarga la imagen, se arrancan las réplicas nuevas y solo entonces se retiran las anteriores. Si no arrancan, se vuelve atrás.',
      'Las apps salen de una release de GitHub. Las bases de datos usan una versión fija.'],
    links: [LINKS.releases, LINKS.swarm],
  },
  connections: {
    title: '¿Qué es una conexión?',
    body: ['Dice que una app usa una base de datos o servicio. Dársena crea el usuario, pone la red y entrega la dirección en una variable como DATABASE_URL: tu código solo tiene que leerla.',
      'Después de conectar o desconectar hay que volver a desplegar la app. Desconectar no borra datos.'],
    links: [LINKS.env],
  },
  vars: {
    title: '¿Secreta o común?',
    body: ['Una secreta se guarda cifrada y no vuelve a mostrarse: úsala para contraseñas y tokens. Una común se puede ver y editar.',
      'Las de build se usan al construir la imagen y quedan escritas en ella: nunca pongas secretos ahí.'],
    links: [LINKS.env],
  },
  jobs: {
    title: '¿Qué es un backup aquí?',
    body: ['Una copia de la base que se sube a tu almacenamiento a través de Blobgate, con la frecuencia y la duración que elijas. Es copia completa, no incremental.',
      'Una copia que nunca has restaurado no está comprobada: prueba a restaurar en Quality.'],
    links: [],
  },
  logs: {
    title: '¿Cómo leo los logs?',
    body: ['Es lo que el servicio va escribiendo. Empieza por las líneas rojas (errores) y mira lo que pasó justo antes.',
      'Los botones de nivel filtran y la búsqueda mira el texto de lo cargado. Se actualiza cada 2 segundos; al subir se cargan las líneas anteriores.'],
    links: [],
  },
  domains: {
    title: '¿Qué certificado elijo?',
    body: ['Automático: para dominios que apuntan a la IP pública del servidor. Propio: pegas certificado y clave, por ejemplo un certificado de origen de Cloudflare (solo vale con su proxy activado).'],
    links: [LINKS.origin],
  },
  resources: {
    title: '¿Qué son y cuándo borrarlos?',
    body: ['Volumen: donde una app guarda datos que sobreviven a sus reinicios. Red: por donde se hablan los contenedores. Imagen: el programa empaquetado que se ejecuta.',
      'Solo se puede borrar lo que nadie usa ni tiene reservado. Las imágenes sin uso de tus apps se limpian solas. Un volumen creado aquí puede usarse desde la pestaña Configuración de una app.'],
    links: [LINKS.swarm],
  },
  nodes: {
    title: '¿Para qué sumar servidores?',
    body: ['Para repartir carga y que las apps sin datos sigan si uno cae. Las bases de datos se quedan en su servidor.',
      '"Vaciar" sirve para hacer mantenimiento sin cortar lo que puede moverse.'],
    links: [LINKS.swarm, LINKS.tailscale],
  },
};

export const Topic = ({ id }: { id: keyof typeof TOPICS }) => (
  <Help title={TOPICS[id].title} links={TOPICS[id].links.length ? TOPICS[id].links : undefined}>
    {TOPICS[id].body.map((text) => <p key={text}>{text}</p>)}
  </Help>
);
