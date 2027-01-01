#!/bin/sh
# Dársena installer. It needs Docker and Tailscale:
#
#   sh -c "$(curl -fsSL https://raw.githubusercontent.com/lehenna/darsena/main/install.sh)"
#
# It is kept in /opt/darsena (or ~/darsena if you are not root; DARSENA_DIR
# changes it). Run its install.sh again to update, change the settings or
# uninstall. Inside a copy of the repository, it builds the image from that copy
# instead of downloading it.
set -eu

REPO=lehenna/darsena
STACK=darsena
SERVICE=darsena_dashboard
SECRET=deploy_master_key
NETWORK=proxy_net

# ---------------------------------------------------------------- Output

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
	B=$(printf '\033[1m') D=$(printf '\033[2m') G=$(printf '\033[32m')
	Y=$(printf '\033[33m') R=$(printf '\033[31m') N=$(printf '\033[0m')
	V=$(printf '\033[35m') T=$(printf '\033[36m')
else
	B='' D='' G='' Y='' R='' N='' V='' T=''
fi

say() { printf '%s\n' "$*"; }
step() { printf '\n%s%s%s\n' "$B" "$*" "$N"; }
ok() { printf '%s✓%s %s\n' "$G" "$N" "$*"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$*"; }
die() {
	printf '\n%s✗ %s%s\n' "$R" "$*" "$N" >&2
	exit 1
}

banner() {
	printf '\n%s       ▲\n' "$V"
	printf '     ▄▄█▄▄      %sDársena%s\n' "$N$B" "$N"
	printf '%s   ▀███████▀%s    Your apps, docked on your own server.\n' "$V" "$N"
	printf '%s  ≈≈≈≈≈≈≈≈≈≈≈%s\n\n' "$T" "$N"
}

# ---------------------------------------------------------------- Questions

# Answers are left in REPLY.
input() { IFS= read -r REPLY || die 'Installation canceled.'; }

ask() { # question, default value
	if [ -n "$2" ]; then printf '%s %s[%s]%s: ' "$1" "$D" "$2" "$N"; else printf '%s: ' "$1"; fi
	input
	[ -n "$REPLY" ] || REPLY=$2
}

ask_secret() { # question
	printf '%s: ' "$1"
	if [ -t 0 ]; then
		trap 'stty echo; exit 130' INT TERM
		stty -echo
		input
		stty echo
		trap - INT TERM
		say
	else
		input
	fi
}

confirm() { # question, y|n by default
	while :; do
		if [ "$2" = y ]; then ask "$1 (Y/n)" ''; else ask "$1 (y/N)" ''; fi
		case ${REPLY:-$2} in
		[yY]*) return 0 ;;
		[nN]*) return 1 ;;
		esac
	done
}

choose() { # question, default option, options...
	step "$1"
	default=$2
	shift 2
	i=0
	for option; do
		i=$((i + 1))
		say "  $i) $option"
	done
	while :; do
		ask 'Choose' "$default"
		case $REPLY in
		'' | *[!0-9]* | ????*) ;;
		*) [ "$REPLY" -ge 1 ] && [ "$REPLY" -le $# ] && return 0 ;;
		esac
		warn "Enter a number from 1 to $#."
	done
}

exists() { docker "$1" inspect "$2" >/dev/null 2>&1; }

# ---------------------------------------------------------------- Download

latest_release() {
	url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null) || return 0
	case ${url##*/} in v[0-9]*) printf %s "${url##*/}" ;; esac
}

