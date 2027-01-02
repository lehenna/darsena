/*
 * The only boundary with the UI library. Changing libraries means rewriting this
 * file while keeping the props; the app does not change.
 */
import {
  Alert, AppShell, Button as SlButton, Card, Checkbox, Collapsible, ConfirmDialog as SlConfirm,
  Dialog as SlDialog, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRoot, DropdownMenuTrigger, Heading, Input, PasswordInput, Segmented, Select, Spinner, Stack as SlStack, SwitchGroup, Text, Textarea, ThemeToggle,
} from '@sillarui/react';
import { apply, currentTheme, enableFeedback, openDialog, playSound, read, update } from '@sillarui/core';
import { msg } from '@deploy/contracts';
import { Harbor, Icon, Logo, type IconName } from './icons.tsx';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { chooseLanguage, LANGUAGES, t, useLanguage } from './i18n.ts';
import { soundChange, type SoundChoice } from './sound.ts';

/** Dark unless the person chose light; the choice is kept in a cookie. */
export function initTheme() {
  const saved = read();
  apply({ ...saved, theme: saved.theme === 'light' ? 'light' : 'dark' });
}
/** Ripple and sounds on the whole page; on at medium volume until the person changes it. */
export const initFeedback = () => enableFeedback();

const SOUND_CHOICES = [
  { value: 'off', label: msg('Off') },
  { value: 'low', label: msg('Low') },
  { value: 'medium', label: msg('Medium') },
  { value: 'high', label: msg('High') },
] as const satisfies readonly { value: SoundChoice; label: string }[];

function savedSound(): SoundChoice {
  const { sound, volume } = read();
  return sound === 'off' ? 'off' : volume;
}

