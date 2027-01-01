/* The texts of the page, apart from how they look. */
export const repo = 'https://github.com/lehenna/darsena';
export const install = 'sh -c "$(curl -fsSL https://raw.githubusercontent.com/lehenna/darsena/main/install.sh)"';

export const features = [
  { icon: 'folder', title: 'A map of what runs', text: 'Per environment: apps, databases and services, their state and who uses what.' },
  { icon: 'upload', title: 'Deploy from GitHub releases', text: 'Pick a release and deploy it. Images can be built on the server, and the previous version is one click away.' },
  { icon: 'copy', title: 'Databases ready to use', text: 'PostgreSQL, MySQL, MariaDB, MongoDB, Redis and Blobgate. Each app gets its own user, network and connection variable.' },
  { icon: 'lock', title: 'Private by default', text: 'The panel listens only on your Tailscale network. GitHub sign-in with an allowlist, roles and an audit log. Secrets are stored encrypted.' },
  { icon: 'check', title: 'Backups and jobs', text: 'Scheduled commands and database backups to S3, with live colored logs for every deploy.' },
  { icon: 'external', title: 'Volumes, networks and an API', text: 'See who uses each resource, and drive the panel from your own tools with scoped tokens.' },
];

export const steps = [
  { title: 'Install on your server', text: 'One command. The installer asks a few questions and can be run again to update.' },
  { title: 'Connect GitHub', text: 'The wizard creates your GitHub App. The first account to sign in owns the panel.' },
  { title: 'Add and deploy', text: 'Choose a repository or a database, connect them and deploy.' },
];

export const docs = [
  { label: 'Installation', href: `${repo}/blob/main/docs/installation.md` },
  { label: 'Operations', href: `${repo}/blob/main/docs/operations.md` },
  { label: 'API', href: `${repo}/blob/main/docs/api.md` },
  { label: 'License: MIT', href: `${repo}/blob/main/LICENSE` },
];
