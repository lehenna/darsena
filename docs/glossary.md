# Glossary

A *dársena* is a harbor basin in Spanish, and some sections of the panel are named after the harbor. The usual technical
term is always shown next to that name, so you can search for either one.

| In the panel | Also shown as | What it is |
| --- | --- | --- |
| Port | Home | Everything that is running, how it is and who uses what. |
| Docks | Projects | Each one groups the apps and databases that belong together. |
| Fleet | Servers | Servers, or Swarm nodes: the machines that run your apps. |
| Warehouse | Resources | Docker volumes, networks and images. |
| Lighthouses | Domains | The addresses people use to reach your apps. |
| Environments | Environments | Separate copies of the same thing, such as testing and production. |
| Crew | Members | Who can sign in and what they can do. |
| Logbook | Audit log | Who did what, and when. |
| Passes | API tokens | Tokens for other applications. See [the API](api.md). |
| Helm | Settings | Settings of the panel itself. |
| Nautical chart | Guide | The built-in guide. |

## Words that stay as they are

These mean the same as in [Docker](https://docs.docker.com/get-started/docker-overview/) and most deployment tools, so
they are not renamed.

| In the panel | What it is |
| --- | --- |
| App | A repository of yours, running as one or more services. |
| Database, service | Something ready to use that apps connect to, such as PostgreSQL or Blobgate. |
| Image | Your app packaged to run. |
| Replica | An identical running copy, to handle more load or update without cuts. |
| Volume | The folder where data survives restarts and deploys. |
| Network | Who can talk to whom. |
| Deployment, rollback | Putting a version to run, and going back to an earlier one. |
| Variables, logs, backups | Configuration values, what the app writes, and safety copies. |
