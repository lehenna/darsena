import { Button, Form, Modal, Notice, Row, TextField } from '@deploy/ui';

export interface PendingAction {
  title: string;
  label: string;
  description?: string;
  /** Si está, hay que escribir esta frase. */
  phrase?: string;
  run: (confirm?: string) => void;
}

export function ConfirmAction({ action, onClose }: { action: PendingAction; onClose: () => void }) {
  return (
    <Modal title={action.title} description={action.description} onClose={onClose}>
      {action.phrase && <Notice tone="warning">Escribe {action.phrase} para confirmar.</Notice>}
      <Form onSubmit={({ confirm }) => { onClose(); action.run(confirm); }}>
        {action.phrase && <TextField name="confirm" label="Confirmación" required />}
        <Row>
          <Button intent={action.phrase ? 'danger' : 'primary'} submit>{action.label}</Button>
          <Button onClick={onClose}>Cancelar</Button>
        </Row>
      </Form>
    </Modal>
  );
}
