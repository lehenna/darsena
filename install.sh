#!/bin/sh
# Instalador de Dársena. Necesita Docker y Tailscale:
#
#   sh -c "$(curl -fsSL https://raw.githubusercontent.com/lehenna/darsena/main/install.sh)"
#
# Se guarda en /opt/darsena (o ~/darsena sin root; DARSENA_DIR lo cambia). Vuelve a
# ejecutar su install.sh para actualizar, cambiar ajustes o desinstalar. Dentro de
# una copia del repositorio construye la imagen en vez de descargarla.
set -eu

REPO=lehenna/darsena
STACK=darsena
SERVICE=darsena_dashboard
SECRET=deploy_master_key
NETWORK=proxy_net

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
	B=$(printf '\033[1m') D=$(printf '\033[2m') G=$(printf '\033[32m')
	Y=$(printf '\033[33m') R=$(printf '\033[31m') N=$(printf '\033[0m')
else
	B='' D='' G='' Y='' R='' N=''
fi

say() { printf '%s\n' "$*"; }
step() { printf '\n%s%s%s\n' "$B" "$*" "$N"; }
ok() { printf '%s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
die() {
	printf '\n%s✗ %s%s\n' "$R" "$*" "$N" >&2
	exit 1
}

# Las respuestas quedan en REPLY.
input() { IFS= read -r REPLY || die 'Instalación cancelada.'; }
ask() { # pregunta, valor por defecto
	if [ -n "$2" ]; then printf '%s %s[%s]%s: ' "$1" "$D" "$2" "$N"; else printf '%s: ' "$1"; fi
	input
	[ -n "$REPLY" ] || REPLY=$2
}
confirm() { # pregunta, s|n por defecto
	while :; do
		if [ "$2" = s ]; then ask "$1 (S/n)" ''; else ask "$1 (s/N)" ''; fi
		case ${REPLY:-$2} in
		[sSyY]*) return 0 ;;
		[nN]*) return 1 ;;
		esac
	done
}
choose() { # pregunta, opción por defecto, opciones...
	step "$1"
	default=$2
	shift 2
	i=0
	for option; do
		i=$((i + 1))
		say "  $i) $option"
	done
	while :; do
		ask 'Elige' "$default"
		case $REPLY in
		'' | *[!0-9]* | ????*) ;;
		*) [ "$REPLY" -ge 1 ] && [ "$REPLY" -le $# ] && return 0 ;;
		esac
		warn "Escribe un número del 1 al $#."
	done
}

exists() { docker "$1" inspect "$2" >/dev/null 2>&1; }

# ---------------------------------------------------------------- Archivos

latest_release() {
	url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null) || return 0
	case ${url##*/} in v[0-9]*) printf %s "${url##*/}" ;; esac
}

# Deja en esta carpeta los archivos de la versión publicada y sigue con su instalador.
download() {
	command -v curl >/dev/null 2>&1 || die 'Hace falta curl para descargar Dársena.'
	release=${DARSENA_VERSION:-}
	if [ -n "$release" ]; then release=v${release#v}; else release=$(latest_release); fi
	if [ -z "$release" ]; then
		[ -f VERSION ] && [ -f deploy/stack.yml ] || die "No hay ninguna versión publicada en https://github.com/$REPO/releases. Revisa la conexión."
		warn 'No se pudo buscar una versión nueva: sigo con la que ya está descargada.'
		return 0
	fi
	say "Descargando Dársena ${release#v} en $PWD"
	files='install.sh VERSION deploy/stack.yml deploy/stack.panel.yml'
	mkdir -p deploy
	for file in $files; do
		curl -fsSL "https://raw.githubusercontent.com/$REPO/$release/$file" -o "$file.new" || die "No se pudo descargar $file de la versión $release."
	done
	for file in $files; do mv "$file.new" "$file"; done
	export DARSENA_RELEASE="$release"
	# Con "curl | sh" la entrada es el propio script: las respuestas vienen del terminal.
	if [ ! -t 0 ] && [ -z "${DARSENA_NO_TTY:-}" ] && (: </dev/tty) 2>/dev/null; then
		exec sh ./install.sh </dev/tty
	fi
	exec sh ./install.sh
}

locate() {
	FROM_SOURCE=no
	case $0 in *install.sh) here=$(cd "$(dirname "$0")" && pwd) ;; *) here='' ;; esac
	if [ -n "$here" ] && [ -f "$here/deploy/stack.yml" ]; then
		cd "$here"
		if [ -f Dockerfile ]; then FROM_SOURCE=yes; fi
	else
		if [ "$(id -u)" = 0 ]; then dir=/opt/darsena; else dir=$HOME/darsena; fi
		dir=${DARSENA_DIR:-$dir}
		mkdir -p "$dir" 2>/dev/null && cd "$dir" || die "No se pudo crear la carpeta $dir."
	fi
	[ $FROM_SOURCE = yes ] || [ -n "${DARSENA_RELEASE:-}" ] || download
	RELEASE=$(cat VERSION)
	AGAIN="sh $PWD/install.sh"
	[ -z "${SUDO_USER:-}" ] || AGAIN="sudo $AGAIN"
}

