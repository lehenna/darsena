/*
 * Los nombres de puerto de cada sección, siempre junto al término de toda la
 * vida para que nadie se pierda. Se cambian aquí y en docs/glossary.md.
 */
export type Section = 'home' | 'projects' | 'nodes' | 'resources' | 'domains' | 'environments' | 'members' | 'audit' | 'tokens' | 'settings' | 'guide';

export interface Place {
  /** Cómo lo llama Dársena. */
  name: string;
  /** Cómo se llama en cualquier otra herramienta. Ausente si el nombre ya es ese. */
  term?: string;
  about: string;
}

export const PLACES: Record<Section, Place> = {
  home: { name: 'Puerto', term: 'Inicio', about: 'Todo lo que está corriendo, cómo está y quién usa qué.' },
  projects: { name: 'Muelles', term: 'Proyectos', about: 'Cada muelle reúne las apps y bases de datos de un mismo proyecto.' },
  nodes: { name: 'Flota', term: 'Servidores', about: 'Las máquinas que llevan la carga: donde corren tus apps.' },
  resources: { name: 'Almacén', term: 'Recursos', about: 'Los volúmenes, redes e imágenes de Docker.' },
  domains: { name: 'Faros', term: 'Dominios', about: 'Las direcciones con las que se encuentran tus apps desde fuera.' },
  environments: { name: 'Entornos', about: 'Instalaciones separadas de lo mismo, como pruebas y producción.' },
  members: { name: 'Tripulación', term: 'Miembros', about: 'Quién puede entrar y qué puede hacer.' },
  audit: { name: 'Bitácora', term: 'Auditoría', about: 'El registro de quién hizo qué y cuándo.' },
  tokens: { name: 'Salvoconductos', term: 'Tokens de API', about: 'Claves para que otra aplicación consulte o maneje este panel.' },
  settings: { name: 'Timón', term: 'Ajustes', about: 'La configuración del propio panel.' },
  guide: { name: 'Carta náutica', term: 'Guía', about: 'Cómo se hace cada cosa y qué significa cada nombre.' },
};
