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
npm install --no-audit --no-fund

echo "Linking global 'kynovue' command..."
npm link || sudo npm link

echo ""
echo "  Done! Run 'kynovue' in any terminal to launch."
echo ""
