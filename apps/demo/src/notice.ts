import { onLanguageChange, t } from '@deploy/ui';

/** Fixed, dismissible notice: nobody should believe anything is deployed or saved here. */
export function notice(text: () => string) {
  const box = document.createElement('p');
  box.className = 'demo-notice';
  box.setAttribute('role', 'note');
  const message = document.createElement('span');
  const home = Object.assign(document.createElement('a'), { href: '../' });
  const close = Object.assign(document.createElement('button'), { type: 'button', textContent: '×' });
  close.addEventListener('click', () => box.remove());
  const write = () => {
    message.textContent = text();
    home.textContent = t('About Dársena');
    close.setAttribute('aria-label', t('Close notice'));
  };
  write();
  onLanguageChange(write);
  box.append(message, home, close);
  document.body.append(box);
}
