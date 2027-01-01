import { Button, Muted, Notice, t } from '@deploy/ui';
import { useLoad } from './useLoad.ts';

/** Which repositories appear is decided on GitHub, where the App is installed per account. */
export function InstallRepos({ onRefresh }: { onRefresh: () => unknown }) {
  const { data, error } = useLoad<{ url: string }>('/github/install');
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <Muted>{t('To add repositories, install the App on your account or organization in GitHub, choose them there and then refresh this list.')}</Muted>
      <div className="ui-actions">
        {data && <Button href={data.url} newTab>{t('Add repositories on GitHub')}</Button>}
        <Button onClick={() => void onRefresh()}>{t('Refresh list')}</Button>
      </div>
    </>
  );
}