# ---------------------------------------------------------------- Detección

# La dirección de Tailscale es la única en la que escucha el panel.
tailscale_ip() {
	ip=${DARSENA_IP:-}
	[ -n "$ip" ] || ip=$(tailscale ip -4 2>/dev/null | head -n 1 || true)
	printf %s "$ip" | grep -Eq '^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}$' ||
		die 'No encuentro la IP de Tailscale. Instálalo y conéctalo (https://tailscale.com/kb/1017/install) y vuelve a ejecutar el instalador.'
	TAILSCALE_IP=$ip
	ok "Tailscale: $ip"
}

check_docker() {
	command -v docker >/dev/null 2>&1 || die 'No encuentro Docker. Instálalo desde https://docs.docker.com/engine/install/ y vuelve a ejecutar el instalador.'
	docker info >/dev/null 2>&1 || die 'Docker no responde. Comprueba que está en marcha y que tu usuario puede usarlo, o repite con sudo delante.'
}

check_swarm() {
	info=$(docker info --format '{{.Swarm.LocalNodeState}} {{.Swarm.ControlAvailable}} {{.Swarm.NodeID}}')
	# shellcheck disable=SC2086
	set -- $info
	case "${1:-} ${2:-}" in
	'active true') NODE_ID=$3 ;;
	active*) die 'Este servidor es un nodo de un Swarm, no su administrador. Ejecuta el instalador en el administrador.' ;;
	*)
		confirm 'Dársena necesita Docker Swarm y está apagado. ¿Activarlo ahora?' s || die 'Sin Swarm no se puede instalar.'
		docker swarm init --advertise-addr "$TAILSCALE_IP" >/dev/null || die 'No se pudo activar Swarm.'
		NODE_ID=$(docker info --format '{{.Swarm.NodeID}}')
		;;
	esac
	ok 'Docker Swarm listo.'
}

# ---------------------------------------------------------------- Preguntas

port_busy() {
	command -v ss >/dev/null 2>&1 && ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq ":$1\$"
}

ask_port() {
	while :; do
		ask 'Puerto del panel' "$DASHBOARD_PORT"
		case $REPLY in
		'' | *[!0-9]* | ??????* | 0*) warn 'Escribe un puerto entre 1024 y 65535.' ;;
		80 | 81 | 443 | 3000 | 8080 | 9443) warn 'Ese puerto está reservado: usa uno poco común.' ;;
		*)
			if [ "$REPLY" -lt 1024 ] || [ "$REPLY" -gt 65535 ]; then
				warn 'Escribe un puerto entre 1024 y 65535.'
			elif [ "$REPLY" != "$OLD_PORT" ] && port_busy "$REPLY"; then
				warn "El puerto $REPLY ya está en uso."
			else
				DASHBOARD_PORT=$REPLY
				return 0
			fi
			;;
		esac
	done
}

configure() {
	ask_port
	suggested=$PUBLIC_URL
	case $suggested in '' | http://100.*) suggested=http://$TAILSCALE_IP:$DASHBOARD_PORT ;; esac
	while :; do
		ask 'Dirección que escribirás en el navegador' "$suggested"
		case $REPLY in
		http://* | https://*) break ;;
		*) warn 'Empieza por http:// o https://' ;;
		esac
	done
	PUBLIC_URL=${REPLY%/}

	default=1
	[ "$WEB" != none ] || default=2
	choose '¿Cómo se publicarán tus apps?' $default \
		'Con Traefik, en los puertos 80 y 443 de este servidor' \
		'Solo el panel: no tocar los puertos 80 y 443 (puedes cambiarlo después)'
	if [ "$REPLY" = 2 ]; then
		WEB=none ACME_EMAIL=''
		return 0
	fi
	if [ "$WEB" != traefik ] && { port_busy 80 || port_busy 443; }; then
		die 'Los puertos 80 o 443 están ocupados. Libéralos o elige "Solo el panel".'
	fi
	WEB=traefik
	while :; do
		ask "Correo para Let's Encrypt" "$ACME_EMAIL"
		case $REPLY in
		*[!A-Za-z0-9._%+@-]* | '') warn 'Escribe un correo válido.' ;;
		?*@?*.?*) break ;;
		*) warn 'Escribe un correo válido.' ;;
		esac
	done
	ACME_EMAIL=$REPLY
}

