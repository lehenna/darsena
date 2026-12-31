#!/bin/sh
# Prueba install.sh con Docker y Swarm de verdad. Cambia la máquina: solo en CI.
set -eu
[ "${CI:-}" = true ] || { echo 'Solo para CI: cambia el Docker de esta máquina.' >&2; exit 1; }
cd "$(dirname "$0")/.."
# Una dirección del rango de Tailscale sin Tailscale.
export DARSENA_IP=100.100.100.1
ip addr add $DARSENA_IP/32 dev lo 2>/dev/null || sudo ip addr add $DARSENA_IP/32 dev lo

install() { printf '%s\n' "$@" | sh install.sh; }
panel() { curl -fsS -m 5 "http://$DARSENA_IP:38472$1"; }

echo '::group::Solo el panel'
install s '' '' 2 s
panel /api/v1/setup/status
panel / | grep -q '<div'
echo '::endgroup::'

echo '::group::Actualizar y pasar a Traefik'
install 1
install 2 '' '' 1 ci@example.com s
panel /api/v1/setup/status
docker service ls --format '{{.Name}}' | grep -x darsena_traefik
echo '::endgroup::'

echo '::group::Desinstalar y volver a instalar con los mismos datos'
install 3 s
sleep 10
install 1
panel /api/v1/setup/status
echo '::endgroup::'
echo 'Instalador correcto con Docker real.'
