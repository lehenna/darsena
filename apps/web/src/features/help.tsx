import { Help, msg, t } from '@deploy/ui';

const link = (label: string, href: string) => ({ label, href });
export const LINKS = {
  docker: link(msg('What is Docker'), 'https://docs.docker.com/get-started/docker-overview/'),
  swarm: link(msg('Docker Swarm concepts'), 'https://docs.docker.com/engine/swarm/key-concepts/'),
  releases: link(msg('Creating releases on GitHub'), 'https://docs.github.com/en/repositories/releasing-projects-on-github'),
  env: link(msg('Configuration in environment variables'), msg('https://12factor.net/config')),
  tailscale: link(msg('Install Tailscale'), 'https://tailscale.com/kb/1017/install'),
  origin: link(msg('Cloudflare origin certificates'), 'https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/'),
  postgres: link(msg('PostgreSQL tutorial'), 'https://www.postgresql.org/docs/current/tutorial.html'),
  mysql: link(msg('MySQL tutorial'), 'https://dev.mysql.com/doc/refman/8.4/en/tutorial.html'),
  mariadb: link(msg('MariaDB documentation'), 'https://mariadb.com/kb/en/documentation/'),
  mongodb: link(msg('MongoDB manual'), 'https://www.mongodb.com/docs/manual/'),
  redis: link(msg('Redis documentation'), 'https://redis.io/docs/latest/'),
  workflows: link(msg('About GitHub Actions workflows'), 'https://docs.github.com/en/actions/concepts/workflows-and-actions/workflows'),
};

const TOPICS = {
  map: {
    title: msg('How do I read this map?'),
    body: [msg('Each card is something running on your servers. Databases and services go on top; below, the apps of each project.'),
      msg('Green: it works. Amber: check it (replicas are missing, there are unapplied changes or it has no backup). Red: it does not work or failed. Purple: it is working on something.'),
      msg('The tags on a card say what it uses or who uses it.')],
    links: [LINKS.docker],
  },
  deploy: {
    title: msg('What happens on deploy?'),
    body: [msg('The image is pulled, the new replicas start and only then the old ones are removed. If they do not start, it rolls back.'),
      msg('Apps come from a GitHub release. Databases use a fixed version.')],
    links: [LINKS.releases, LINKS.swarm],
  },
  ci: {
    title: msg('Which workflows are the CI?'),
    body: [msg('Automatic: everything that a push or a pull request runs on the commit has to pass.'),
      msg('Chosen workflows: each one needs a passing run on the commit, and one that did not run blocks the deploy. Avoid workflows with path filters or only called by other workflows.'),
      msg('It only applies in environments that require passing CI. In private repositories the App needs the Actions: read permission.')],
    links: [LINKS.workflows],
  },
  connections: {
    title: msg('What is a connection?'),
    body: [msg('It says that an app uses a database or service. Dársena creates the user, sets up the network and hands over the address in a variable such as DATABASE_URL: your code only has to read it.'),
      msg('After connecting or disconnecting, the app has to be deployed again. Disconnecting does not delete data.')],
    links: [LINKS.env],
  },
  vars: {
    title: msg('Secret or shared?'),
    body: [msg('A secret one is stored encrypted and never shown again: use it for passwords and tokens. A shared one can be seen and edited.'),
      msg('Build variables are used when building the image. A shared one stays written in it; a secret one is only mounted while building.')],
    links: [LINKS.env],
  },
  jobs: {
    title: msg('What is a backup here?'),
    body: [msg('A copy of the database uploaded to your storage through Blobgate, as often and for as long as you choose. It is a full copy, not incremental.'),
      msg('A copy you have never restored is not proven: try restoring in Quality.')],
    links: [],
  },
  logs: {
    title: msg('How do I read the logs?'),
    body: [msg('It is what the service writes as it goes. Start with the red lines (errors) and look at what happened just before.'),
      msg('The level buttons filter and the search looks at the text already loaded. It refreshes every 2 seconds; scrolling up loads earlier lines.')],
    links: [],
  },
  domains: {
    title: msg('Which certificate do I choose?'),
    body: [msg("Automatic: for domains pointing to the server's public IP. Automatic over DNS: for private ones, with a Cloudflare token for the zone. Own: you paste certificate and key, for example a Cloudflare origin certificate (only valid with their proxy turned on).")],
    links: [LINKS.origin],
  },
  resources: {
    title: msg('What are they and when should I delete them?'),
    body: [msg('Volume: where an app keeps data that survives restarts. Network: how containers talk to each other. Image: the packaged program that runs.'),
      msg('Only what nobody uses or has reserved can be deleted. Unused images of your apps are cleaned up on their own. A volume created here can be used from the Configuration tab of an app.')],
    links: [LINKS.swarm],
  },
  nodes: {
    title: msg('Why add servers?'),
    body: [msg('To spread the load and keep apps without data running if one goes down. Databases stay on their server.'),
      msg('"Drain" is for maintenance without cutting what can move.')],
    links: [LINKS.swarm, LINKS.tailscale],
  },
};

export const Topic = ({ id }: { id: keyof typeof TOPICS }) => {
  const { title, body, links } = TOPICS[id];
  return (
    <Help title={t(title)} links={links.length ? links.map(translated) : undefined}>
      {body.map((text) => <p key={text}>{t(text)}</p>)}
    </Help>
  );
};

export const translated = ({ label, href }: { label: string; href: string }) => ({ label: t(label), href: t(href) });
