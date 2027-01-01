import { Button, Form, Modal, Notice, Row, t, TextField } from '@deploy/ui';

export interface PendingAction {
  title: string;
  label: string;
  description?: string;
  /** When set, this phrase has to be typed. */
  phrase?: string;
  run: (confirm?: string) => void;
}

export function ConfirmAction({ action, onClose }: { action: PendingAction; onClose: () => void }) {
  return (
    <Modal title={action.title} description={action.description} onClose={onClose}>
      {action.phrase && <Notice tone="warning">{t('Type {phrase} to confirm.', { phrase: action.phrase })}</Notice>}
      <Form onSubmit={({ confirm }) => { onClose(); action.run(confirm); }}>
        {action.phrase && <TextField name="confirm" label={t('Confirmation')} required />}
        <Row>
          <Button intent={action.phrase ? 'danger' : 'primary'} submit>{action.label}</Button>
          <Button onClick={onClose}>{t('Cancel')}</Button>
        </Row>
      </Form>
    </Modal>
  );
}