save_config() {
	old_umask=$(umask)
	umask 077
	cat >.env <<END
# Creado por install.sh.
WEB='$WEB'
DASHBOARD_PORT='$DASHBOARD_PORT'
PUBLIC_URL='$PUBLIC_URL'
ACME_EMAIL='$ACME_EMAIL'
NODE_ID='$NODE_ID'
END
	umask "$old_umask"
}

# ---------------------------------------------------------------- Preparación

SHOW_KEY=''

prepare_secret() {
	if exists secret $SECRET; then
		ok 'Uso la clave maestra que ya guarda Swarm.'
		return 0
	fi
	if exists volume ${STACK}_data; then
		step 'Este servidor ya tiene datos de Dársena'
		say 'Para abrirlos hace falta la clave maestra con la que se crearon.'
		ask 'Clave maestra (32 caracteres)' ''
		key=$REPLY
		[ "${#key}" = 32 ] || die 'La clave tiene exactamente 32 caracteres.'
	else
		key=$(head -c 24 /dev/urandom | base64 | tr -d '\n' | tr '+/' '-_')
		SHOW_KEY=$key
	fi
	printf %s "$key" | docker secret create $SECRET - >/dev/null
}

prepare_cluster() {
	if ! exists network $NETWORK; then
		# MTU reducida: el tráfico entre servidores va por dentro de Tailscale.
		docker network create --driver overlay --attachable --opt com.docker.network.driver.mtu=1230 $NETWORK >/dev/null
		ok "Red $NETWORK creada."
	fi
	[ "$(docker network inspect --format '{{.Attachable}}' $NETWORK)" = true ] ||
		die "La red $NETWORK existe pero no es attachable. Recréala con: docker network create --driver overlay --attachable $NETWORK"
	docker node update --label-add darsena.panel=true "$NODE_ID" >/dev/null
}

get_image() {
	if [ $FROM_SOURCE = yes ]; then
		step 'Construyendo la imagen (la primera vez tarda unos minutos)'
		docker build -t $STACK:latest --build-arg "VERSION=$RELEASE" . || die 'No se pudo construir la imagen. No se ha cambiado el servicio.'
		# Una etiqueta por contenido: si no cambia, Swarm no actualiza el servicio.
		id=$(docker image inspect --format '{{.Id}}' $STACK:latest)
		id=${id#sha256:}
		DASHBOARD_IMAGE=$STACK:$(printf %.12s "$id")
		docker tag $STACK:latest "$DASHBOARD_IMAGE"
		return 0
	fi
	DASHBOARD_IMAGE=ghcr.io/$REPO:$RELEASE
	step 'Descargando la imagen'
	if docker pull "$DASHBOARD_IMAGE"; then return 0; fi
	warn 'No se pudo descargar. La construyo en este servidor; tarda unos minutos.'
	docker build -t "$DASHBOARD_IMAGE" --build-arg "VERSION=$RELEASE" "https://github.com/$REPO.git#v$RELEASE" ||
		die 'No se pudo construir la imagen. No se ha cambiado el servicio.'
}

# ---------------------------------------------------------------- Despliegue

start() {
	step 'Arrancando'
	export TAILSCALE_IP DASHBOARD_PORT PUBLIC_URL ACME_EMAIL DASHBOARD_IMAGE
	file=deploy/stack.yml
	[ "$WEB" = traefik ] || file=deploy/stack.panel.yml
	# --prune retira Traefik si se pasa a "solo el panel".
	docker stack deploy --prune --resolve-image never -c $file $STACK
}

wait_ready() {
	printf 'Esperando respuesta'
	tries=0
	while [ $tries -lt 60 ]; do
		sleep "${DARSENA_WAIT:-3}"
		tries=$((tries + 1))
		printf .
		state=$(docker service inspect --format '{{if .UpdateStatus}}{{.UpdateStatus.State}}{{end}}' $SERVICE 2>/dev/null || true)
		case $state in
		updating) continue ;;
		paused | rollback*) break ;;
		esac
		c=$(docker ps -q --filter "label=com.docker.swarm.service.name=$SERVICE" --filter "ancestor=$DASHBOARD_IMAGE" | head -n 1)
		if [ -n "$c" ] && [ "$(docker container inspect --format '{{.State.Health.Status}}' "$c" 2>/dev/null)" = healthy ]; then
			say
			ok 'Dársena está en marcha.'
			return 0
		fi
	done
	say
	warn 'No responde. Estos son sus últimos mensajes:'
	docker service ps --no-trunc --format '{{.CurrentState}} {{.Error}}' $SERVICE | head -n 3 || true
	docker service logs --raw --tail 20 $SERVICE 2>&1 || true
	die "La instalación no terminó bien. Corrige el problema y ejecuta otra vez: $AGAIN"
}

