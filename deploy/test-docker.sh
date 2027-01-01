#!/bin/sh
# Tests install.sh with real Docker and Swarm. It changes the machine: CI only.
set -eu
[ "${CI:-}" = true ] || { echo 'CI only: it changes the Docker of this machine.' >&2; exit 1; }
cd "$(dirname "$0")/.."
# An address in the Tailscale range, without Tailscale.
export DARSENA_IP=100.100.100.1
ip addr add $DARSENA_IP/32 dev lo 2>/dev/null || sudo ip addr add $DARSENA_IP/32 dev lo

install() { printf '%s\n' "$@" | sh install.sh; }
panel() { curl -fsS -m 5 "http://$DARSENA_IP:38472$1"; }

echo '::group::Panel only'
install y '' '' 2 y
panel /api/v1/setup/status
panel / | grep -q '<div'
echo '::endgroup::'

echo '::group::Update and switch to Traefik'
install 1
# Shows who holds 80 or 443 if the installer refuses Traefik.
sudo ss -ltnp || true
install 2 '' '' 1 ci@example.com y
panel /api/v1/setup/status
docker service ls --format '{{.Name}}' | grep -x darsena_traefik
# Every service must start: an image tag that does not exist leaves one at 0 replicas.
pending() { docker service ls --format '{{.Name}} {{.Replicas}}' | grep ' 0/'; }
for _ in $(seq 60); do pending >/dev/null || break; sleep 2; done
! pending
echo '::endgroup::'

echo '::group::Uninstall and install again with the same data'
install 3 y
sleep 10
install 1
panel /api/v1/setup/status
echo '::endgroup::'
echo 'Installer OK with real Docker.'
