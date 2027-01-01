import { DataTable, Help, Muted, PageHeader, Panel, t } from '@deploy/ui';
import { PLACES } from './glossary.ts';
import { LINKS, Topic, translated } from './help.tsx';

export function Guide() {
  return (
    <>
      <PageHeader title={t(PLACES.guide.name)} term={t(PLACES.guide.term)} subtitle={t('The basics first; the rest, folded.')} />
      <Panel title={t('The harbor names')}>
        <Muted>{t('Dársena uses harbor words in some sections. The everyday name always sits next to them.')}</Muted>
        <DataTable caption={t('Glossary')} columns={[t('In Dársena'), t('It is'), t('What it is for')]}
          rows={Object.entries(PLACES).map(([id, place]) => ({ id, cells: [<strong>{t(place.name)}</strong>, t(place.term ?? place.name), t(place.about)] }))} />
      </Panel>
      <Panel title={t('Publish an app in 4 steps')}>
        <Muted>{t('1. In Port press Add and choose your repository.')}</Muted>
        <Muted>{t('2. If it needs a database, add it and connect it in the Connections tab.')}</Muted>
        <Muted>{t('3. Set its variables and, if it must be visible on the internet, a domain in Configuration.')}</Muted>
        <Muted>{t('4. Deploy by choosing a release. The map tells you whether it came up green.')}</Muted>
      </Panel>
      <Panel title={t('Words you will see')}>
        <Help title={t('Image, service and replica')} links={[LINKS.docker, LINKS.swarm].map(translated)}>
          <p>{t('The image is your app packaged. A service is that image running. Replicas are identical copies to take more load or avoid downtime when updating.')}</p>
        </Help>
        <Help title={t('Volume')}>
          <p>{t('The folder where a database keeps its data. It survives deployments. Dársena never deletes it on its own.')}</p>
        </Help>
        <Help title={t('Environment')}>
          <p>{t('A separate installation of the same thing, with its own variables and data: for example Quality to try things out and Production for people.')}</p>
        </Help>
        <Help title={t('Network')}>
          <p>{t('Who can talk to whom. Each service has its own and only connected apps get in.')}</p>
        </Help>
      </Panel>
      <Panel title={t('Databases')}>
        <Help title={t('Learn each one')} links={[LINKS.postgres, LINKS.mysql, LINKS.mariadb, LINKS.mongodb, LINKS.redis].map(translated)}>
          <p>{t('PostgreSQL is the usual choice if you do not know which. Redis is for cache and queues, not as the only home of important data.')}</p>
        </Help>
        <Help title={t('Advanced: sharing a database')}>
          <p>{t('Each app gets its own user and database. "Main account" gives full access and only makes sense for data that already existed.')}</p>
          <p>{t('In Redis each app has its own user and password, but keys are shared: use a prefix per app.')}</p>
        </Help>
      </Panel>
      <Panel title={t('When something goes wrong')}>
        <Topic id="logs" />
        <Help title={t('The deployment failed')}>
          <p>{t('Look at the message in Deployment and then at the logs. The usual causes: a missing variable, the wrong internal port or a database that is not connected.')}</p>
        </Help>
        <Help title={t('Advanced: rolling back')}>
          <p>{t('In Deployment, open History and rollback. It brings back the image and variables of that time; it does not undo changes in the data.')}</p>
        </Help>
      </Panel>
    </>
  );
}
