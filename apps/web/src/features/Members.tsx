import type { AppRef, Member, Role } from '@deploy/contracts';
import { Badge, Button, CheckField, DataTable, Form, Loading, Modal, More, Muted, Notice, PageHeader, Row, SelectField, TextField } from '@deploy/ui';
import { useState } from 'react';
import { api } from '../api.ts';
import { ConfirmAction } from './ConfirmAction.tsx';
import { PLACES } from './glossary.ts';
import { ROLE_LABELS as LABELS } from './roles.ts';
import { useLoad } from './useLoad.ts';

const isAdmin = (role: Role) => role === 'admin' || role === 'super_admin';

/** Lo que el servidor permite a cada rol. */
const PERMISSIONS: [string, Role[]][] = [
  ['Ver estado e historial de sus apps', ['viewer', 'deployer', 'admin', 'super_admin']],
  ['Ver variables comunes, logs, tareas y registros de build', ['deployer', 'admin', 'super_admin']],
  ['Desplegar, rollback, reiniciar y ejecutar tareas (según el entorno)', ['deployer', 'admin', 'super_admin']],
  ['Ver todas las apps', ['admin', 'super_admin']],
  ['Crear proyectos, apps, entornos, dominios, variables y backups', ['admin', 'super_admin']],
  ['Gestionar deployers y lectores', ['admin', 'super_admin']],
  ['Gestionar administradores y el token de GHCR', ['super_admin']],
];

function Permissions() {
  const roles: Role[] = ['viewer', 'deployer', 'admin', 'super_admin'];
  return (
    <More summary="Qué puede hacer cada rol">
      <DataTable caption="Permisos por rol" columns={['Permiso', ...roles.map((r) => LABELS[r])]}
        rows={PERMISSIONS.map(([what, who]) => ({ id: what, cells: [what, ...roles.map((r) => (who.includes(r) ? '✓' : '—'))] }))} />
    </More>
  );
}

export function Members({ me }: { me: Member }) {
  const { data, error, act } = useLoad<Member[]>('/members');
  const apps = useLoad<AppRef[]>('/apps');
  const [editing, setEditing] = useState<Member | 'new'>();
  const [removing, setRemoving] = useState<Member>();
  const [role, setRole] = useState<Role>('deployer');
  // Solo super_admin puede dar o quitar roles de administrador.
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
    if (isAdmin(member.role)) return 'Todas las apps';
    const names = apps.data?.filter((a) => member.apps?.includes(a.id)).map((a) => a.name) ?? [];
    return names.length ? names.join(', ') : <Badge tone="warning">Sin acceso</Badge>;
  };

  const appAccess = (list: { id: string; name: string }[]) => {
    if (isAdmin(role)) return (
      <Muted>Los administradores ven todas las apps.</Muted>
    );
    if (list.length === 0) return (
      <Muted>Todavía no hay apps que asignar.</Muted>
    );
    return (
      <>
        <strong>Apps a las que tiene acceso</strong>
        {list.map((a) => <CheckField key={a.id} name={`app:${a.id}`} label={a.name} defaultChecked={current?.apps?.includes(a.id)} />)}
      </>
    );
  };

  return (
    <>
      <PageHeader title={PLACES.members.name} term={PLACES.members.term} subtitle="Solo entran las cuentas de GitHub de esta lista."
        actions={<Button intent="primary" onClick={() => open('new')}>Añadir miembro</Button>} />
      {error && !editing && <Notice tone="danger">{error}</Notice>}
      {!data ? <Loading /> : (
        <DataTable caption="Miembros" columns={['Cuenta', 'Rol', 'Puede ver', 'Estado', '']}
          rows={data.map((member) => ({
            id: member.id,
            cells: [
              member.login, LABELS[member.role], access(member),
              <Badge tone={member.active ? 'success' : 'neutral'}>{member.active ? 'Activo' : 'Desactivado'}</Badge>,
              assignable.includes(member.role) ? <Button onClick={() => open(member)}>Gestionar</Button> : null,
            ],
          }))} />
      )}
      <Permissions />
      {editing && apps.data && (
        <Modal title={current ? current.login : 'Añadir miembro'} onClose={() => setEditing(undefined)}>
          {error && <Notice tone="danger">{error}</Notice>}
          <Form onSubmit={save}>
            {!current && <TextField name="login" label="Usuario de GitHub" required />}
            <SelectField name="role" label="Rol" defaultValue={current?.role ?? 'deployer'} onChange={(value) => setRole(value as Role)}
              options={assignable.map((value) => ({ value, label: LABELS[value] }))} />
            {appAccess(apps.data)}
            <div><Button intent="primary" submit>Guardar</Button></div>
          </Form>
          {current && current.id !== me.id && (
            <Row>
              <Button onClick={async () => { if (await act(() => api('PATCH', `/members/${current.id}`, { active: !current.active }))) setEditing(undefined); }}>
                {current.active ? 'Desactivar' : 'Activar'}
              </Button>
              <Button intent="danger" onClick={() => { setEditing(undefined); setRemoving(current); }}>Quitar</Button>
            </Row>
          )}
        </Modal>
      )}
      {removing && (
        <ConfirmAction onClose={() => setRemoving(undefined)} action={{
          title: `¿Quitar a ${removing.login}?`, label: 'Quitar', description: 'Perderá el acceso y se cerrarán sus sesiones.',
          run: () => void act(() => api('DELETE', `/members/${removing.id}`)),
        }} />
      )}
    </>
  );
}
