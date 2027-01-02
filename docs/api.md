# API

Everything the panel does goes through `/api/v1`. Another application can use it with a token created under
**Passes** (API tokens) by an admin.

```sh
curl -H "Authorization: Bearer dsn_..." http://<panel-address>:38472/api/v1/apps
```

## Scopes

| Scope | Allows |
| --- | --- |
| `read` | Read projects, apps, state, logs and history. |
| `deploy` | The above, plus deploy, restart, roll back and run jobs. |
| `full` | What its owner can do, except what is listed below. Treat it as control of the server. |

A token never reaches more than the person who created it can. No token can manage members or tokens, sign in, read the
command to join a server, change the panel settings or a Blobgate access, or delete a volume.

The token is shown once. It can expire, can be revoked, and every change made with it is written to the audit log.

## Common requests

| Request | What it does |
| --- | --- |
| `GET /projects`, `GET /apps` | List them. |
| `GET /overview/{environment}` | Everything that runs in an environment and its state. |
| `GET /apps/{id}/{environment}/state` | State of one app. |
| `GET /apps/{id}/workflows` | Workflows of the app's repository. Needs the admin role. |
| `PUT /apps/{id}/ci` | Choose the CI: `workflows` is a list of `.github/workflows/*.yml` paths; empty is automatic. |
| `GET /deployments/{id}/log` | Steps of a deploy or build. |
| `POST /apps/{id}/{environment}/deployments` | Deploy a release. |
| `POST /apps/{id}/{environment}/restart` | Restart. |
| `POST /projects/{id}/compose-apps` | Create an app from a repository's compose file: `slug`, `repo`, `composeFile`. |
| `GET /apps/{id}/{environment}/requirements` | Databases the compose file needs. |
| `POST /apps/{id}/{environment}/requirements/{service}` | Connect one: `account` is `own` or `admin`. |
| `GET`, `PATCH /apps/{id}/{environment}/env` | Variables shared by every component. |
| `POST /apps/{id}/{environment}/import?confirm=project/app` | Load a dump into a database; the file is the body. |
| `POST /deployments/{id}/rollback` | Return to that deployment. |

Request bodies are described by the schemas in [`packages/contracts`](../packages/contracts/src/index.ts). Errors come as
`{ "error": { "code": "...", "message": "...", "detail": ... } }`. `message` is in English. `detail` is the same message as
an English template with its values apart (`{ "text": "{host} ...", "params": { "host": "..." } }`), or a plain string,
for interfaces that translate it.
