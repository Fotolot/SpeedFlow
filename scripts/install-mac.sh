#!/bin/zsh
# Instaluje SpeedFlow w DaVinci Resolve Studio (macOS). Użycie: zsh install-mac.sh
set -euo pipefail
HERE=${0:a:h}
SRC="$HERE/plugin"
[[ -d "$SRC" ]] || SRC="$HERE/../plugin"
RESOLVE="/Library/Application Support/Blackmagic Design/DaVinci Resolve"
NODE_MOD="$RESOLVE/Developer/Workflow Integrations/Examples/SamplePlugin/WorkflowIntegration.node"
DEST="$RESOLVE/Workflow Integration Plugins/com.fotolot.speedflow"

[[ -f "$NODE_MOD" ]] || { echo "Nie znaleziono pliku WorkflowIntegration.node. Czy masz zainstalowany DaVinci Resolve Studio?" >&2; exit 1; }
mkdir -p "$DEST"
cp -R "$SRC/" "$DEST/"
cp "$NODE_MOD" "$DEST/WorkflowIntegration.node"
echo "Gotowe. Uruchom Resolve ponownie, a potem wybierz Workspace > Workflow Integrations > SpeedFlow."
