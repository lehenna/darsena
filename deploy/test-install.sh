#!/bin/sh
# Tests install.sh with a simulated Docker: it needs no Docker and changes nothing.
#   sh deploy/test-install.sh [interpreter]
SH=${1:-sh}
SRC=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
fails=0
mkdir "$W/bin"
cat >"$W/bin/docker" <<'END'
#!/bin/sh
# Simulated Docker with its state in $FD. Every call is logged in $FD/log.
a="$*"; echo "$a" >>"$FD/log"
mk() { mkdir -p "$FD/$1"; : >"$FD/$1/$2"; }
case $a in
info) exit 0 ;;
"info "*) if [ -f "$FD/swarm" ]; then case $a in *LocalNodeState*) echo 'active true node1' ;; *) echo node1 ;; esac; else case $a in *LocalNodeState*) echo 'inactive false ' ;; *) echo node1 ;; esac; fi ;;
"swarm init"*) : >"$FD/swarm" ;;
"secret create"*) mkdir -p "$FD/secret"; cat >"$FD/secret/$3" ;;
"network create"*) for n; do :; done; mk network "$n" ;;
"network inspect --format"*) echo true ;;
"node update"*) ;;
"pull "*) [ ! -f "$FD/failpull" ] ;;
"build "*) ;;
"tag "*) ;;
"image inspect"*) echo sha256:abcdef0123456789 ;;
"stack deploy"*) env | grep -E '^(TAILSCALE_IP|DASHBOARD_[A-Z]*|PUBLIC_URL|ACME_EMAIL)=' | sort >"$FD/env"; mk service darsena_dashboard; mk volume darsena_data ;;
"stack rm"*) rm "$FD/service/darsena_dashboard" ;;
"service inspect --format"*) ;;
"ps -q"*) echo c1 ;;
"container inspect"*) echo healthy ;;
"service logs"*) echo 'Setup token (paste it at http://100.90.1.2:38472): test-token' ;;
*" inspect "*) [ -f "$FD/$1/$3" ] ;;
*) echo "NOT SIMULATED: $a" >&2; exit 99 ;;
esac
END
printf '#!/bin/sh\necho 100.90.1.2\n' >"$W/bin/tailscale"
printf '#!/bin/sh\n[ ! -f "$FD/busy80" ] || echo "LISTEN 0 0 0.0.0.0:80 0.0.0.0:*"\n' >"$W/bin/ss"
chmod +x "$W"/bin/*
export DARSENA_WAIT=0
# Without it the installer would download the published release and test that one instead of this copy.
export DARSENA_RELEASE=test

new() {
	n=$1 P="$W/$1/p" FD="$W/$1/fd"
	mkdir -p "$P/deploy" "$FD"
	export FD
	cp "$SRC/install.sh" "$SRC/VERSION" "$P"
	cp "$SRC"/deploy/*.yml "$P/deploy"
}
run() { # answers, separated by \n
	(cd / && printf "$1" | PATH="$W/bin:$PATH" $SH "$P/install.sh") >"$W/$n/out" 2>&1
	rc=$?
	! grep -q 'NOT SIMULATED\|not found\|unbound\|parameter not set' "$W/$n/out" || bad 'output with errors'
}
bad() {
	echo "FAIL [$SH/$n] $*"
	sed 's/^/    /' "$W/$n/out"
	fails=$((fails + 1))
}
is() { [ "$1" = "$2" ] || bad "$3: '$1' != '$2'"; }
has() { grep -qF -- "$2" "$W/$n/$1" || bad "missing in $1: $2"; }
no() { ! grep -qF -- "$2" "$W/$n/$1" || bad "unexpected in $1: $2"; }

new traefik
# Turn on Swarm, port, address, Traefik, email, install.
run '\n\n\n1\nme@example.com\n\n'
is $rc 0 'install with Traefik'
has fd/log 'swarm init --advertise-addr 100.90.1.2'
has fd/log 'stack deploy --prune --resolve-image never -c deploy/stack.yml darsena'
has fd/env 'PUBLIC_URL=http://100.90.1.2:38472'
has fd/env 'DASHBOARD_IMAGE=ghcr.io/lehenna/darsena:'
has out 'test-token'
has out 'Master key'
is "$(wc -c <"$FD/secret/deploy_master_key" | tr -d ' ')" 32 'key length'
no p/.env "$(cat "$FD/secret/deploy_master_key")"

# Update: it does not ask again or change the key.
key=$(cat "$FD/secret/deploy_master_key")
run '1\n'
is $rc 0 update
is "$(cat "$FD/secret/deploy_master_key")" "$key" 'the key is kept'
no out 'Master key: save it'

# Switch to panel only and uninstall.
run '2\n\n\n2\n\n'
is $rc 0 'switch to panel only'
has fd/log '-c deploy/stack.panel.yml darsena'
run '3\ny\n'
is $rc 0 uninstall
has fd/log 'stack rm darsena'

new busy
: >"$FD/swarm"
: >"$FD/busy80"
run '\n\n1\n'
is $rc 1 'port 80 in use'
no fd/log 'stack deploy'

new reserved
: >"$FD/swarm"
run '8080\n39000\n\n2\n\n'
is $rc 0 'reserved port'
has out 'reserved'
has fd/env 'DASHBOARD_PORT=39000'

new data-without-key
: >"$FD/swarm"
mkdir -p "$FD/volume" && : >"$FD/volume/darsena_data"
run '\n\n2\n\nshort-key\n'
is $rc 1 'short key'
no fd/log 'secret create'

new no-image
: >"$FD/swarm"
: >"$FD/failpull"
run '\n\n2\n\n'
is $rc 0 'builds if it cannot download'
has fd/log 'build -t ghcr.io/lehenna/darsena:'

rm -rf -- "$W"
[ $fails = 0 ] || exit 1
echo "Installer OK ($SH)."
