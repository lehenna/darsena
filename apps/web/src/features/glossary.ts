/*
 * The harbor names of each section, always next to the everyday term so nobody
 * gets lost. Change them here and in docs/glossary.md.
 */
import { msg } from '@deploy/contracts';

export type Section = 'home' | 'projects' | 'nodes' | 'resources' | 'domains' | 'environments' | 'members' | 'audit' | 'tokens' | 'settings' | 'guide';

export interface Place {
  /** What Dársena calls it. */
  name: string;
  /** What any other tool calls it. Absent when the name is already that. */
  term?: string;
  about: string;
}

export const PLACES: Record<Section, Place> = {
  home: { name: msg('Port'), term: msg('Home'), about: msg('Everything that is running, how it is doing and who uses what.') },
  projects: { name: msg('Docks'), term: msg('Projects'), about: msg('Each dock gathers the apps and databases of one project.') },
  nodes: { name: msg('Fleet'), term: msg('Servers'), about: msg('The machines that carry the load: where your apps run.') },
  resources: { name: msg('Warehouse'), term: msg('Resources'), about: msg("Docker's volumes, networks and images.") },
  domains: { name: msg('Lighthouses'), term: msg('Domains'), about: msg('The addresses by which your apps are found from outside.') },
  environments: { name: msg('Environments'), about: msg('Separate installations of the same thing, such as testing and production.') },
  members: { name: msg('Crew'), term: msg('Members'), about: msg('Who can get in and what they can do.') },
  audit: { name: msg('Logbook'), term: msg('Audit log'), about: msg('The record of who did what and when.') },
  tokens: { name: msg('Passes'), term: msg('API tokens'), about: msg('Keys for another application to query or operate this panel.') },
  settings: { name: msg('Helm'), term: msg('Settings'), about: msg("The panel's own configuration.") },
  guide: { name: msg('Nautical chart'), term: msg('Guide'), about: msg('How to do each thing and what each name means.') },
};
