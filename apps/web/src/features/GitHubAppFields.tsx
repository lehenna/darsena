import type { GitHubAppSettings } from '@deploy/contracts';
import { SecretField, t, TextArea, TextField } from '@deploy/ui';

/** What identifies a GitHub App, for the first setup and for changing it later. */
export function GitHubAppFields({ current }: { current?: GitHubAppSettings }) {
  return (
    <>
      <TextField name="org" label={t('Owner of the App')} hint={t('User or organization')} defaultValue={current?.org} required />
      <TextField name="appId" label="App ID" required />
      <TextField name="clientId" label="Client ID" required />
      <SecretField name="clientSecret" label="Client Secret" required />
      <TextArea name="privateKey" label="Private Key (PEM)" required />
    </>
  );
}
