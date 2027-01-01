/*
 * Icons and brand. A self-explanatory icon goes without text, but always with an
 * accessible name and Sillar's tooltip on hover or focus.
 */
import {
  Activity, ArrowLeft, Boxes, BookOpen, Globe, HardDrive, Home, KeyRound, Layers, LayoutGrid, Plus, ScrollText,
  Server, Settings, Trash2, Unlink, Users, Volume2, type LucideIcon,
} from 'lucide-react';
import harbor from './harbor.svg?raw';

const ICONS = {
  home: Home, projects: LayoutGrid, nodes: Server, resources: HardDrive, domains: Globe, environments: Layers,
  members: Users, audit: ScrollText, tokens: KeyRound, settings: Settings, guide: BookOpen, add: Plus, back: ArrowLeft,
  remove: Trash2, disconnect: Unlink, activity: Activity, apps: Boxes, sound: Volume2,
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

/** A dock basin: the quay that embraces the water and the containers it keeps. */
export const Logo = () => <img className="ui-logo" src="logo.svg" alt="" width={28} height={28} />;

/** House illustration: a moored boat. It only decorates empty moments. The website uses the same drawing. */
export const Harbor = () => <span dangerouslySetInnerHTML={{ __html: harbor }} />;
