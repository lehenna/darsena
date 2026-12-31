import type { AppCard, EnvironmentDef, ProjectCard } from '@deploy/contracts';
import { Button, Cards, Chip, Chips, Empty, Loading, Notice, PageHeader, Section, Tabs, Tag, Tile } from '@deploy/ui';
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
    ? card.usedBy.length > 0 && <>La usan {card.usedBy.map((name) => <Tag key={name}>{name}</Tag>)}</>
    : card.uses.length > 0 && <>Usa {card.uses.map((u) => <Tag key={u.appId + u.name}>{u.name}</Tag>)}</>;
  return (
    <Tile title={card.slug} kind={card.kind ? `${KIND_LABEL[card.kind]} · ${project}` : card.repo}
      lines={[where || (card.kind ? 'Solo accesible para sus apps' : 'Sin dirección pública'), ...(card.release && !card.kind ? [`Versión ${card.release}`] : [])]}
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
      <PageHeader title={PLACES.home.name} term={PLACES.home.term} subtitle="Qué hay, cómo está y quién usa qué." />
      <Tabs label="Entorno" value={current.slug} onChange={onEnvironment} tabs={environments.data!.map((e) => ({ value: e.slug, label: e.name }))} />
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
  const add = canEdit && <Button intent="primary" onClick={() => setAdding(true)}>Añadir</Button>;

  async function deployAll(projectId: string) {
    await act(async () => {
      const { deployed, skipped } = await api<{ deployed: string[]; skipped: { app: string; reason: string }[] }>('POST', `/projects/${projectId}/${environment.slug}/deploy-pending`);
      setReport([deployed.length ? `Desplegando: ${deployed.join(', ')}.` : '', ...skipped.map((s) => `${s.app}: ${s.reason}`)].filter(Boolean).join(' ') || 'No había nada pendiente.');
    });
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {report && <Notice tone="accent">{report}</Notice>}
      <div className="ui-bar">
        <Chips>
          <Chip tone="ok">{count((c) => c.status === 'ok')} en marcha</Chip>
          <Chip tone={problems ? 'bad' : 'off'}>{problems} con problemas</Chip>
          <Chip tone={pending ? 'warn' : 'off'}>{pending} con cambios sin aplicar</Chip>
          <Chip tone={unsafe ? 'warn' : 'off'}>{unsafe} sin copia segura</Chip>
        </Chips>
        {add}
      </div>
      <Topic id="map" />
      {all.length === 0 && <Empty title="Todavía no hay nada aquí">{add || <span>Pide a un administrador acceso a una app.</span>}</Empty>}
      {services.length > 0 && (
        <Section title="Bases de datos y servicios" note="Se pueden compartir entre apps y proyectos.">
          <Cards>{services.map(({ card, project }) => <AppTile key={card.id} card={card} project={project.name} onOpen={() => onOpen(project.id, card.id)} />)}</Cards>
        </Section>
      )}
      {data.map((project) => {
        const apps = project.apps.filter((a) => !a.kind);
        const changes = project.apps.filter((a) => a.created && (a.pending || (a.status === 'none' && a.kind))).length;
        return (
          <Section key={project.id} title={project.name} actions={canEdit && changes > 0 && !environment.requiresConfirm && (
            <Button onClick={() => void deployAll(project.id)}>Desplegar {changes} pendiente{changes > 1 ? 's' : ''}</Button>
          )}>
            {apps.length === 0 ? <p className="ui-note">Sin apps propias todavía.</p>
              : <Cards>{apps.map((card) => <AppTile key={card.id} card={card} project={project.name} onOpen={() => onOpen(project.id, card.id)} />)}</Cards>}
          </Section>
        );
      })}
      {adding && <Add onClose={() => setAdding(false)} onCreated={(project, app) => onOpen(project, app)} />}
    </>
  );
}
