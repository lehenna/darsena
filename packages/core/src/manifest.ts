import { DomainError, type App, type Component } from './domain.ts';
import type { ComposeComponent, Deps } from './ports.ts';

const MAX_FILE = 32_768;

/** The components a compose file of the repository describes, with the files it mounts. */
export async function readCompose(deps: Deps, repo: string, path: string, ref?: string): Promise<ComposeComponent[]> {
  const { appId, privateKey } = deps.store.githubApp()!;
  const read = async (file: string) => {
    const text = await deps.github.file(appId, privateKey, repo, file, ref);
    if (text === undefined) throw new DomainError('invalid_config', '{path} is not in the repository.', { path: file });
    return text;
  };
  const found = deps.compose(await read(path), repo, path);
  for (const { component, files } of found) {
    component.files = await Promise.all(files.map(async (file) => {
      const content = await read(file.source);
      if (content.length > MAX_FILE) throw new DomainError('invalid_config', '{path} is too large to mount.', { path: file.source });
      return { path: file.path, content };
    }));
  }
  return found;
}

/**
 * Brings the app's components up to date with the compose file of that commit. Replicas are
 * only taken when a component is new: afterwards each environment decides them.
 */
export async function syncCompose(deps: Deps, app: App, ref: string) {
  const found = await readCompose(deps, app.repo, app.composeFile!, ref);
  const { store } = deps;
  const components = store.transaction(() => {
    const current = new Map(store.components(app.id).map((c) => [c.name, c]));
    return found.map((item) => {
      const existing = current.get(item.component.name);
      if (!existing) return addFromCompose(deps, app.id, item);
      const component: Component = { ...item.component, id: existing.id, appId: app.id };
      store.updateComponent(component);
      return component;
    });
  });
  const names = new Set(components.map((c) => c.name));
  const ignored = [...new Set(found.flatMap((item) => item.ignored))];
  return { components, missing: store.components(app.id).map((c) => c.name).filter((name) => !names.has(name)), ignored };
}

export function addFromCompose({ store, tokens }: Deps, appId: string, { component, replicas }: ComposeComponent): Component {
  const added: Component = { ...component, id: tokens.id(), appId };
  store.insertComponent(added);
  if (replicas === 1) return added;
  for (const { slug } of store.environments()) store.saveConfig(added.id, slug, { ...store.config(added.id, slug), replicas });
  return added;
}