# Puts the files of the published version in this folder and continues with its
# installer. Returns without changes if offline and a version is already here.
download() {
	command -v curl >/dev/null 2>&1 || die 'curl is needed to download Dársena.'
	release=${DARSENA_VERSION:-}
	if [ -n "$release" ]; then release=v${release#v}; else release=$(latest_release); fi
	if [ -z "$release" ]; then
		[ -f VERSION ] && [ -f deploy/stack.yml ] || die "No published version found at https://github.com/$REPO/releases. Check the connection."
		warn 'Could not check for a new version: continuing with the one already downloaded.'
		return 0
	fi
	say "Downloading Dársena ${release#v} to $PWD"
	files='install.sh VERSION deploy/stack.yml deploy/stack.panel.yml'
	mkdir -p deploy
	for file in $files; do
		curl -fsSL "https://raw.githubusercontent.com/$REPO/$release/$file" -o "$file.new" || die "Could not download $file from version $release."
	done
	for file in $files; do mv "$file.new" "$file"; done
	export DARSENA_RELEASE="$release"
	# With "curl | sh" the input is the script itself: answers come from the terminal.
	if [ ! -t 0 ] && [ -z "${DARSENA_NO_TTY:-}" ] && (: </dev/tty) 2>/dev/null; then
		exec sh ./install.sh </dev/tty
	fi
	exec sh ./install.sh
}

# Decides where Dársena comes from and moves to its folder.
locate() {
	FROM_SOURCE=no
	case $0 in *install.sh) here=$(cd "$(dirname "$0")" && pwd) ;; *) here='' ;; esac
	if [ -n "$here" ] && [ -f "$here/deploy/stack.yml" ]; then
		cd "$here"
		if [ -f Dockerfile ]; then FROM_SOURCE=yes; fi
	else
		if [ "$(id -u)" = 0 ]; then dir=/opt/darsena; else dir=$HOME/darsena; fi
		dir=${DARSENA_DIR:-$dir}
		mkdir -p "$dir" 2>/dev/null && cd "$dir" || die "Could not create the folder $dir."
	fi
	[ $FROM_SOURCE = yes ] || [ -n "${DARSENA_RELEASE:-}" ] || download
	RELEASE=$(cat VERSION)
	AGAIN="sh $PWD/install.sh"
	[ -z "${SUDO_USER:-}" ] || AGAIN="sudo $AGAIN"
}

# ---------------------------------------------------------------- Detection

# The Tailscale address is the only one the panel listens on.
tailscale_ip() {
	ip=${DARSENA_IP:-}
	[ -n "$ip" ] || ip=$(tailscale ip -4 2>/dev/null | head -n 1 || true)
	printf %s "$ip" | grep -Eq '^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}$' ||
		die 'No Tailscale IP found. Install and connect it (https://tailscale.com/kb/1017/install) and run this installer again.'
	TAILSCALE_IP=$ip
	ok "Tailscale detected: $ip"
}

check_docker() {
	command -v docker >/dev/null 2>&1 || die 'Docker was not found. Install it from https://docs.docker.com/engine/install/ and run this installer again.'
	docker info >/dev/null 2>&1 || die 'Docker is not responding. Check that it is running and that your user can use it; otherwise, repeat the same command with sudo in front.'
}

check_swarm() {
	info=$(docker info --format '{{.Swarm.LocalNodeState}} {{.Swarm.ControlAvailable}} {{.Swarm.NodeID}}')
	# shellcheck disable=SC2086
	set -- $info
	case "${1:-} ${2:-}" in
	'active true') NODE_ID=$3 ;;
	active*) die 'This server is a Swarm worker, not a manager. Run the installer on the manager.' ;;
	*)
		confirm 'Dársena needs Docker Swarm and it is off. Turn it on now?' y || die 'It cannot be installed without Swarm.'
		docker swarm init --advertise-addr "$TAILSCALE_IP" >/dev/null || die 'Could not turn on Swarm.'
		NODE_ID=$(docker info --format '{{.Swarm.NodeID}}')
		;;
	esac
	ok 'Docker Swarm ready.'
}

# ---------------------------------------------------------------- Settings

port_busy() {
	command -v ss >/dev/null 2>&1 && ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq ":$1\$"
}

ask_port() {
	while :; do
		ask 'Panel port' "$DASHBOARD_PORT"
		case $REPLY in
		'' | *[!0-9]* | ??????* | 0*) warn 'Enter a port between 1024 and 65535.' ;;
		80 | 81 | 443 | 3000 | 8080 | 9443) warn 'That port is reserved: use an uncommon one.' ;;
		*)
			if [ "$REPLY" -lt 1024 ] || [ "$REPLY" -gt 65535 ]; then
				warn 'Enter a port between 1024 and 65535.'
			elif [ "$REPLY" != "$OLD_PORT" ] && port_busy "$REPLY"; then
				warn "Port $REPLY is already in use."
			else
				DASHBOARD_PORT=$REPLY
				return 0
			fi
			;;
		esac
	done
}

