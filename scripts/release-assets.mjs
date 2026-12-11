import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const platforms = {
  'aarch64-apple-darwin': { label: 'macOS-arm64', formats: { dmg: 'dmg' } },
  'x86_64-apple-darwin': { label: 'macOS-x64', formats: { dmg: 'dmg' } },
  'x86_64-pc-windows-msvc': { label: 'Windows-x64', formats: { nsis: 'exe', msi: 'msi' } },
  'x86_64-unknown-linux-gnu': { label: 'Linux-x64', formats: { deb: 'deb', rpm: 'rpm', appimage: 'AppImage' } },
  'aarch64-unknown-linux-gnu': { label: 'Linux-arm64', formats: { deb: 'deb', rpm: 'rpm', appimage: 'AppImage' } },
};
const [operation, version, target] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+-ru\.[1-9]\d*$/.test(version ?? '')) {
  throw new Error('Expected fork version X.Y.Z-ru.N');
}
const dir = 'release-assets';
const installerName = (platform, ext) => `skills-manager_${version}_${platform.label}.${ext}`;
const cliName = (platform) => `skills-manager-cli_${version}_${platform.label}${platform.label.startsWith('Windows') ? '.exe' : ''}`;
const nonemptyFile = (file) => {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size === 0) throw new Error(`Missing or empty release file: ${file}`);
};

if (operation === 'collect') {
  const platform = platforms[target];
  if (!platform) throw new Error(`Unsupported release target: ${target}`);
  const build = path.join('src-tauri', 'target', target, 'release');
  const files = [];
  for (const [format, ext] of Object.entries(platform.formats)) {
    const bundle = path.join(build, 'bundle', format);
    const found = fs.readdirSync(bundle).filter((name) => name.endsWith(`.${ext}`));
    if (found.length !== 1) throw new Error(`Expected one ${ext} installer in ${bundle}, found ${found.length}`);
    files.push([path.join(bundle, found[0]), installerName(platform, ext)]);
  }
  files.push([path.join(build, `skills-manager-cli${platform.label.startsWith('Windows') ? '.exe' : ''}`), cliName(platform)]);
  for (const [source] of files) nonemptyFile(source);
  fs.mkdirSync(dir, { recursive: true });
  for (const [source, name] of files) fs.copyFileSync(source, path.join(dir, name), fs.constants.COPYFILE_EXCL);
  console.log(`Collected ${files.length} release files for ${platform.label}.`);
} else if (operation === 'verify') {
  const expected = Object.values(platforms).flatMap((platform) => [
    ...Object.values(platform.formats).map((ext) => installerName(platform, ext)),
    cliName(platform),
  ]).sort();
  const found = fs.readdirSync(dir).sort();
  if (JSON.stringify(found) !== JSON.stringify(expected)) {
    const missing = expected.filter((name) => !found.includes(name));
    const unexpected = found.filter((name) => !expected.includes(name));
    throw new Error(`Incomplete release. Missing: ${missing.join(', ')}. Unexpected: ${unexpected.join(', ')}`);
  }
  const checksums = expected.map((name) => {
    const file = path.join(dir, name);
    nonemptyFile(file);
    return `${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${name}`;
  });
  fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), `${checksums.join('\n')}\n`);
  console.log(`Verified ${expected.length} installers and CLI binaries across all five platforms.`);
} else {
  throw new Error('Usage: release-assets.mjs collect VERSION TARGET | verify VERSION');
}
