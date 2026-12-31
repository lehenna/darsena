#!/bin/sh
# Prueba install.sh con un Docker simulado: no necesita Docker ni cambia nada.
#   sh deploy/test-install.sh [intérprete]
SH=${1:-sh}
SRC=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
fails=0
mkdir "$W/bin"
cat >"$W/bin/docker" <<'END'
#!/bin/sh
# Docker simulado con estado en $FD. Registra cada llamada en $FD/log.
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
"service logs"*) echo 'Token de arranque (pégalo en http://100.90.1.2:38472): token-de-prueba' ;;
*" inspect "*) [ -f "$FD/$1/$3" ] ;;
*) echo "NO SIMULADO: $a" >&2; exit 99 ;;
esac
END
printf '#!/bin/sh\necho 100.90.1.2\n' >"$W/bin/tailscale"
printf '#!/bin/sh\n[ ! -f "$FD/busy80" ] || echo "LISTEN 0 0 0.0.0.0:80 0.0.0.0:*"\n' >"$W/bin/ss"
chmod +x "$W"/bin/*
export DARSENA_WAIT=0

new() {
	n=$1 P="$W/$1/p" FD="$W/$1/fd"
	mkdir -p "$P/deploy" "$FD"
	export FD
	cp "$SRC/install.sh" "$SRC/VERSION" "$P"
	cp "$SRC"/deploy/*.yml "$P/deploy"
}
run() { # respuestas, separadas por \n
	(cd / && printf "$1" | PATH="$W/bin:$PATH" $SH "$P/install.sh") >"$W/$n/out" 2>&1
	rc=$?
	! grep -q 'NO SIMULADO\|not found\|unbound\|parameter not set' "$W/$n/out" || bad 'salida con errores'
}
bad() {
	echo "FALLO [$SH/$n] $*"
	sed 's/^/    /' "$W/$n/out"
	fails=$((fails + 1))
}
is() { [ "$1" = "$2" ] || bad "$3: '$1' != '$2'"; }
has() { grep -qF -- "$2" "$W/$n/$1" || bad "falta en $1: $2"; }
no() { ! grep -qF -- "$2" "$W/$n/$1" || bad "sobra en $1: $2"; }

new traefik
# Activar Swarm, puerto, dirección, Traefik, correo, instalar.
run '\n\n\n1\nyo@ejemplo.com\n\n'
is $rc 0 'instalación con Traefik'
has fd/log 'swarm init --advertise-addr 100.90.1.2'
has fd/log 'stack deploy --prune --resolve-image never -c deploy/stack.yml darsena'
has fd/env 'PUBLIC_URL=http://100.90.1.2:38472'
has fd/env 'DASHBOARD_IMAGE=ghcr.io/lehenna/darsena:'
has out 'token-de-prueba'
has out 'Clave maestra'
is "$(wc -c <"$FD/secret/deploy_master_key" | tr -d ' ')" 32 'longitud de la clave'
no p/.env "$(cat "$FD/secret/deploy_master_key")"

# Actualizar: no pregunta de nuevo ni cambia la clave.
key=$(cat "$FD/secret/deploy_master_key")
run '1\n'
is $rc 0 actualizar
is "$(cat "$FD/secret/deploy_master_key")" "$key" 'la clave se conserva'
no out 'Clave maestra: guárdala'

# Pasar a solo panel y desinstalar.
run '2\n\n\n2\n\n'
is $rc 0 'cambiar a solo panel'
has fd/log '-c deploy/stack.panel.yml darsena'
run '3\ns\n'
is $rc 0 desinstalar
has fd/log 'stack rm darsena'

new ocupado
: >"$FD/swarm"
: >"$FD/busy80"
run '\n\n1\n'
is $rc 1 'puerto 80 ocupado'
no fd/log 'stack deploy'

new reservado
: >"$FD/swarm"
run '8080\n39000\n\n2\n\n'
is $rc 0 'puerto reservado'
has out 'reservado'
has fd/env 'DASHBOARD_PORT=39000'

new datos-sin-clave
: >"$FD/swarm"
mkdir -p "$FD/volume" && : >"$FD/volume/darsena_data"
run '\n\n2\n\nclave-corta\n'
is $rc 1 'clave corta'
no fd/log 'secret create'

new sin-imagen
: >"$FD/swarm"
: >"$FD/failpull"
run '\n\n2\n\n'
is $rc 0 'construye si no puede descargar'
has fd/log 'build -t ghcr.io/lehenna/darsena:'

rm -rf -- "$W"
[ $fails = 0 ] || exit 1
echo "Instalador correcto ($SH)."
