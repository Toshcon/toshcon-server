#!/usr/bin/env bash
set -Ee -o pipefail

mode="${1:-}"
current_step="Initialize SSH workflow"
ssh_dir=""

cleanup() {
  if [[ -n "$ssh_dir" ]]; then
    rm -rf "$ssh_dir"
  fi
}

fail() {
  local exit_code="$1" line="$2"
  printf '::endgroup::\n::error title=SSH workflow failed::%s failed at line %s (exit %s). Check the output above.\n' "$current_step" "$line" "$exit_code"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    printf 'SSH workflow failed during **%s** (exit %s). See the expanded step logs.\n' "$current_step" "$exit_code" >> "$GITHUB_STEP_SUMMARY"
  fi
  exit "$exit_code"
}

trap cleanup EXIT
trap 'fail "$?" "$LINENO"' ERR

run_step() {
  current_step="$1"
  shift
  printf '::group::%s\n' "$current_step"
  "$@"
  printf 'Completed: %s\n::endgroup::\n' "$current_step"
}

validate_inputs() {
  if [[ "$mode" != readiness && "$mode" != deploy ]]; then
    echo '::error::Expected readiness or deploy mode.'
    return 1
  fi
  if [[ -z "${SSH_PRIVATE_KEY:-}" ]]; then
    echo '::error::Missing repository secret DEV_SSH_PRIVATE_KEY.'
    return 1
  fi
  if [[ -z "${SSH_KNOWN_HOSTS:-}" ]]; then
    echo '::error::Missing repository secret DEV_SSH_KNOWN_HOSTS.'
    return 1
  fi
  if [[ -z "${PM2_APP:-}" ]]; then
    echo '::error::PM2 process name is empty.'
    return 1
  fi
  echo "Mode: $mode; target: ubuntu@15.206.179.171; PM2 process: $PM2_APP"
}

prepare_ssh_files() {
  umask 077
  ssh_dir="$(mktemp -d "$RUNNER_TEMP/toshcon-ssh.XXXXXX")"
  printf '%s\n' "$SSH_PRIVATE_KEY" | tr -d '\r' > "$ssh_dir/private.pem"
  printf '%s\n' "$SSH_KNOWN_HOSTS" > "$ssh_dir/known_hosts"
  echo 'Temporary SSH files created with restricted permissions.'
}

validate_private_key() {
  ssh-keygen -y -P '' -f "$ssh_dir/private.pem" > /dev/null
  echo 'PEM private key is readable and does not require a passphrase.'
}

validate_host_entry() {
  if ! ssh-keygen -F 15.206.179.171 -f "$ssh_dir/known_hosts" > /dev/null; then
    echo '::error::DEV_SSH_KNOWN_HOSTS has no entry for 15.206.179.171.'
    return 1
  fi
  echo 'Known-hosts entry exists for 15.206.179.171.'
}

run_step 'Validate workflow inputs and SSH secrets' validate_inputs
run_step 'Create temporary SSH files' prepare_ssh_files
run_step 'Validate PEM private key' validate_private_key
run_step 'Validate server host entry' validate_host_entry

printf -v mode_quoted '%q' "$mode"
printf -v pm2_app_quoted '%q' "$PM2_APP"
current_step="SSH connection or remote $mode steps"
echo 'Connecting to ubuntu@15.206.179.171 with strict host-key verification...'

ssh -T \
  -i "$ssh_dir/private.pem" \
  -o BatchMode=yes \
  -o IdentitiesOnly=yes \
  -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$ssh_dir/known_hosts" \
  -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=15 \
  -o ServerAliveInterval=15 \
  -o ServerAliveCountMax=2 \
  ubuntu@15.206.179.171 \
  "bash -se -- $mode_quoted $pm2_app_quoted" <<'REMOTE'
set -Ee -o pipefail

mode="$1"
pm2_app="$2"
current_step="Start remote session"
export GIT_TERMINAL_PROMPT=0

fail() {
  local exit_code="$1" line="$2"
  printf '::endgroup::\n::error title=Remote step failed::%s failed at remote line %s (exit %s).\n' "$current_step" "$line" "$exit_code"
  exit "$exit_code"
}
trap 'fail "$?" "$LINENO"' ERR

run_step() {
  current_step="$1"
  shift
  printf '::group::%s\n' "$current_step"
  "$@"
  printf 'Completed: %s\n::endgroup::\n' "$current_step"
}

load_node_environment() {
  if [[ -s "$HOME/.nvm/nvm.sh" ]]; then
    . "$HOME/.nvm/nvm.sh"
    echo 'Loaded Node environment from ~/.nvm/nvm.sh.'
  else
    echo 'NVM not found; using the existing server PATH.'
  fi
}

check_tools() {
  command -v git node npm pm2
  node --version
  npm --version
}

check_project() {
  test -f package.json
  test -f package-lock.json
  test -w .
  git rev-parse --is-inside-work-tree
}

check_pm2() {
  if ! pm2 describe "$pm2_app" > /dev/null; then
    echo "::error::PM2 process '$pm2_app' was not found. Set DEV_PM2_APP to the name shown by pm2 list."
    return 1
  fi
  echo "Found PM2 process: $pm2_app"
}

check_clean_checkout() {
  if [[ -n "$(git status --porcelain)" ]]; then
    echo '::error::The server checkout has local changes or untracked files. Resolve them before deployment.'
    return 1
  fi
  echo 'Server checkout is clean.'
}

echo "SSH connected successfully; mode: $mode"
run_step 'Load remote Node environment' load_node_environment
run_step 'Check remote Git, Node, npm, and PM2' check_tools
run_step 'Enter /home/ubuntu/toshcon-server' cd "$HOME/toshcon-server"
run_step 'Check project files and write access' check_project
run_step 'Check PM2 process exists' check_pm2
run_step 'Check server checkout has no local changes' check_clean_checkout
run_step 'Check Git access to origin/dev' git ls-remote --exit-code origin refs/heads/dev

if [[ "$mode" == readiness ]]; then
  echo 'SSH readiness passed. No branch switch, pull, install, build, or PM2 restart was performed.'
  exit 0
fi

run_step 'Switch server checkout to dev' git switch dev
run_step 'Pull latest dev code' git pull --ff-only origin dev
run_step 'Install remote dependencies' npm ci --include=dev
run_step 'Build code on server' npm run build
run_step 'Restart PM2 process' pm2 restart "$pm2_app" --update-env
echo 'Deployment completed successfully.'
REMOTE

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf 'SSH **%s** completed successfully for `ubuntu@15.206.179.171`.\n' "$mode" >> "$GITHUB_STEP_SUMMARY"
fi
