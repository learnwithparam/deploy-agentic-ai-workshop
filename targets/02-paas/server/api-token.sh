# Run once on the server, as root. Switches the Coolify API on and saves one new token to /root/dw/token.
# In the dashboard this is Settings, then API access, then Keys and Tokens.
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"; docker exec -u root coolify rm -f /tmp/dw-token /tmp/dw-token.php' EXIT
cat > "$work/token.php" <<'PHP'
<?php
$settings = \App\Models\InstanceSettings::get();
$settings->is_api_enabled = true;
$settings->save();
$user = \App\Models\User::find(0);
$team = $user->teams()->first();
// The same as pressing "Skip setup" in the dashboard, so it opens on your projects.
$team->show_boarding = false;
$team->save();
session(['currentTeam' => $team]);
file_put_contents('/tmp/dw-token', $user->createToken('dw', ['root'])->plainTextToken);
PHP
docker cp "$work/token.php" coolify:/tmp/dw-token.php >/dev/null
docker exec -u root coolify chmod 644 /tmp/dw-token.php
docker exec coolify php artisan tinker --execute='require "/tmp/dw-token.php";' >/dev/null
umask 077
mkdir -p /root/dw
docker exec coolify cat /tmp/dw-token > /root/dw/token
