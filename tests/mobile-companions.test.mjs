import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const MOBILE = fileURLToPath(new URL('../apps/mobile/', import.meta.url));
const APPLE = join(MOBILE, 'src-tauri/gen/apple/');
const read = path => readFileSync(join(MOBILE, path), 'utf8');
const two = n => String(n).padStart(2, '0');
const localDay = date => date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate());

before(() => {
  const page = mkdtempSync(join(tmpdir(), 'plaintask-mobile-page-'));
  try {
    execFileSync(process.execPath, [join(MOBILE, 'build.mjs'), page], { stdio: 'inherit' });
  } finally {
    rmSync(page, { recursive: true, force: true });
  }
});

function rulesOn(texts) {
  const context = vm.createContext({});
  vm.runInContext(read('native/build/rules.js'), context);
  const files = {
    read: file => texts[file] ?? '',
    write: (file, text) => { const made = !(file in texts); texts[file] = text; return made; },
    remove: file => { delete texts[file]; },
  };
  const rules = context.PlaintaskRules;
  return {
    view: view => rules.view(files, view),
    capture: title => rules.capture(files, title),
    done: (view, title, occurrence) => rules.done(files, view, title, occurrence),
  };
}

test('the rules the widgets, the share sheet and the watch run start in a context with no browser and no Node', () => {
  const context = vm.createContext({});
  vm.runInContext(read('native/build/rules.js'), context);
  assert.deepEqual(Object.keys(context.PlaintaskRules).sort(), ['capture', 'done', 'view']);
});

