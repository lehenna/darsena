import type { AppCard, EnvironmentDef, ProjectCard } from '@deploy/contracts';
import { Button, Cards, Chip, Chips, Empty, Loading, Notice, PageHeader, Section, t, Tabs, Tag, Tile, type Message } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { Add } from './Add.tsx';
import { PLACES } from './glossary.ts';
import { Topic } from './help.tsx';
import { KIND_LABEL, StatusChips } from './status.tsx';
import { useLoad } from './useLoad.ts';

function AppTile({ card, project, onOpen }: { card: AppCard; project: string; onOpen: () => void }) {
  const where = [card.domains.join(', '), card.node].filter(Boolean).join(' · ');
  const footer = card.kind
    ? card.usedBy.length > 0 && <>{t('Used by')} {card.usedBy.map((name) => <Tag key={name}>{name}</Tag>)}</>
    : card.uses.length > 0 && <>{t('Uses')} {card.uses.map((u) => <Tag key={u.appId + u.name}>{u.name}</Tag>)}</>;
  return (
    <Tile title={card.slug} kind={card.kind ? `${t(KIND_LABEL[card.kind]!)} · ${project}` : card.repo}
      lines={[where || (card.kind ? t('Reachable only by its apps') : t('No public address')), ...(card.release && !card.kind ? [t('Version {release}', { release: card.release })] : [])]}
      chips={<StatusChips card={card} />} footer={footer || undefined} onClick={onOpen} />
  );
}

export function Overview({ canEdit, onOpen, environment, onEnvironment }: {
  canEdit: boolean; onOpen: (projectId: string, appId?: string) => void; environment?: string; onEnvironment: (slug: string) => void;
}) {
  const environments = useLoad<EnvironmentDef[]>('/environments');
  const current = environments.data?.find((e) => e.slug === environment) ?? environments.data?.[0];
  if (!current) return <Loading />;
  return (
    <>
      <PageHeader title={t(PLACES.home.name)} term={t(PLACES.home.term)} subtitle={t('What there is, how it is doing and who uses what.')} />
      <Tabs label={t('Environment')} value={current.slug} onChange={onEnvironment} tabs={environments.data!.map((e) => ({ value: e.slug, label: e.name }))} />
      <Board key={current.slug} environment={current} canEdit={canEdit} onOpen={onOpen} />
    </>
  );
}

function Board({ environment, canEdit, onOpen }: { environment: EnvironmentDef; canEdit: boolean; onOpen: (projectId: string, appId?: string) => void }) {
  const { data, error, act } = useLoad<ProjectCard[]>(`/overview/${environment.slug}`, 5000);
  const [adding, setAdding] = useState(false);
  const [report, setReport] = useState<string>();
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <Loading />;

  const all = data.flatMap((p) => p.apps.map((card) => ({ card, project: p })));
  const services = all.filter((a) => a.card.kind && a.card.created);
  const count = (test: (card: AppCard) => boolean) => all.filter((a) => a.card.created && test(a.card)).length;
  const problems = count((c) => ['down', 'failed', 'degraded'].includes(c.status));
  const pending = count((c) => c.pending);
  const unsafe = count((c) => c.status !== 'none' && (c.backup === 'missing' || c.backup === 'failed'));
  const add = canEdit && <Button intent="primary" onClick={() => setAdding(true)}>{t('Add')}</Button>;

  async function deployAll(projectId: string) {
    await act(async () => {
      const { deployed, skipped } = await api<{ deployed: string[]; skipped: { app: string; reason: Message }[] }>('POST', `/projects/${projectId}/${environment.slug}/deploy-pending`);
      const parts = [deployed.length ? t('Deploying: {apps}.', { apps: deployed.join(', ') }) : '', ...skipped.map((s) => `${s.app}: ${t(s.reason)}`)];
      setReport(parts.filter(Boolean).join(' ') || t('There was nothing pending.'));
    });
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {report && <Notice tone="accent">{report}</Notice>}
      <div className="ui-bar">
        <Chips>
          <Chip tone="ok">{t('{count} running', { count: count((c) => c.status === 'ok') })}</Chip>
          <Chip tone={problems ? 'bad' : 'off'}>{t('{count} with problems', { count: problems })}</Chip>
          <Chip tone={pending ? 'warn' : 'off'}>{t('{count} with unapplied changes', { count: pending })}</Chip>
          <Chip tone={unsafe ? 'warn' : 'off'}>{t('{count} without a safe backup', { count: unsafe })}</Chip>
        </Chips>
        {add}
      </div>
      <Topic id="map" />
      {all.length === 0 && <Empty title={t('There is nothing here yet')}>{add || <span>{t('Ask an administrator for access to an app.')}</span>}</Empty>}
      {services.length > 0 && (
        <Section title={t('Databases and services')} note={t('They can be shared between apps and projects.')}>
          <Cards>{services.map(({ card, project }) => <AppTile key={card.id} card={card} project={project.name} onOpen={() => onOpen(project.id, card.id)} />)}</Cards>
        </Section>
      )}
      {data.map((project) => {
        const apps = project.apps.filter((a) => !a.kind);
        const changes = project.apps.filter((a) => a.created && (a.pending || (a.status === 'none' && a.kind))).length;
        return (
          <Section key={project.id} title={project.name} actions={canEdit && changes > 0 && !environment.requiresConfirm && (
            <Button onClick={() => void deployAll(project.id)}>{t('Deploy pending ({count})', { count: changes })}</Button>
          )}>
            {apps.length === 0 ? <p className="ui-note">{t('No apps of its own yet.')}</p>
              : <Cards>{apps.map((card) => <AppTile key={card.id} card={card} project={project.name} onOpen={() => onOpen(project.id, card.id)} />)}</Cards>}
          </Section>
        );
      })}
      {adding && <Add onClose={() => setAdding(false)} onCreated={(project, app) => onOpen(project, app)} />}
    </>
  );
}
