# Glossary

Dársena is Spanish for a harbor basin, and some sections of the panel are named after the harbor. The usual technical
term is always shown next to that name, so you can search for either one.

| In the panel | Also shown as | What it is |
| --- | --- | --- |
| Puerto | Inicio | Home: everything that is running, how it is and who uses what. |
| Muelles | Proyectos | Projects: each one groups the apps and databases that belong together. |
| Flota | Servidores | Servers, or Swarm nodes: the machines that run your apps. |
| Almacén | Recursos | Docker volumes, networks and images. |
| Faros | Dominios | Domains: the addresses people use to reach your apps. |
| Entornos | Entornos | Environments: separate copies of the same thing, such as testing and production. |
| Tripulación | Miembros | Members: who can sign in and what they can do. |
| Bitácora | Auditoría | Audit log: who did what, and when. |
| Salvoconductos | Tokens de API | API tokens for other applications. See [the API](api.md). |
| Timón | Ajustes | Settings of the panel itself. |
| Carta náutica | Guía | The built-in guide. |

## Words that stay as they are

These mean the same as in [Docker](https://docs.docker.com/get-started/docker-overview/) and most deployment tools, so
they are not renamed.

| In the panel | What it is |
| --- | --- |
| App | A repository of yours, running as one or more services. |
| Base de datos, servicio | Something ready to use that apps connect to, such as PostgreSQL or Blobgate. |
| Imagen | Your app packaged to run. |
| Réplica | An identical running copy, to handle more load or update without cuts. |
| Volumen | The folder where data survives restarts and deploys. |
| Red | Who can talk to whom. |
| Despliegue, rollback | Putting a version to run, and going back to an earlier one. |
| Variables, logs, backups | Configuration values, what the app writes, and safety copies. |