test('a view from the rules holds the tasks the app shows in it, without done tasks and checklist items', async () => {
  const today = localDay(new Date());
  const texts = {
    inbox: '# Inbox\n\n- [ ] Buy milk\n- [ ] Call mum\n  - [ ] a checklist item\n- [x] Done already\n',
    tasks: `- [ ] Pay rent when:${today}\n- [ ] Paint the fence\n`,
  };
  const rules = rulesOn(texts);
  assert.deepEqual(JSON.parse(JSON.stringify(await rules.view('inbox'))), [{ title: 'Buy milk', occurrence: 0 }, { title: 'Call mum', occurrence: 0 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(await rules.view('today'))), [{ title: 'Pay rent', occurrence: 0 }]);
});

test('a capture from the rules adds one line to Inbox.md and leaves the other files alone', async () => {
  const texts = { inbox: '# Inbox\n\n- [ ] Buy milk\n', tasks: '- [ ] Paint the fence\n' };
  const said = await rulesOn(texts).capture('Example Domain https://example.com/');
  assert.equal(said, 'Added to Inbox: Example Domain https://example.com/');
  assert.equal(texts.inbox, '# Inbox\n\n- [ ] Buy milk\n- [ ] Example Domain https://example.com/\n');
  assert.equal(texts.tasks, '- [ ] Paint the fence\n');
});

test('a capture with no title is refused and writes nothing', async () => {
  const texts = { inbox: '# Inbox\n\n- [ ] Buy milk\n' };
  await assert.rejects(rulesOn(texts).capture('   '), error => error.message.length > 0);
  assert.equal(texts.inbox, '# Inbox\n\n- [ ] Buy milk\n');
});

test('a tick from the rules completes the second of two tasks with one title', async () => {
  const today = localDay(new Date());
  const texts = { inbox: '# Inbox\n\n- [ ] Buy milk\n- [ ] Buy milk\n' };
  const said = await rulesOn(texts).done('inbox', 'Buy milk', 1);
  assert.equal(said, 'Completed: Buy milk');
  assert.equal(texts.inbox, `# Inbox\n\n- [ ] Buy milk\n- [x] Buy milk done:${today}\n`);
});

test('a file the device refuses to write makes the rules reject with the reason', async () => {
  const context = vm.createContext({});
  vm.runInContext(read('native/build/rules.js'), context);
  const files = { read: () => '# Inbox\n', write: () => { throw new Error('Inbox.md is read-only or locked, so Plaintask will not change it.'); }, remove: () => {} };
  await assert.rejects(context.PlaintaskRules.capture(files, 'Buy milk'), /Inbox\.md is read-only or locked/);
});

const TARGETS = ['PlaintaskWidgets', 'PlaintaskShare', 'PlaintaskWatch', 'PlaintaskWatchWidgets'];
const plistValue = (plist, key) => plist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`))?.[1];

test('the mobile package and Rust crate match the three-part App Store version', () => {
  const { version } = JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(JSON.parse(read('package.json')).version, version, 'package.json');
  for (const file of ['Cargo.toml', 'Cargo.lock']) {
    const crate = read('src-tauri/' + file).match(/^name = "plaintask-mobile"\nversion = "([^"]+)"$/m);
    assert.equal(crate?.[1], version, file);
  }
});

test('the widgets, the share sheet and the watch app carry the app\'s version and build number', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json'));
  const build = config.bundle.iOS.bundleVersion;
  const targets = read('src-tauri/gen/apple/project.yml').split('\ntargets:\n')[1].split(/\n(?=\S)/)[0];
  const blocks = targets.split(/\n(?=  \S)/);
  for (const target of ['plaintask-mobile_iOS', ...TARGETS]) {
    const block = blocks.find(text => text.startsWith(`  ${target}:\n`));
    assert.ok(block, `project.yml missing ${target}`);
    assert.equal(block.match(/^        CFBundleShortVersionString: (\S+)$/m)?.[1], config.version, `${target} project.yml version`);
    assert.equal(block.match(/^        CFBundleVersion: "(\d+)"$/m)?.[1], build, `${target} project.yml build number`);
    const plist = readFileSync(join(APPLE, target, 'Info.plist'), 'utf8');
    assert.equal(plistValue(plist, 'CFBundleShortVersionString'), config.version, `${target} version`);
    assert.equal(plistValue(plist, 'CFBundleVersion'), build, `${target} build number`);
  }
});

test('each Apple target embeds its own privacy manifest', { skip: process.platform !== 'darwin' }, () => {
  const plist = path => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' }));
  const { objects } = plist(join(APPLE, 'plaintask-mobile.xcodeproj/project.pbxproj'));
  const project = read('src-tauri/gen/apple/project.yml').split('\ntargets:\n')[1];
  const object = id => objects[id];
  for (const target of ['plaintask-mobile_iOS', ...TARGETS]) {
    const path = target + '/PrivacyInfo.xcprivacy';
    const block = project.split(/\n(?=  \S)/).find(text => text.startsWith('  ' + target + ':\n'));
    assert.ok(block.includes('- path: ' + path + '\n        buildPhase: resources'), path);
    const native = Object.values(objects).find(entry => entry.isa === 'PBXNativeTarget' && entry.name === target);
    const resources = native.buildPhases.map(object).find(phase => phase.isa === 'PBXResourcesBuildPhase');
    const group = Object.values(objects).find(entry => entry.isa === 'PBXGroup' && entry.path === target);
    const privacy = id => object(id).path === 'PrivacyInfo.xcprivacy';
    const files = resources.files.map(object).map(file => file.fileRef).filter(privacy);
    assert.equal(files.length, 1, target);
    assert.deepEqual(files, group.children.filter(privacy), path);

    const manifest = join(APPLE, path);
    execFileSync('plutil', ['-lint', manifest]);
    const apis = [];
    if (target === 'plaintask-mobile_iOS') {
      apis.push({ NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] });
    } else if (target.startsWith('PlaintaskWatch')) {
      apis.push({ NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1', '1C8F.1'] });
    }
    assert.deepEqual(plist(manifest), {
      NSPrivacyTracking: false,
      NSPrivacyTrackingDomains: [],
      NSPrivacyCollectedDataTypes: [],
      NSPrivacyAccessedAPITypes: apis,
    }, target);
  }
});

test('the widgets, the share sheet and the watch app are named under the app and share its storage', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json'));
  const project = read('src-tauri/gen/apple/project.yml');
  const group = 'group.' + config.identifier;
  assert.ok(project.includes(`APP_GROUP: ${group}\n`), 'project.yml should name the app group of ' + config.identifier);
  const identifiers = [...project.matchAll(/PRODUCT_BUNDLE_IDENTIFIER: (\S+)/g)].map(match => match[1]);
  assert.deepEqual(identifiers.filter(id => id !== config.identifier && !id.startsWith(config.identifier + '.')), []);
  assert.ok(project.includes(`WKCompanionAppBundleIdentifier: ${config.identifier}\n`), 'the watch app should name the iPhone app');
  for (const target of TARGETS) {
    const plist = readFileSync(join(APPLE, target, 'Info.plist'), 'utf8');
    assert.equal(plistValue(plist, 'PlaintaskAppGroup'), '$(APP_GROUP)', `${target} Info.plist`);
    const entitlements = readFileSync(join(APPLE, target, target + '.entitlements'), 'utf8');
    assert.match(entitlements, /<key>com\.apple\.security\.application-groups<\/key>\s*<array>\s*<string>\$\(APP_GROUP\)<\/string>/, `${target} entitlements`);
  }
});

test('the app opens a plaintask link and no target asks for the full screen', () => {
  const project = read('src-tauri/gen/apple/project.yml');
  assert.match(project, /CFBundleURLSchemes: \[plaintask\]/);
  assert.ok(!project.includes('UIRequiresFullScreen'), 'UIRequiresFullScreen puts black bars on an iPhone Duo and takes the app out of Split View');
});

const VIEW_SOURCES = ['native/Shared/*.swift', 'native/Widgets/*.swift', 'native/Share/*.swift', 'native/Watch/*.swift', 'native/WatchWidgets/*.swift'];
const WRITTEN_IN_PLACE = [
  /\b(?:Color|UIColor)\(/,
  /\.(?:red|orange|yellow|green|mint|teal|cyan|blue|indigo|purple|pink|brown|black|white|gray)\b/,
  /\b(?:spacing|cornerRadius|size|width|height|minWidth|minHeight|maxWidth|maxHeight|lineWidth|minLength|opacity)\s*:\s*(?:[1-9]|0?\.\d)/,
  /\bpadding\(\s*(?:\.\w+\s*,\s*)?[0-9]/,
  /\.font\(\s*\.(?!system\(size: PlaintaskTokens\.)/,
];

test('no widget, share sheet or watch view writes a size or a colour in place', () => {
  const files = VIEW_SOURCES.flatMap(pattern => globSync(pattern, { cwd: MOBILE }));
  assert.ok(files.length >= 5, 'the native views moved: ' + files.join(', '));
  const found = files.flatMap(file => read(file).split('\n').flatMap((line, index) =>
    WRITTEN_IN_PLACE.some(pattern => pattern.test(line)) ? [`${file}:${index + 1}: ${line.trim()}`] : []));
  assert.deepEqual(found, []);
});

test('each native view target compiles the generated token file', () => {
  const project = read('src-tauri/gen/apple/project.yml');
  const tokens = project.match(/packages\/design-system\/PlaintaskTokens\.swift/g) ?? [];
  assert.equal(tokens.length, TARGETS.length);
});

test('no widget, share sheet, watch or plugin code reaches the network', () => {
  const files = [...VIEW_SOURCES, 'native/rules.ts', 'src-tauri/plugins/companions/ios/Sources/**/*.swift', 'src-tauri/plugins/companions/src/*.rs'].flatMap(pattern => globSync(pattern, { cwd: MOBILE }));
  assert.ok(files.length >= 10, 'the native sources moved: ' + files.join(', '));
  const found = files.filter(file => /URLSession|NWConnection|URLRequest|CFNetwork|https?:\/\/|\bfetch\(|XMLHttpRequest|WebSocket|reqwest/.test(read(file)));
  assert.deepEqual(found, []);
});
