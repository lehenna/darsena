import type { Member } from '@deploy/contracts';
import { AccountMenu, Shell, t, type IconName } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { AppView } from './AppView.tsx';
import { Audit } from './Audit.tsx';
import { Domains } from './Domains.tsx';
import { Environments } from './Environments.tsx';
import { PLACES, type Section } from './glossary.ts';
import { Guide } from './Guide.tsx';
import { Overview } from './Overview.tsx';
import { Members } from './Members.tsx';
import { Nodes } from './Nodes.tsx';
import { Projects } from './Projects.tsx';
import { Resources } from './Resources.tsx';
import { ProjectView } from './ProjectView.tsx';
import { Settings } from './Settings.tsx';
import { ApiTokens } from './ApiTokens.tsx';

/** The icon repeats the name and the color groups: daily use, infrastructure, access and settings. */
const LOOK: Record<Section, { icon: IconName; hue: string }> = {
  home: { icon: 'home', hue: 'accent' }, projects: { icon: 'projects', hue: 'accent' },
  nodes: { icon: 'nodes', hue: 'ok' }, resources: { icon: 'resources', hue: 'ok' }, domains: { icon: 'domains', hue: 'ok' }, environments: { icon: 'environments', hue: 'ok' },
  members: { icon: 'members', hue: 'info' }, audit: { icon: 'audit', hue: 'info' }, tokens: { icon: 'tokens', hue: 'info' },
  settings: { icon: 'settings', hue: 'warn' }, guide: { icon: 'guide', hue: 'warn' },
};

export function Home({ me, onSignOut }: { me: Member; onSignOut: () => void }) {
  const manager = me.role === 'admin' || me.role === 'super_admin';
  const [section, setSection] = useState<Section>('home');
  const [projectId, setProjectId] = useState<string>();
  const [appId, setAppId] = useState<string>();
  const [environment, setEnvironment] = useState<string>();
  const open = (project?: string, app?: string) => {
    setProjectId(project);
    setAppId(app);
  };
  const item = (id: Section) => ({ label: t(PLACES[id].name), hint: t(PLACES[id].term), ...LOOK[id], current: section === id, onSelect: () => { setSection(id); open(); } });
  const admin: Section[] = ['nodes', 'resources', 'domains', 'environments', 'members', 'audit', 'tokens', 'settings'];
  const pages = { nodes: <Nodes me={me} />, resources: <Resources me={me} />, domains: <Domains />, environments: <Environments />, members: <Members me={me} />, audit: <Audit />, tokens: <ApiTokens />, settings: <Settings me={me} /> };

  const page = () => {
    if (section === 'guide') return <Guide />;
    if (section === 'home' && !appId) return (
      <Overview canEdit={manager} environment={environment} onEnvironment={setEnvironment}
        onOpen={(project, app) => { setSection('projects'); open(project, app); }} />
    );
    if (section !== 'projects' && section !== 'home' && manager) return pages[section];
    if (appId) return <AppView key={appId} id={appId} me={me} onBack={(project) => open(project)} />;
    if (projectId) return <ProjectView key={projectId} id={projectId} canEdit={manager} onBack={() => open()} onOpen={(app) => open(projectId, app)} />;
    return <Projects canEdit={manager} onOpen={(id) => open(id)} />;
  };

  return (
    <Shell
      brand="Dársena"
      account={<AccountMenu name={me.name ?? me.login} avatarUrl={me.avatarUrl}
        onSignOut={() => void api('POST', '/auth/logout').finally(onSignOut)} />}
      nav={(['home', 'projects', ...(manager ? admin : []), 'guide'] as Section[]).map(item)}
    >
      {page()}
    </Shell>
  );
}
