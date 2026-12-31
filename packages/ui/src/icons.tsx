/*
 * Iconos y marca. Un icono que se entiende solo va sin texto, pero siempre con
 * nombre accesible y con la ayuda de Sillar al pasar o enfocar.
 */
import {
  Activity, ArrowLeft, Boxes, BookOpen, Globe, HardDrive, Home, KeyRound, Layers, LayoutGrid, Plus, ScrollText,
  Server, Settings, Trash2, Unlink, Users, type LucideIcon,
} from 'lucide-react';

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

/** Ilustración de la casa: un barco atracado. Solo decora los momentos sin contenido. */
export const Harbor = () => (
  <svg className="ui-harbor" viewBox="0 0 240 96" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M58 58h112l-14 18H72z" />
    <path d="M78 58V42h22v16M100 58V42h22v16M89 42V28h22v14" />
    <path d="M150 58V36h10" />
    <path d="M206 76V46m-7 0h14M28 76V60m-6 0h12" opacity=".55" />
    <path className="wake" d="M10 82q10-7 20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0t20 0" />
    <path className="wake" d="M50 91q10-6 20 0t20 0t20 0t20 0t20 0t20 0t20 0" opacity=".45" />
  </svg>
);
