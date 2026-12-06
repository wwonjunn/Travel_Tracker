#!/bin/bash
# Removes the background service and the app created by install-mac.sh. Your data.json is not touched.
LABEL="com.beenthere.travelmap"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Applications/Been There.app"
echo "Removed the Been There background service and app. Your travel data is still in data.json."
