import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./release-assets.mjs', import.meta.url));
const targets = {
  'aarch64-apple-darwin': ['dmg'],
  'x86_64-apple-darwin': ['dmg'],
  'x86_64-pc-windows-msvc': ['nsis', 'msi'],
  'x86_64-unknown-linux-gnu': ['deb', 'rpm', 'appimage'],
  'aarch64-unknown-linux-gnu': ['deb', 'rpm', 'appimage'],
};
const extensions = { nsis: 'exe', appimage: 'AppImage' };
const version = '1.45.0-ru.2';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-release-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [target, formats] of Object.entries(targets)) {
    const build = path.join(root, 'src-tauri', 'target', target, 'release');
    fs.mkdirSync(build, { recursive: true });
    fs.writeFileSync(path.join(build, `skills-manager-cli${target.includes('windows') ? '.exe' : ''}`), 'CLI');
    for (const format of formats) {
      const dir = path.join(build, 'bundle', format);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `installer.${extensions[format] ?? format}`), 'installer');
    }
  }
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
  return { root, run };
}

test('collects every platform and hashes the complete release', (t) => {
  const f = fixture(t);
  for (const target of Object.keys(targets)) {
    const result = f.run('collect', version, target);
    assert.equal(result.status, 0, result.stderr);
  }
  const result = f.run('verify', version);
  assert.equal(result.status, 0, result.stderr);
  const lines = fs.readFileSync(path.join(f.root, 'release-assets/SHA256SUMS.txt'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 15);
  assert.ok(lines.every((line) => /^[a-f0-9]{64}  skills-manager/.test(line)));
  assert.ok(lines.some((line) => line.endsWith('Linux-arm64.AppImage')));
  assert.ok(lines.some((line) => line.endsWith('Windows-x64.msi')));
});

test('blocks publication if any platform is missing', (t) => {
  const f = fixture(t);
  f.run('collect', version, 'aarch64-apple-darwin');
  const result = f.run('verify', version);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Incomplete release/);
});

test('rejects an empty installer and does not collect partial assets', (t) => {
  const f = fixture(t);
  const target = 'x86_64-pc-windows-msvc';
  fs.writeFileSync(path.join(f.root, 'src-tauri/target', target, 'release/bundle/msi/installer.msi'), '');
  const result = f.run('collect', version, target);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing or empty/);
  assert.equal(fs.existsSync(path.join(f.root, 'release-assets')), false);
});
