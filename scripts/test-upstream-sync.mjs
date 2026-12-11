import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./sync-upstream.sh', import.meta.url));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-upstream-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const upstream = path.join(root, 'upstream');
  const origin = path.join(root, 'origin.git');
  const work = path.join(root, 'work');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(upstream);
  fs.mkdirSync(bin);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    GITHUB_REPOSITORY: 'example/fork',
    GITHUB_OUTPUT: path.join(root, 'output'),
    GITHUB_STEP_SUMMARY: path.join(root, 'summary'),
    TEST_PR_CREATED: path.join(root, 'pr-created'),
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
  };
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = (cwd, name, content) => {
    fs.writeFileSync(path.join(cwd, name), content);
    git(cwd, 'add', name);
    git(cwd, 'commit', '-m', `Update ${name}`);
    return git(cwd, 'rev-parse', 'HEAD');
  };
  git(upstream, 'init', '-b', 'main');
  const base = commit(upstream, 'app.txt', 'original\n');
  git(root, 'clone', '--bare', upstream, origin);
  git(root, 'clone', origin, work);
  const fork = commit(work, 'ru.json', '{"title":"Настройки"}\n');
  git(work, 'push', 'origin', 'main');
  git(work, 'config', '--global', 'url.' + upstream + '.insteadOf', 'https://github.com/xingkongliang/skills-manager.git');
  fs.writeFileSync(path.join(bin, 'gh'), `#!/usr/bin/env bash
set -eu
case "$1 $2" in
  'api repos/xingkongliang/skills-manager/releases/latest') echo v1.0.0 ;;
  'pr list') if [ -f "$TEST_PR_CREATED" ]; then echo 42; fi ;;
  'pr create') touch "$TEST_PR_CREATED"; echo https://github.com/example/fork/pull/42 ;;
  'pr view') echo false ;;
  'pr ready') echo 'Converted to draft' ;;
  *) echo "Unexpected gh invocation: $*" >&2; exit 1 ;;
esac
`, { mode: 0o755 });
  const run = () => spawnSync('bash', [script], { cwd: work, env, encoding: 'utf8' });
  return { root, upstream, origin, work, env, git, commit, base, fork, run };
}

test('merges a release without losing Russian changes or upstream ancestry', (t) => {
  const f = fixture(t);
  const release = f.commit(f.upstream, 'feature.txt', 'new upstream feature\n');
  f.git(f.upstream, 'tag', 'v1.0.0');
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const ref = 'refs/heads/automation/upstream-sync';
  assert.equal(f.git(f.origin, 'show', `${ref}:ru.json`), '{"title":"Настройки"}');
  assert.equal(f.git(f.origin, 'show', `${ref}:feature.txt`), 'new upstream feature');
  f.git(f.origin, 'merge-base', '--is-ancestor', release, ref);
  f.git(f.origin, 'merge-base', '--is-ancestor', f.fork, ref);
  assert.equal(f.git(f.origin, 'rev-parse', 'main'), f.fork);
  assert.match(fs.readFileSync(f.env.GITHUB_OUTPUT, 'utf8'), /pr=42/);
});

test('does nothing when the release is already included', (t) => {
  const f = fixture(t);
  f.git(f.upstream, 'tag', 'v1.0.0', f.base);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /already included/);
  assert.equal(fs.existsSync(f.env.TEST_PR_CREATED), false);
  assert.equal(fs.existsSync(f.env.GITHUB_OUTPUT), false);
});

test('aborts conflicts without pushing or changing the main branch', (t) => {
  const f = fixture(t);
  const fork = f.commit(f.work, 'app.txt', 'Russian fork change\n');
  f.git(f.work, 'push', 'origin', 'main');
  f.commit(f.upstream, 'app.txt', 'upstream change\n');
  f.git(f.upstream, 'tag', 'v1.0.0');
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /app.txt/);
  assert.equal(f.git(f.origin, 'rev-parse', 'main'), fork);
  assert.equal(f.git(f.work, 'status', '--porcelain'), '');
  assert.equal(f.git(f.origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/automation/'), '');
  assert.equal(fs.existsSync(f.env.TEST_PR_CREATED), false);
});

test('preserves manual fixes on the existing automation branch on retry', (t) => {
  const f = fixture(t);
  f.commit(f.upstream, 'feature.txt', 'upstream feature\n');
  f.git(f.upstream, 'tag', 'v1.0.0');
  const first = f.run();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const fix = f.commit(f.work, 'manual-fix.txt', 'keep this fix\n');
  f.git(f.work, 'push', 'origin', 'automation/upstream-sync');
  // A new Actions job has a fresh checkout with no local automation branch.
  f.git(f.work, 'switch', 'main');
  f.git(f.work, 'branch', '-D', 'automation/upstream-sync');
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  f.git(f.origin, 'merge-base', '--is-ancestor', fix, 'automation/upstream-sync');
  assert.equal(f.git(f.origin, 'show', 'automation/upstream-sync:manual-fix.txt'), 'keep this fix');
});
