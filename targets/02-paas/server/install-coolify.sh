# Run once on a new server, as root. Installs Coolify and one admin account.
set -euo pipefail
VERSION=4.7.10
SHA256=e882a112d2273794fc25672737ccc1ee8a52079e6a864b503593ca7214324b3a

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl openssh-server >/dev/null

# Download, check, then run. The installer fetches more files from Coolify, which this check does not cover.
mkdir -p /root/dw
curl -fsSL -o /root/dw/install.sh "https://raw.githubusercontent.com/coollabsio/coolify/v$VERSION/scripts/install.sh"
echo "$SHA256  /root/dw/install.sh" | sha256sum --check --quiet

umask 077
# The admin password is made here and never leaves this machine except to open the dashboard.
printf 'Dw!9-%s' "$(head -c 18 /dev/urandom | base64 | tr -d '/+=')" > /root/dw/admin-password
export ROOT_USERNAME=dwadmin
export ROOT_USER_EMAIL=dw@example.com
ROOT_USER_PASSWORD="$(cat /root/dw/admin-password)"
export ROOT_USER_PASSWORD
export AUTOUPDATE=false
umask 022
bash /root/dw/install.sh "$VERSION" > /var/log/dw-coolify-install.log 2>&1

# A small registry of your own. The platform pulls the app's image from it.
docker run -d --name dw-paas-registry --restart unless-stopped --label dw.step=paas \
  -p 127.0.0.1:5055:5000 registry:3.0.0 >/dev/null