show_key() { # solo una vez
	[ -n "$SHOW_KEY" ] || return 0
	step 'Clave maestra: guárdala ahora en tu gestor de contraseñas'
	say "  $SHOW_KEY"
	say '  Sin ella no se puede recuperar una copia del panel.'
	SHOW_KEY=''
}

finish() {
	show_key
	step 'Listo'
	say "  Panel    $PUBLIC_URL"
	token=$(docker service logs --raw $SERVICE 2>&1 | sed -n 's/.*Token de arranque[^:]*(.*): //p' | tail -n 1)
	if [ -n "$token" ]; then
		say "  Token de arranque (pégalo al abrir el panel): $token"
	fi
	if [ "$WEB" = traefik ]; then
		say '  Si usas UFW, permite la web: sudo ufw allow 80/tcp && sudo ufw allow 443/tcp'
	fi
	say
	say "Para actualizar, cambiar algo o desinstalar: ${B}$AGAIN$N"
}

deploy() {
	get_image
	prepare_cluster
	prepare_secret
	# Pase lo que pase a partir de aquí, la clave generada se muestra.
	trap show_key EXIT
	trap 'exit 130' INT TERM
	save_config
	start
	wait_ready
	finish
}

main() {
	[ $# = 0 ] || {
		say 'Uso: sh install.sh'
		exit 0
	}
	check_docker
	locate
	printf '\n%sDársena%s · despliega tus apps en tu propio servidor\n\n' "$B" "$N"

	WEB='' DASHBOARD_PORT=38472 PUBLIC_URL='' ACME_EMAIL='' NODE_ID=''
	# shellcheck disable=SC1091
	if [ -f .env ]; then . ./.env; fi
	saved_node=$NODE_ID
	OLD_PORT=''
	[ -z "$WEB" ] || OLD_PORT=$DASHBOARD_PORT
	tailscale_ip
	check_swarm

	if [ -n "$WEB" ]; then
		[ "$saved_node" = "$NODE_ID" ] || die 'Dársena se instaló en otro nodo. Ejecuta el instalador allí: sus datos están en ese servidor.'
		title='Dársena ya está instalada' first="Actualizar a la versión $RELEASE"
		if ! exists service $SERVICE; then title='Dársena está desinstalada, pero conserva sus ajustes' first='Instalarla de nuevo'; fi
		choose "$title. ¿Qué quieres hacer?" 1 "$first" 'Cambiar los ajustes' 'Desinstalar' 'Salir'
		case $REPLY in
		1)
			deploy
			return
			;;
		3)
			confirm 'El panel se detendrá. Los datos, la clave y tus apps se quedan. ¿Seguir?' n || return 0
			docker stack rm $STACK
			ok 'Dársena desinstalada.'
			say "Para instalarla otra vez: $AGAIN"
			return
			;;
		4) return ;;
		esac
	elif exists service $SERVICE; then
		die "Ya hay un stack \"$STACK\" que no se instaló desde esta carpeta. Actualízalo como lo desplegaste o quítalo antes."
	fi

	configure
	step 'Resumen'
	say "  Panel    $PUBLIC_URL (escucha en $TAILSCALE_IP:$DASHBOARD_PORT)"
	if [ "$WEB" = traefik ]; then say '  Apps     Traefik en 80 y 443'; else say '  Apps     sin publicar: no se abre 80 ni 443'; fi
	say
	confirm '¿Instalar?' s || die 'Instalación cancelada. No se ha cambiado nada en Dársena.'
	deploy
}

main "$@"