function SoundSwitch() {
  const [current, setCurrent] = useState(savedSound);
  const choose = (value: SoundChoice) => {
    update(soundChange(value, currentTheme()));
    setCurrent(value);
    // Lets the person hear what was just chosen.
    playSound('success');
  };
  return (
    <DropdownMenuRoot placement="bottom">
      <DropdownMenuTrigger target="ui-sound-menu" variant="ghost" aria-label={t('Sounds')}>
        <Icon name="sound" />
      </DropdownMenuTrigger>
      <DropdownMenuContent id="ui-sound-menu">
        {SOUND_CHOICES.map(({ value, label }) => (
          <DropdownMenuItem key={value} aria-current={value === current ? 'true' : undefined} onClick={() => choose(value)}>
            <span className="ui-choice">{t(label)}{value === current && <span aria-hidden="true">✓</span>}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenuRoot>
  );
}
const ThemeSwitch = () => <ThemeToggle label={t('Switch between dark and light theme')} />;
function LanguageSwitch() {
  const current = useLanguage();
  return (
    <DropdownMenuRoot placement="bottom">
      <DropdownMenuTrigger target="ui-language-menu" variant="ghost" aria-label={`${t('Language')}: ${current.toUpperCase()}`}>
        {current.toUpperCase()}
      </DropdownMenuTrigger>
      <DropdownMenuContent id="ui-language-menu">
        {LANGUAGES.map(({ code, name }) => (
          <DropdownMenuItem key={code} aria-current={code === current ? 'true' : undefined} onClick={() => chooseLanguage(code)}>
            <span className="ui-choice" lang={code}>{name}{code === current && <span aria-hidden="true">✓</span>}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenuRoot>
  );
}

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
interface Field { name: string; label: string; hint?: string; required?: boolean; defaultValue?: string }

export function Button(props: {
  children: ReactNode; intent?: 'primary' | 'quiet' | 'danger'; submit?: boolean;
  loading?: boolean; disabled?: boolean; href?: string; newTab?: boolean; onClick?: () => void;
}) {
  const variant = ({ primary: 'accent', danger: 'danger', quiet: 'outline' } as const)[props.intent ?? 'quiet'];
  return (
    <SlButton variant={variant} size="md" type={props.submit ? 'submit' : 'button'} busy={props.loading}
      disabled={props.disabled || props.loading} href={props.href} {...(props.newTab && { target: '_blank', rel: 'noreferrer' })} onClick={props.onClick}>
      {props.children}
    </SlButton>
  );
}

export const TextField = ({ defaultValue, ...p }: Field) => <Input {...p} defaultValue={defaultValue} autoComplete="off" />;
export const SecretField = (p: Field) => <PasswordInput {...p} autoComplete="off" />;
export const TextArea = (p: Field) => <Textarea {...p} rows={6} spellCheck={false} />;
export const FileField = (p: Field) => <Input {...p} type="file" />;

export const SelectField = (p: Field & { options: { value: string; label: string }[]; onChange?: (value: string) => void }) => (
  <Select key={p.defaultValue} name={p.name} label={p.label} hint={p.hint} options={p.options}
    onChange={(event: FormEvent) => p.onChange?.((event.target as HTMLSelectElement).value)}
    {...(p.defaultValue ? { value: p.defaultValue } : {})} />
);

export const CheckField = ({ name, label, defaultChecked }: { name: string; label: string; defaultChecked?: boolean }) => (
  <Checkbox name={name} label={label} defaultChecked={defaultChecked} />
);

/** One of a few options, all in view. */
export function SegmentedField<T extends string>({ name, label, options, value, onChange }: {
  name: string; label: string; options: { value: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <Segmented name={name} legend={label} options={options} value={value}
      onChange={(event: FormEvent) => onChange((event.target as HTMLInputElement).value as T)} />
  );
}

/** Things that can each be turned on; reports the one that changed. */
export function SwitchList({ label, items, onChange }: {
  label: string; items: { name: string; label: string; checked: boolean }[]; onChange: (name: string, checked: boolean) => void;
}) {
  return (
    <SwitchGroup legend={label} items={items}
      onChange={(event: FormEvent) => {
        const { name, checked } = event.target as HTMLInputElement;
        onChange(name, checked);
      }} />
  );
}

/** A form that hands over its fields as an object. */
export function Form({ onSubmit, children }: { onSubmit: (values: Record<string, string>, form: HTMLFormElement) => void; children: ReactNode }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>, event.currentTarget);
      }}
    >
      <Stack>{children}</Stack>
    </form>
  );
}

export const Stack = ({ children }: { children: ReactNode }) => <SlStack gap="md">{children}</SlStack>;
export const Row = ({ children }: { children: ReactNode }) => <div className="ui-row">{children}</div>;
/** The status goes in the panel header, away from the buttons. */
export const Panel = ({ title, status, children }: { title?: string; status?: ReactNode; children: ReactNode }) => (
  <Card>
    <Stack>
      {title && <div className="ui-panel-head"><Heading level={2}>{title}</Heading>{status}</div>}
      {children}
    </Stack>
  </Card>
);
export const Title = ({ children }: { children: ReactNode }) => <Heading level={1}>{children}</Heading>;
export const Muted = ({ children }: { children: ReactNode }) => <Text tone="muted"><span className="ui-wrap">{children}</span></Text>;
export const Notice = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => <Alert tone={tone}>{children}</Alert>;
const BADGE: Record<Tone, ChipTone> = { neutral: 'off', accent: 'busy', success: 'ok', warning: 'warn', danger: 'bad' };
export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => <Chip tone={BADGE[tone]}>{children}</Chip>;
export const Loading = () => <Spinner label={t('Loading')} />;
/** Progressive disclosure: advanced settings stay folded. */
export const More = ({ summary, children }: { summary: string; children: ReactNode }) => <Collapsible summary={summary}>{children}</Collapsible>;

export const Narrow = ({ children }: { children: ReactNode }) => (
  <main className="ui-narrow"><Stack><div className="ui-bar"><strong className="ui-brand"><Logo />Dársena</strong><div className="ui-actions"><LanguageSwitch /><SoundSwitch /><ThemeSwitch /></div></div>{children}<Harbor /></Stack></main>
);

export function Shell({ brand, account, nav, children }: {
  brand: string; account: ReactNode; nav: { label: string; hint?: string; icon: IconName; hue: string; current: boolean; onSelect: () => void }[]; children: ReactNode;
}) {
  // On narrow screens the menu is a drawer: it closes when an item is chosen.
  const select = (item: { onSelect: () => void }) => {
    document.querySelector<HTMLElement>('[popover]:popover-open')?.hidePopover();
    item.onSelect();
  };
  return (
    <AppShell
      slots={{
        header: <div className="ui-bar"><strong className="ui-brand"><Logo />{brand}</strong><div className="ui-actions"><LanguageSwitch /><SoundSwitch /><ThemeSwitch />{account}</div></div>,
        nav: (
          <Stack>
            {nav.map((item) => (
              <Button key={item.label} intent={item.current ? 'primary' : 'quiet'} onClick={() => select(item)}>
                <span className={`ui-nav-label ui-hue-${item.hue}`} {...(item.current && { 'aria-current': 'page' as const })}><Icon name={item.icon} /><span className="ui-nav-text">{item.label}{item.hint && <small>{item.hint}</small>}</span></span>
              </Button>
            ))}
          </Stack>
        ),
      }}
    >
      <div className="ui-page"><Stack>{children}</Stack></div>
    </AppShell>
  );
}

export function DataTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: { id: string; cells: ReactNode[] }[] }) {
  return (
    <div className="ui-table">
      <table aria-label={caption}>
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>{row.cells.map((cell, i) => <td key={columns[i]}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Shown while mounted; reports whether it was confirmed or cancelled. */
export function ConfirmDialog(props: { title: string; confirmLabel: string; children: ReactNode; onClose: (confirmed: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const dialog = host.current!.querySelector('dialog')!;
    const done = () => close.current(dialog.returnValue === 'confirm');
    dialog.addEventListener('close', done);
    if (!dialog.open) openDialog(dialog.id);
    return () => dialog.removeEventListener('close', done);
  }, []);
  return (
    <div ref={host}>
      <SlConfirm title={props.title} confirm={props.confirmLabel} cancel={t('Cancel')}>{props.children}</SlConfirm>
    </div>
  );
}

/** Window to create or edit. It is open while mounted. */
export function Modal({ title, description, children, onClose }: { title: string; description?: string; children: ReactNode; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const dialog = host.current!.querySelector('dialog')!;
    const done = () => close.current();
    dialog.addEventListener('close', done);
    if (!dialog.open) openDialog(dialog.id);
    return () => dialog.removeEventListener('close', done);
  }, []);
  return (
    <div ref={host}>
      <SlDialog title={title} description={description} closeLabel={t('Close')} size="lg"><Stack>{children}</Stack></SlDialog>
    </div>
  );
}

export function Tabs<T extends string>({ label, tabs, value, onChange }: {
  label: string; tabs: { value: T; label: string }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.value} type="button" role="tab" aria-selected={tab.value === value} onClick={() => onChange(tab.value)}>{tab.label}</button>
      ))}
    </div>
  );
}

