#!/bin/bash
PROJECT_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

# Find changed files: uncommitted first, then last commit
CHANGED=$(git -C "$PROJECT_ROOT" diff HEAD --name-only 2>/dev/null)
if [ -z "$CHANGED" ]; then
  LAST_COMMIT_CHANGED=$(git -C "$PROJECT_ROOT" diff HEAD~1..HEAD --name-only 2>/dev/null)
  # Only use last commit if it's recent (within 10 minutes)
  LAST_COMMIT_TIME=$(git -C "$PROJECT_ROOT" log -1 --format="%ct" 2>/dev/null)
  NOW=$(date +%s)
  if [ -n "$LAST_COMMIT_TIME" ] && [ $((NOW - LAST_COMMIT_TIME)) -lt 600 ]; then
    CHANGED="$LAST_COMMIT_CHANGED"
  fi
fi

[ -z "$CHANGED" ] && exit 0

FRONTEND_FILES=$(echo "$CHANGED" | grep -E "^frontend/src/.*\.(js|jsx)$" || true)
BACKEND=$(echo "$CHANGED" | grep "^backend/src/.*\.java$" || true)

[ -z "$FRONTEND_FILES" ] && [ -z "$BACKEND" ] && exit 0

FAIL=0

if [ -n "$FRONTEND_FILES" ]; then
  echo "▶ ESLint（仅检查改动文件）"
  cd "$PROJECT_ROOT/frontend"
  # Convert paths to relative frontend paths
  FILES=$(echo "$FRONTEND_FILES" | sed 's|^frontend/||' | tr '\n' ' ')
  npx eslint $FILES 2>&1 || FAIL=1
fi

if [ -n "$BACKEND" ]; then
  echo "▶ Backend compile check"
  cd "$PROJECT_ROOT/backend"
  timeout 60 \
    env JAVA_HOME=/opt/homebrew/opt/openjdk@17 \
        PATH=/opt/homebrew/opt/openjdk@17/bin:$PATH \
    mvn compile -q 2>&1 || FAIL=1
fi

[ $FAIL -eq 0 ] && echo "✅ 检查通过" || echo "❌ 检查失败，请修复上述问题"
exit $FAIL
