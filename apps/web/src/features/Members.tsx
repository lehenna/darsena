import type { AppRef, Member, Role } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Form, Loading, Modal, More, msg, Muted, Notice, PageHeader, Row, SelectField, t, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { ROLE_LABELS as LABELS } from './roles.ts';
import { useLoad } from './useLoad.ts';

const isAdmin = (role: Role) => role === 'admin' || role === 'super_admin';

/** What the server allows each role to do. */
const PERMISSIONS: [string, Role[]][] = [
  [msg('See status and history of their apps'), ['viewer', 'deployer', 'admin', 'super_admin']],
  [msg('See shared variables, logs, jobs and build logs'), ['deployer', 'admin', 'super_admin']],
  [msg('Deploy, roll back, restart and run jobs (depending on the environment)'), ['deployer', 'admin', 'super_admin']],
  [msg('See all apps'), ['admin', 'super_admin']],
  [msg('Create projects, apps, environments, domains, variables and backups'), ['admin', 'super_admin']],
  [msg('Manage deployers and viewers'), ['admin', 'super_admin']],
  [msg('Manage administrators and the GHCR token'), ['super_admin']],
];

function Permissions() {
  const roles: Role[] = ['viewer', 'deployer', 'admin', 'super_admin'];
  return (
    <More summary={t('What each role can do')}>
      <DataTable caption={t('Permissions by role')} columns={[t('Permission'), ...roles.map((r) => t(LABELS[r]))]}
        rows={PERMISSIONS.map(([what, who]) => ({ id: what, cells: [t(what), ...roles.map((r) => (who.includes(r) ? '✓' : '—'))] }))} />
    </More>
  );
}

export function Members({ me }: { me: Member }) {
  const { data, error, act } = useLoad<Member[]>('/members');
  const apps = useLoad<AppRef[]>('/apps');
  const [editing, setEditing] = useState<Member | 'new'>();
  const [removing, setRemoving] = useState<Member>();
  const [role, setRole] = useState<Role>('deployer');
  // Only super_admin can grant or remove administrator roles.
  const assignable: Role[] = me.role === 'super_admin' ? ['viewer', 'deployer', 'admin', 'super_admin'] : ['viewer', 'deployer'];
  const current = typeof editing === 'object' ? editing : undefined;
  const open = (member: Member | 'new') => {
    setRole(member === 'new' ? 'deployer' : member.role);
    setEditing(member);
  };

  async function save(values: Record<string, string>) {
    const chosen = apps.data!.filter((a) => values[`app:${a.id}`] === 'on').map((a) => a.id);
    const body = { role, apps: isAdmin(role) ? undefined : chosen };
    if (await act(() => (current ? api('PATCH', `/members/${current.id}`, body) : api('POST', '/members', { login: values.login, ...body })))) setEditing(undefined);
  }
  const access = (member: Member) => {
    if (isAdmin(member.role)) return t('All apps');
    const names = apps.data?.filter((a) => member.apps?.includes(a.id)).map((a) => a.name) ?? [];
    return names.length ? names.join(', ') : <Badge tone="warning">{t('No access')}</Badge>;
  };

  const appAccess = (list: { id: string; name: string }[]) => {
    if (isAdmin(role)) return (
      <Muted>{t('Administrators see all apps.')}</Muted>
    );
    if (list.length === 0) return (
      <Muted>{t('There are no apps to assign yet.')}</Muted>
    );
    return (
      <>
        <strong>{t('Apps they can access')}</strong>
        {list.map((a) => <CheckField key={a.id} name={`app:${a.id}`} label={a.name} defaultChecked={current?.apps?.includes(a.id)} />)}
      </>
    );
  };

  return (
    <>
      <PageHeader title={t(PLACES.members.name)} term={t(PLACES.members.term)} subtitle={t('Only the GitHub accounts on this list get in.')}
        actions={<Button intent="primary" onClick={() => open('new')}>{t('Add member')}</Button>} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption={t('Members')} columns={[t('Account'), t('Role'), t('Can see'), t('Status'), '']}
          rows={data.map((member) => ({
            id: member.id,
            cells: [
              member.login, t(LABELS[member.role]), access(member),
              <Badge tone={member.active ? 'success' : 'neutral'}>{member.active ? t('Active') : t('Disabled')}</Badge>,
              assignable.includes(member.role) ? <Button onClick={() => open(member)}>{t('Manage')}</Button> : null,
            ],
          }))} />
      )}
      <Permissions />
      {editing && apps.data && (
        <Modal title={current ? current.login : t('Add member')} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            {!current && <TextField name="login" label={t('GitHub user')} required />}
            <SelectField name="role" label={t('Role')} defaultValue={current?.role ?? 'deployer'} onChange={(value) => setRole(value as Role)}
              options={assignable.map((value) => ({ value, label: t(LABELS[value]) }))} />
            {appAccess(apps.data)}
            <div><Button intent="primary" submit>{t('Save')}</Button></div>
          </Form>
          {current && current.id !== me.id && (
            <Row>
              <Button onClick={async () => { if (await act(() => api('PATCH', `/members/${current.id}`, { active: !current.active }))) setEditing(undefined); }}>
                {current.active ? t('Deactivate') : t('Activate')}
              </Button>
              <Button intent="danger" onClick={() => { setEditing(undefined); setRemoving(current); }}>{t('Remove')}</Button>
            </Row>
          )}
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: t('Remove {name}?', { name: removing.login }), label: t('Remove'), description: t('They will lose access and their sessions will be closed.'),
          run: () => void act(() => api('DELETE', `/members/${removing.id}`)),
        }} />
      )}
    </>
  );
}
