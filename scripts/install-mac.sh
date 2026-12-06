#!/bin/bash
# One-time setup on a Mac: keeps Been There running quietly in the background (it starts when
# you log in) and adds a "Been There" app you can open from Launchpad, Spotlight or the Dock.
# Afterwards you never need the Terminal: open the app, or bookmark http://127.0.0.1:5173
#
#   npm run install-app        (undo with: npm run uninstall-app)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.beenthere.travelmap"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$HOME/Applications/Been There.app"
LOG="$HOME/Library/Logs/BeenThere.log"
URL="http://127.0.0.1:5173/"
NODE="$(command -v node || true)"

if [ -z "$NODE" ]; then
  echo "Node.js isn't installed. Install it from https://nodejs.org (or: brew install node), then run this again."
  exit 1
fi

echo "• Installing libraries…"
(cd "$ROOT" && npm install --no-audit --no-fund --silent)

echo "• Setting up the background service…"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cat > "$PLIST" <<PLISTEOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$NODE</string><string>$ROOT/server/start.js</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NO_OPEN</key><string>1</string>
    <key>PATH</key><string>$(dirname "$NODE"):/usr/bin:/bin:/usr/sbin:/sbin</string>
$( [ -n "${TRAVELMAP_DATA:-}" ] && printf '    <key>TRAVELMAP_DATA</key><string>%s</string>\n' "$TRAVELMAP_DATA" )
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLISTEOF
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null && sleep 1 || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

echo "• Creating the Been There app…"
mkdir -p "$HOME/Applications"
rm -rf "$APP"
# The app makes sure the server is up (restarting the background service, or as a last resort
# starting it directly), then opens the map in your default browser.
WAIT="for i in \$(seq 1 25); do curl -fsS -m 1 ${URL}api/data >/dev/null 2>&1 && exit 0; sleep 1; done; exit 1"
osacompile -o "$APP" -e "
on isUp()
  try
    do shell script \"curl -fsS -m 2 ${URL}api/data > /dev/null\"
    return true
  on error
    return false
  end try
end isUp
if not isUp() then
  try
    do shell script \"launchctl kickstart -k gui/\$(id -u)/$LABEL; $WAIT\"
  on error
    do shell script \"cd '$ROOT' && NO_OPEN=1 nohup '$NODE' server/start.js >> '$LOG' 2>&1 & $WAIT\"
  end try
end if
open location \"$URL\"
"

echo "• Waiting for it to start (the first start prepares the app, about 10 seconds)…"
for i in $(seq 1 40); do
  if curl -fsS -m 1 "${URL}api/data" > /dev/null 2>&1; then break; fi
  sleep 1
done

if ! curl -fsS -m 1 "${URL}api/data" > /dev/null 2>&1; then
  echo
  echo "The background service didn't answer yet. If your project folder is inside Desktop, Documents,"
  echo "Downloads or iCloud Drive, macOS may be blocking it. The Been There app will still start it for you"
  echo "(allow access if macOS asks), or move the folder to your home folder and run this again."
  echo "Details: $LOG"
fi
open "$APP"
echo
echo "Done. Been There is running in the background and will start by itself when you log in."
echo "Open it any time from Launchpad or Spotlight (\"Been There\"), drag ~/Applications/Been There.app to your Dock,"
echo "or bookmark $URL"
echo "Logs: $LOG"