/** Page title, with a way back and actions. */
export function PageHeader({ title, term, subtitle, back, actions }: {
  title: string; term?: string; subtitle?: string; back?: { label: string; onClick: () => void }; actions?: ReactNode;
}) {
  return (
    <header className="ui-header">
      {back && <button type="button" className="ui-back" onClick={back.onClick}><Icon name="back" size={16} />{back.label}</button>}
      <div className="ui-bar">
        <div>{term && <p className="ui-term">{term}</p>}<Heading level={1}>{title}</Heading>{subtitle && <Muted>{subtitle}</Muted>}</div>
        {actions && <div className="ui-actions">{actions}</div>}
      </div>
    </header>
  );
}

export const Cards = ({ children }: { children: ReactNode }) => <div className="ui-cards">{children}</div>;
export const CardButton = ({ title, detail, onClick }: { title: string; detail?: string; onClick: () => void }) => (
  <button type="button" className="ui-card" onClick={onClick}><strong>{title}</strong>{detail && <span>{detail}</span>}</button>
);
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="ui-empty"><Harbor /><strong>{title}</strong>{children}</div>
);
export const Log = ({ text }: { text: string }) => <pre className="ui-log" tabIndex={0}>{text || t('No output yet.')}</pre>;

/** Who is signed in, with their menu. Without an avatar it shows the initial. */
export function AccountMenu({ name, avatarUrl, onSignOut }: { name: string; avatarUrl?: string; onSignOut: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="ui-account">
      <DropdownMenuRoot placement="bottom">
        <DropdownMenuTrigger target="ui-account-menu" variant="ghost">
          {avatarUrl && !broken
            ? <img className="ui-avatar" src={avatarUrl} alt="" onError={() => setBroken(true)} />
            : <span className="ui-avatar" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>}
          <span className="ui-who"><strong>{name}</strong></span>
        </DropdownMenuTrigger>
        <DropdownMenuContent id="ui-account-menu">
          <DropdownMenuLabel>{name}</DropdownMenuLabel>
          <DropdownMenuItem tone="danger" onClick={onSignOut}>{t('Sign out')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuRoot>
    </div>
  );
}

export type ChipTone = 'ok' | 'warn' | 'bad' | 'busy' | 'off' | 'info';
/** Traffic light: the color always goes with a text, never alone. */
export const Chip = ({ tone, children }: { tone: ChipTone; children: ReactNode }) => (
  <span className={`ui-chip ui-chip-${tone}`}><i aria-hidden="true" />{children}</span>
);
export const Chips = ({ children }: { children: ReactNode }) => <span className="ui-chips">{children}</span>;

/** Map card: what it is, how it is doing and what it relates to. */
export const Tile = ({ title, kind, lines, chips, footer, onClick }: {
  title: string; kind: string; lines: string[]; chips: ReactNode; footer?: ReactNode; onClick: () => void;
}) => (
  <button type="button" className="ui-tile" onClick={onClick}>
    <span className="ui-tile-kind">{kind}</span>
    <strong>{title}</strong>
    {lines.map((line) => <span key={line} className="ui-tile-line">{line}</span>)}
    <span className="ui-chips">{chips}</span>
    {footer && <span className="ui-tile-foot">{footer}</span>}
  </button>
);
export const Tag = ({ children }: { children: ReactNode }) => <span className="ui-tag">{children}</span>;
export const Section = ({ title, note, actions, children }: { title: string; note?: string; actions?: ReactNode; children: ReactNode }) => (
  <section className="ui-section">
    <div className="ui-bar">
      <div><Heading level={2}>{title}</Heading>{note && <p className="ui-note">{note}</p>}</div>
      {actions && <div className="ui-actions">{actions}</div>}
    </div>
    {children}
  </section>
);

/** Folded help for newcomers, with links to the official documentation. */
export const Help = ({ title, children, links }: { title: string; children: ReactNode; links?: { label: string; href: string }[] }) => (
  <details className="ui-help">
    <summary>{title}</summary>
    <div>
      {children}
      {links && (
        <ul>{links.map((link) => <li key={link.href}><a href={link.href} target="_blank" rel="noreferrer">{link.label} ↗</a></li>)}</ul>
      )}
    </div>
  </details>
);

export interface LogLine { id: string; time: string; level: string; text: string }
/** Log colored by level. It follows the end until someone scrolls up; reaching the top asks for older lines. */
export function LogView({ lines, onOlder, loadingOlder }: { lines: LogLine[]; onOlder?: () => void; loadingOlder?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const before = useRef({ first: '', height: 0 });
  useLayoutEffect(() => {
    const b = box.current!;
    const first = lines[0]?.id ?? '';
    // When lines are added above, the person stays on the line they were reading.
    if (atEnd.current) b.scrollTop = b.scrollHeight;
    else if (first !== before.current.first) b.scrollTop += b.scrollHeight - before.current.height;
    before.current = { first, height: b.scrollHeight };
  }, [lines]);
  return (
    <div ref={box} className="ui-log ui-logview" tabIndex={0} role="log" aria-label={t('Log')}
      onScroll={() => {
        const b = box.current!;
        atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40;
        if (b.scrollTop < 40 && !loadingOlder) onOlder?.();
      }}>
      {onOlder && <button type="button" className="ui-toggle ui-older" disabled={loadingOlder} onClick={onOlder}>{loadingOlder ? t('Loading…') : t('Load older')}</button>}
      {lines.length === 0 ? <div>{t('Nothing to show.')}</div> : lines.map((line) => (
        <div key={line.id} className={`ui-line ui-line-${line.level}`}>
          <time>{line.time}</time><b>{line.level === 'other' ? '' : line.level}</b><span>{line.text}</span>
        </div>
      ))}
    </div>
  );
}
export const Toggle = ({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" className="ui-toggle" aria-pressed={pressed} onClick={onClick}>{children}</button>
);

export const SearchField = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <input className="ui-search" type="search" aria-label={label} placeholder={`${label}…`} value={value} onChange={(e) => onChange(e.target.value)} />
);

/** A list coming from the server: loading, empty or with content. If loading failed, the notice already says so. */
export function Listed<T>({ items, failed, empty, children }: { items: T[] | undefined; failed?: boolean; empty: ReactNode; children: (items: T[]) => ReactNode }) {
  if (!items) return failed ? null : <Loading />;
  if (items.length === 0) return empty;
  return children(items);
}
