# Installation

## Requirements

- Linux with Docker. The installer turns on Swarm if it is off.
- Tailscale on the server: the panel only listens on its address.
- Ports 80 and 443 free, only if Dársena is going to publish your apps with Traefik.

## The questions

| Question | Meaning |
| --- | --- |
| Port | Where the panel listens. `38472` by default. |
| Address you will type | Must match what you type in the browser; the GitHub callback comes from it. |
| Publish apps | *Traefik* serves your domains on 80/443. *Panel only* leaves those ports alone. |
| Email | For Let's Encrypt, with Traefik. |

It creates the `deploy_master_key` Swarm secret, which encrypts everything stored. **Save the key it shows**: without it a
panel backup cannot be restored.

Files are kept in `/opt/darsena` (or `~/darsena`; `DARSENA_DIR` changes it). `DARSENA_VERSION` installs a given version.

## First sign-in

1. Open the address the installer shows and paste the setup token.
2. Create a GitHub App as the wizard explains, with **Contents**, **Metadata**, **Checks** and **Actions** read-only and
   the callback URL the wizard shows. *Actions* tells CI apart from manually run workflows when an environment requires
   passing CI, and lets each app choose which workflows are its CI (*Configuration* tab): public repositories work
   without it; in private ones, every check counts until it is granted, and chosen workflows block the deploy.
3. Sign in with GitHub. The first person becomes the owner; everyone else must be added under *Members*.
4. To build or deploy private images, add a classic token with `write:packages` under *Settings*.

The owner can change the GitHub App later under *Settings*.

## Domains and certificates

Register each domain under *Domains* and choose its certificate:

- **Automatic:** Let's Encrypt over HTTP, for public sites.
- **Automatic over DNS:** for private domains, e.g. ones that point to a Tailscale address. Needs a Cloudflare API token
  with *Zone: Read* and *DNS: Edit* on that zone only, kept encrypted per domain. The certificate covers the domain and
  one level below it: register `quality.example.com` on its own to publish `api.quality.example.com`.
- **Own certificate:** certificate and key, such as a Cloudflare origin certificate (valid only behind its proxy).

## Uninstall

Run the installer again and choose *Uninstall*. It removes the panel; the apps it deployed keep running, and the data
volume and the master key are kept.

## Image registry tokens

Under *Settings*, add one or more GHCR tokens (classic PAT with `read:packages` and `write:packages`). GHCR checks each
one before it is saved, and it is never shown again. One is the default; a project or an app can choose another: the
project view and the app's *Deploy* tab have the selector. The app's choice wins over its project's.

Variables can be pasted as `KEY=value` lines (*Import .env*): each one is reviewed and marked as secret or not before
saving.