configure() {
	step 'The panel'
	say "${D}It listens only on Tailscale, so it is never open to the internet.$N"
	ask_port
	suggested=$PUBLIC_URL
	case $suggested in '' | http://100.*) suggested=http://$TAILSCALE_IP:$DASHBOARD_PORT ;; esac
	while :; do
		ask 'Address you will type in the browser' "$suggested"
		case $REPLY in
		http://* | https://*) break ;;
		*) warn 'It starts with http:// or https://' ;;
		esac
	done
	PUBLIC_URL=${REPLY%/}

	default=1
	[ "$WEB" != none ] || default=2
	choose 'How will your apps be published?' $default \
		'With Traefik and HTTPS, on ports 80 and 443 of this server' \
		'Panel only: leave ports 80 and 443 alone (you can change it later)'
	if [ "$REPLY" = 2 ]; then
		WEB=none ACME_EMAIL=''
		return 0
	fi
	if [ "$WEB" != traefik ] && { port_busy 80 || port_busy 443; }; then
		die 'Ports 80 or 443 are in use. Free them or choose "Panel only".'
	fi
	WEB=traefik
	while :; do
		ask "Email for Let's Encrypt certificates" "$ACME_EMAIL"
		case $REPLY in
		*[!A-Za-z0-9._%+@-]* | '') warn 'Enter a valid email.' ;;
		?*@?*.?*) break ;;
		*) warn 'Enter a valid email.' ;;
		esac
	done
	ACME_EMAIL=$REPLY
}

save_config() {
	old_umask=$(umask)
	umask 077
	cat >.env <<END
# Created by install.sh.
WEB='$WEB'
DASHBOARD_PORT='$DASHBOARD_PORT'
PUBLIC_URL='$PUBLIC_URL'
ACME_EMAIL='$ACME_EMAIL'
NODE_ID='$NODE_ID'
END
	umask "$old_umask"
}

# ---------------------------------------------------------------- Preparation

SHOW_KEY=''

prepare_secret() {
	if exists secret $SECRET; then
		ok 'Using the master key already stored in Swarm.'
		return 0
	fi
	if exists volume ${STACK}_data; then
		step 'This server already has Dársena data'
		say 'Opening it requires the master key it was created with.'
		ask_secret 'Master key (32 characters)'
		key=$REPLY
		[ "${#key}" = 32 ] || die 'The key has exactly 32 characters.'
	else
		key=$(head -c 24 /dev/urandom | base64 | tr -d '\n' | tr '+/' '-_')
		SHOW_KEY=$key
	fi
	printf %s "$key" | docker secret create $SECRET - >/dev/null
}

prepare_cluster() {
	if ! exists network $NETWORK; then
		# Reduced MTU: traffic between servers travels inside Tailscale.
		docker network create --driver overlay --attachable --opt com.docker.network.driver.mtu=1230 $NETWORK >/dev/null
		ok "Network $NETWORK created."
	fi
	[ "$(docker network inspect --format '{{.Attachable}}' $NETWORK)" = true ] ||
		die "The network $NETWORK exists but is not attachable. Recreate it with: docker network create --driver overlay --attachable $NETWORK"
	docker node update --label-add darsena.panel=true "$NODE_ID" >/dev/null
}

