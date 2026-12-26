#!/usr/bin/env bash
set -e

REPO_URL="https://github.com/jigyanshu-codes/Kynovue.git"
INSTALL_DIR="$HOME/.kynovue-app"

echo ""
echo "  K Y N O V U E   C L I   Installer"
echo "  ----------------------------------"
echo ""

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required. Install git and run this again."
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (v18+) is required. Install Node.js from https://nodejs.org and run this again."
  exit 1
fi

if [ -d "$INSTALL_DIR/.git" ]; then
  echo "Updating existing installation at $INSTALL_DIR..."
  git -C "$INSTALL_DIR" pull --ff-only
else
  echo "Cloning Kynovue to $INSTALL_DIR..."
  git clone --depth 1 "$REPO_URL" "$INSTALL_DIR"
fi

echo "Installing dependencies..."
cd "$INSTALL_DIR"
npm install --omit=dev --no-audit --no-fund

echo "Linking global 'kynovue' command..."
chmod +x "$INSTALL_DIR/cli/index.js"
npm link || sudo npm link || true

# Ensure 'kynovue' is directly on PATH even if npm's global bin dir isn't
if ! command -v kynovue >/dev/null 2>&1; then
  NPM_BIN="$(npm prefix -g 2>/dev/null)/bin"
  mkdir -p "$HOME/.local/bin"
  ln -sf "$INSTALL_DIR/cli/index.js" "$HOME/.local/bin/kynovue"
  echo "Linked $HOME/.local/bin/kynovue -> $INSTALL_DIR/cli/index.js"
  case ":$PATH:" in
    *":$HOME/.local/bin:"*) ;;
    *)
      echo ""
      echo "Note: Add ~/.local/bin to your PATH to run 'kynovue' from anywhere:"
      echo "  export PATH=\"\$HOME/.local/bin:\$PATH\""
      [ -n "$NPM_BIN" ] && echo "  (or add $NPM_BIN to your PATH)"
      ;;
  esac
fi

echo ""
echo "  Done! Run 'kynovue' in any terminal to launch."
echo ""
