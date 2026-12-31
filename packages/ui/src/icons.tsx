/*
 * Iconos y marca. Un icono que se entiende solo va sin texto, pero siempre con
 * nombre accesible y con la ayuda de Sillar al pasar o enfocar.
 */
import {
  Activity, ArrowLeft, Boxes, BookOpen, Globe, HardDrive, Home, KeyRound, Layers, LayoutGrid, Plus, ScrollText,
  Server, Settings, Trash2, Unlink, Users, type LucideIcon,
} from 'lucide-react';
import harbor from './harbor.svg?raw';

const ICONS = {
  home: Home, projects: LayoutGrid, nodes: Server, resources: HardDrive, domains: Globe, environments: Layers,
  members: Users, audit: ScrollText, tokens: KeyRound, settings: Settings, guide: BookOpen, add: Plus, back: ArrowLeft,
  remove: Trash2, disconnect: Unlink, activity: Activity, apps: Boxes,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const Shape = ICONS[name];
  return <Shape size={size} strokeWidth={2} aria-hidden="true" focusable="false" />;
}

export function IconButton({ icon, label, intent, onClick }: { icon: IconName; label: string; intent?: 'danger'; onClick: () => void }) {
  return (
    <button type="button" className={`ui-icon-button${intent ? ' ui-icon-danger' : ''}`} aria-label={label} data-tip={label} onClick={onClick}>
      <Icon name={icon} />
    </button>
  );
}

/** Una dársena: el muelle que abraza el agua y los contenedores que guarda. */
export const Logo = () => <img className="ui-logo" src="logo.svg" alt="" width={28} height={28} />;

/** Ilustración de la casa: un barco atracado. Solo decora los momentos sin contenido. El dibujo es el mismo que usa la web. */
export const Harbor = () => <span dangerouslySetInnerHTML={{ __html: harbor }} />;