get_image() {
	if [ $FROM_SOURCE = yes ]; then
		step 'Building the image (the first time takes a few minutes)'
		docker build -t $STACK:latest --build-arg "VERSION=$RELEASE" . || die 'Could not build the image. The service was not changed.'
		# One tag per content: if it does not change, Swarm does not update the service.
		id=$(docker image inspect --format '{{.Id}}' $STACK:latest)
		id=${id#sha256:}
		DASHBOARD_IMAGE=$STACK:$(printf %.12s "$id")
		docker tag $STACK:latest "$DASHBOARD_IMAGE"
		return 0
	fi
	DASHBOARD_IMAGE=ghcr.io/$REPO:$RELEASE
	step 'Downloading the image'
	if docker pull "$DASHBOARD_IMAGE"; then return 0; fi
	warn 'Could not download it. Building it on this server; this takes a few minutes.'
	docker build -t "$DASHBOARD_IMAGE" --build-arg "VERSION=$RELEASE" "https://github.com/$REPO.git#v$RELEASE" ||
		die 'Could not build the image. The service was not changed.'
}

# ---------------------------------------------------------------- Deployment

start() {
	step 'Starting'
	export TAILSCALE_IP DASHBOARD_PORT PUBLIC_URL ACME_EMAIL DASHBOARD_IMAGE
	file=deploy/stack.yml
	[ "$WEB" = traefik ] || file=deploy/stack.panel.yml
	# --prune removes Traefik when switching to "panel only".
	docker stack deploy --prune --resolve-image never -c $file $STACK
}

wait_ready() {
	printf 'Waiting for a response'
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
			ok 'Dársena is running.'
			return 0
		fi
	done
	say
	warn 'Not responding. These are its last messages:'
	docker service ps --no-trunc --format '{{.CurrentState}} {{.Error}}' $SERVICE | head -n 3 || true
	docker service logs --raw --tail 20 $SERVICE 2>&1 || true
	die "The installation did not finish correctly. Fix the problem and run again: $AGAIN"
}

# ---------------------------------------------------------------- Summary

show_key() { # only once
	[ -n "$SHOW_KEY" ] || return 0
	step 'Master key: save it now in your password manager'
	say "  $SHOW_KEY"
	say '  Without it, a backup of the panel cannot be recovered.'
	SHOW_KEY=''
}

finish() {
	show_key
	token=$(docker service logs --raw $SERVICE 2>&1 | sed -n 's/.*Setup token[^:]*(.*): //p' | tail -n 1)
	if [ -n "$token" ]; then
		step 'Setup token: paste it when you open the panel'
		say "  $token"
	fi
	step 'Done'
	say "  Panel    $PUBLIC_URL"
	if [ "$WEB" = traefik ]; then
		say '  Apps     Traefik, on ports 80 and 443'
		say "  ${D}If you use UFW: sudo ufw allow 80/tcp && sudo ufw allow 443/tcp$N"
	fi
	say
	say "To update, change something or uninstall: ${B}$AGAIN$N"
}

# ---------------------------------------------------------------- Main

deploy() {
	get_image
	prepare_cluster
	prepare_secret
	# Whatever happens from here on, the generated key is shown.
	trap show_key EXIT
	trap 'exit 130' INT TERM
	save_config
	start
	wait_ready
	finish
}

main() {
	[ $# = 0 ] || {
		say 'Usage: sh install.sh'
		exit 0
	}
	check_docker
	locate
	banner

	WEB='' DASHBOARD_PORT=38472 PUBLIC_URL='' ACME_EMAIL='' NODE_ID=''
	# shellcheck disable=SC1091
	if [ -f .env ]; then . ./.env; fi
	saved_node=$NODE_ID
	OLD_PORT=''
	[ -z "$WEB" ] || OLD_PORT=$DASHBOARD_PORT
	tailscale_ip
	check_swarm

	if [ -n "$WEB" ]; then
		[ "$saved_node" = "$NODE_ID" ] || die 'Dársena was installed on another node. Run the installer there: its data is on that server.'
		title='Dársena is already installed' first="Update to version $RELEASE"
		if ! exists service $SERVICE; then title='Dársena is uninstalled, but its settings are kept' first='Install it again'; fi
		choose "$title. What do you want to do?" 1 "$first" 'Change the settings' 'Uninstall' 'Exit'
		case $REPLY in
		1)
			deploy
			return
			;;
		3)
			confirm 'The panel will stop. The data, the key and your apps are kept. Continue?' n || return 0
			docker stack rm $STACK
			ok 'Dársena uninstalled.'
			say "To install it again: $AGAIN"
			return
			;;
		4) return ;;
		esac
	elif exists service $SERVICE; then
		die "There is already a \"$STACK\" stack that was not installed from this folder. Update it the way you deployed it, or remove it first."
	fi

	configure
	step 'Summary'
	say "  Panel    $PUBLIC_URL"
	say "  Listens  $TAILSCALE_IP:$DASHBOARD_PORT"
	if [ "$WEB" = traefik ]; then say '  Apps     Traefik on 80 and 443'; else say '  Apps     not published: 80 and 443 stay closed'; fi
	say
	confirm 'Install?' y || die 'Installation canceled. Nothing was changed in Dársena.'
	deploy
}

main "$@"
