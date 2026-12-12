'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'userscripts/115-video-universe-lab.user.js'), 'utf8');
const legacySource = fs.readFileSync(path.join(root, 'userscripts/115-video-universe.user.js'), 'utf8');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'registry.json'), 'utf8'));
const { readMetadata, withUpdateUrls } = require('../scripts/build-pages');

function coreOf(script = source) {
  const a = script.indexOf('  function connectionStateForError(error) {');
  const b = script.indexOf('  const CSS = ', a);
  assert.ok(a >= 0 && b > a, 'pure video-universe model function boundary');
  return new Function(
    "const API_ORIGIN = 'https://webapi.115.com'; const PAGE_SIZE = 500;" +
    "const MAX_SAMPLE_PER_PLANET = 16;const ORBIT_PAGE_SIZE = 12;const VIDEO_MOON_LIMIT = 9;const VIDEO_RE = /\\.(mp4|mkv|avi|mov|wmv|flv|webm|m4v|ts|m2ts|mts|mpg|mpeg|rmvb|rm|3gp|vob)$/i;\n" +
    script.slice(a, b) +
    '\nreturn { numericId, createListUrl, parsePage, recordOf, hashId, boundedSampleAdd, sizeOfPlanet, placeChild, cameraDefaults, clamp, projectedPlanet, nearestPlanetAt, orbitNeighborhood, orbitTarget, videoPlaybackUrl, humanFileSize, orbitingVideoMoons, focusedParent, trusted115Poster, videoPosterInfo, videoHlsManifestUrl, canStartMotionPreview, previewFailureReason, connectionStateForError, motionPreviewHlsConfig, searchUniverse, folderPath, normalizePlanetFavorites, togglePlanetFavorite, readPlanetFavorites, writePlanetFavorites, FAVORITE_STORAGE_KEY, MAX_PLANET_FAVORITES };'
  )();
}

const core = coreOf();

test('video universe v0.3.4 has an independent install identity while v0.3.1 stays unchanged', () => {
  assert.doesNotThrow(() => new vm.Script(source));
  const universe = readMetadata(source);
  const legacy = readMetadata(legacySource);
  const stable = readMetadata(fs.readFileSync(path.join(root, 'userscripts/115-multiview-indexed.user.js'), 'utf8'));
  const explorer = readMetadata(fs.readFileSync(path.join(root, 'userscripts/115-multiview-full-disk.user.js'), 'utf8'));
  assert.equal(universe.version, '0.3.4');
  assert.equal(legacy.version, '0.3.1');
  assert.match(source, /^\/\/ @match\s+https:\/\/115\.com\/\*$/m);
  assert.match(source, /^\/\/ @match\s+https:\/\/\*\.115\.com\/\*$/m);
  assert.equal(source.split(/^\/\/ @match\s+/gm).length - 1, 2);

  assert.notEqual(universe.name, legacy.name);
  assert.notEqual(universe.namespace, legacy.namespace);
  assert.notEqual(universe.name, stable.name);
  assert.notEqual(universe.name, explorer.name);
  assert.notEqual(universe.namespace, stable.namespace);
  assert.notEqual(universe.namespace, explorer.namespace);
  const item = registry.scripts.find(x => x.id === '115-video-universe-lab');
  const legacyItem = registry.scripts.find(x => x.id === '115-video-universe');
  assert.equal(item.enabled, false);
  assert.equal(item.archive, true);
  assert.equal(legacyItem.enabled, false);
  assert.equal(legacyItem.archive, true);
  assert.equal(item.source, 'userscripts/115-video-universe-lab.user.js');
  assert.equal(legacyItem.source, 'userscripts/115-video-universe.user.js');
  const hosted = withUpdateUrls(source, item.id, registry.pagesBaseUrl);
  const legacyHosted = withUpdateUrls(legacySource, legacyItem.id, registry.pagesBaseUrl);
  assert.equal(hosted.updateUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe-lab.meta.js');
  assert.equal(hosted.downloadUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe-lab.user.js');
  assert.equal(legacyHosted.updateUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe.meta.js');
  assert.equal(legacyHosted.downloadUrl, 'https://huntian0727.github.io/userscript-hub/userscripts/115-video-universe.user.js');
});
test('the video-universe experiment is read-only and uses its own DOM root', () => {
  assert.match(source, /const HOST_ID = 'ramen-video-universe-root';/);
  assert.match(source, /const DELIVERY = 'VU-034-01';/);  assert.match(source, /GM_xmlhttpRequest\(\{\s*method: 'GET'/);
  assert.doesNotMatch(source, /\bGM_setValue\b|\bindexedDB\.deleteDatabase\b|\bGM_deleteValue\b/);
  assert.match(source, /state\.mode === 'demo'/);
  assert.match(source, /体验演示星图/);
});

test('v0.2.7 starts in a real empty state; demo data is explicit and never bootstrapped automatically', () => {
  assert.match(source, /mode: 'real', nodes: new Map\(\)/);
  assert.match(source, /clearUniverse\(initialCid, initialCid === '0' \? '我的115网盘' : '当前115目录', 'real'\)/);
  assert.match(source, /ui\.demo\.addEventListener\('click', populateDemo\)/);
  assert.doesNotMatch(source, /  populateDemo\(\);\s*requestAnimationFrame\(drawFrame\);/);
  assert.match(source, /record_open_time: '0'/);
  assert.match(source, /cur: '1'/);
  assert.doesNotMatch(source, /natsort: '1'/);
});

test('v0.2.7 scan batches remain resumable and selected unexplored planets start real reads', () => {
  assert.match(source, /state\.paused = state\.queue\.length > 0/);
  assert.match(source, /if \(state\.scanningCount >= MAX_DIRECTORIES\) state\.scanningCount = 0/);
  assert.match(source, /if \(state\.mode === 'real' && state\.queue\.length && !state\.running\) \{/);
  assert.match(source, /node\.hiddenFolderCount\+\+/);
  assert.match(source, /node\.depthLimitedFolderCount = result\.folders\.length/);
  assert.match(source, /isv\) === 1/);
});

test('115 directory API URL is strictly built from numeric CID without arbitrary domains', () => {
  assert.equal(core.createListUrl('0', 0).startsWith('https://webapi.115.com/files?'), true);
  const u = new URL(core.createListUrl('123', 500));
  assert.equal(u.searchParams.get('cid'), '123');
  assert.equal(u.searchParams.get('offset'), '500');
  assert.equal(u.searchParams.get('show_dir'), '1');
  assert.equal(u.searchParams.get('cur'), '1');
  assert.equal(u.searchParams.get('record_open_time'), '0');
  assert.equal(u.searchParams.get('natsort'), null);
  assert.equal(u.searchParams.get('limit'), '500');
  for (const unsafe of ['1?uid=7', '../1', 'file://anything', '', '-3']) {
    assert.throws(() => core.numericId(unsafe), /目录 ID 无效/);
  }
});

test('115 pagination validates count, offset, oversized pages, invalid JSON and verification failures', () => {
  assert.deepEqual(core.parsePage(JSON.stringify({ state: true, count: 2, offset: 0, data: [{ n: 'a' }] }), 0).total, 2);
  assert.throws(() => core.parsePage('{not-json}', 0), /无法解析/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: true, count: 2, offset: 1, data: [] }), 0), /分页数据不一致/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: true, count: 0, offset: 0, data: [{}] }), 0), /分页数据不一致/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: false, code: 911 }), 0), /人机验证/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: false, code: 401 }), 0), /登录状态失效/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: false, code: 403 }), 0), /登录状态失效/);
  assert.throws(() => core.parsePage(JSON.stringify({ state: false, code: 429 }), 0), /请求过于频繁/);
});

test('video and folder records normalize without exposing non-video files', () => {
  const folder = core.recordOf({ cid: '100', pid: '0', n: '旅游' }, '0');
  assert.equal(folder.type, 'folder');
  assert.equal(folder.id, '100');
  assert.equal(folder.parentId, '0');
  const video = core.recordOf({ fid: '9001', cid: '100', n: '拍摄.mp4', pc: 'abc123xyz', s: '1024' }, '100');
  assert.equal(video.type, 'video');
  assert.equal(video.size, 1024);
  assert.equal(video.parentId, '100');
  assert.equal(core.recordOf({ fid: '99', n: 'notes.txt', ico: 'txt' }, '0'), null);
  const flagged = core.recordOf({ fid: '9002', n: '无后缀文件', isv: 1, pc: 'AbC012345' }, '100');
  assert.equal(flagged.type, 'video');
  assert.equal(flagged.pickcode, 'AbC012345');
});

test('bounded reservoir does not grow with a million videos and keeps replaceable samples', () => {
  const pool = [];
  for (let i = 1; i <= 20000; i++) core.boundedSampleAdd(pool, { id: i }, i, 16, () => .3);
  assert.equal(pool.length, 16);
  assert.ok(pool.every(record => record.id > 0));
});

test('planet size tracks observed videos and deterministic positions keep layout repeatable', () => {
  const parent = { id: '0', x: 0, y: 0, depth: 0 };
  assert.ok(core.sizeOfPlanet({ observedVideos: 300 }) > core.sizeOfPlanet({ observedVideos: 4 }));
  assert.deepEqual(core.placeChild(parent, 1, '99'), core.placeChild(parent, 1, '99'));
  assert.notDeepEqual(core.placeChild(parent, 1, '99'), core.placeChild(parent, 2, '99'));
});

test('galaxy pilot has bounded scope and makes partial counts explicit', () => {
  assert.match(source, /const MAX_DIRECTORIES = 80;/);
  assert.match(source, /const MAX_DEPTH = 3;/);
  assert.match(source, /const MAX_VISIBLE_PLANETS = 300;/);
  assert.match(source, /本批已探索/);
  assert.match(source, /数量不代表网盘全盘/);
  assert.match(source, /完整播放交给115官方页面/);
});

test('v0.3.4 install snapshot matches source except generated update headers', () => {
  const pathToSnapshot = path.join(root, 'history/115-video-universe-lab/0.3.4.user.js');
  assert.ok(fs.existsSync(pathToSnapshot), 'new immutable version snapshot should exist');
  const served = withUpdateUrls(source, '115-video-universe-lab', registry.pagesBaseUrl).content;
  assert.equal(fs.readFileSync(pathToSnapshot, 'utf8'), served);
});
test('3D placement uses genuine XYZ depth and stays deterministic', () => {
  const parent = { id: '0', x: 0, y: 0, z: 0, depth: 0 };
  const points = Array.from({ length: 12 }, (_, i) => core.placeChild(parent, i, String(100 + i)));
  assert.ok(points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)));
  assert.ok(new Set(points.map(point => Math.round(point.z))).size > 5, 'satellites must occupy multiple depth layers');
  assert.ok(new Set(points.map(point => Math.round(point.y))).size > 5, 'satellites must occupy multiple heights');
  assert.deepEqual(core.placeChild(parent, 7, '107'), points[7]);
});

test('orbital camera projects, rotates, zooms and focuses correctly', () => {
  const node = { id: 'star', x: 200, y: 40, z: 120, observedVideos: 120, depth: 1 };
  const camera = core.cameraDefaults();
  const before = core.projectedPlanet(node, camera, 1250, 800);
  camera.yaw += Math.PI / 2;
  const rotated = core.projectedPlanet(node, camera, 1250, 800);
  assert.ok(Math.abs(before.x - rotated.x) > 45, 'rotating camera must move projected X');
  camera.distance /= 2;
  const zoomed = core.projectedPlanet(node, camera, 1250, 800);
  assert.ok(zoomed.radius > rotated.radius, 'camera dolly must scale sphere radius');
  camera.focus = { x: node.x, y: node.y, z: node.z };
  const focused = core.projectedPlanet(node, camera, 1250, 800);
  assert.ok(Math.abs(focused.x - 625) < 0.01);
  assert.ok(Math.abs(focused.y - 400) < 0.01);
});

test('3D picking chooses frontmost sphere when screens overlap', () => {
  const behind = { node: { id: 'behind' }, screen: { x: 200, y: 200, radius: 50, depth: 1800, visible: true } };
  const front = { node: { id: 'front' }, screen: { x: 200, y: 200, radius: 24, depth: 650, visible: true } };
  assert.equal(core.nearestPlanetAt([behind, front], 200, 200).id, 'front');
  assert.equal(core.nearestPlanetAt([behind, front], 900, 900), null);
});

test('3D WebGL lighting and controls do not alter existing data transport or account files', () => {
  assert.match(source, /function createWebGLRenderer\(\)/);
  assert.match(source, /gl\.POINTS/);
  assert.match(source, /gl\.DEPTH_TEST/);
  assert.match(source, /gl\.getShaderParameter/);
  assert.match(source, /addEventListener\('dblclick'/);
  assert.match(source, /addEventListener\('wheel'/);
  assert.match(source, /addEventListener\('pointermove'/);
  assert.match(source, /function flyToPlanet\(/);
  assert.match(source, /function stopAutoSpin\(/);
  assert.match(source, /const DELIVERY = 'VU-034-01';/)});

test('v0.1.0 remains an immutable independently installed historical release', () => {
  const old = fs.readFileSync(path.join(root, 'history/115-video-universe/0.1.0.user.js'), 'utf8');
  assert.equal(readMetadata(old).version, '0.1.0');
  assert.equal(readMetadata(old).namespace, readMetadata(legacySource).namespace);
});

test('v0.2.0 is retained and single-click must focus rather than only select', () => {
  const previous = fs.readFileSync(path.join(root, 'history/115-video-universe/0.2.0.user.js'), 'utf8');
  assert.equal(readMetadata(previous).version, '0.2.0');
  assert.equal(readMetadata(previous).namespace, readMetadata(legacySource).namespace);
  assert.match(source, /if \(planet\) selectPlanet\(planet\.id, true\);/);
  assert.doesNotMatch(source, /if \(planet\) selectPlanet\(planet\.id, false\);/);
  assert.match(source, /点击星球居中/);
});

test('focused planets expand to a deterministic paginated neighborhood and leaf shows siblings', () => {
  const nodes = new Map();
  const root = { id: '0', childIds: [], parentId: null, x: 0, y: 0, z: 0 };
  nodes.set('0', root);
  for (let i = 1; i <= 25; i++) {
    const id = String(i);
    root.childIds.push(id);
    nodes.set(id, { id, parentId: '0', childIds: [], x: i, y: i, z: i });
  }
  const page0 = core.orbitNeighborhood(nodes, '0', 0);
  const page2 = core.orbitNeighborhood(nodes, '0', 2);
  assert.equal(page0.members.length, 12);
  assert.deepEqual(page2.members, ['25']);
  assert.equal(page2.pages, 3);
  assert.equal(core.orbitNeighborhood(nodes, '0', 99).page, 2);
  const ring = core.orbitTarget(nodes.get('1'), root, page0);
  assert.notDeepEqual(ring, { x: 1, y: 1, z: 1 });
  assert.deepEqual(ring, core.orbitTarget(nodes.get('1'), root, page0));
  const sibling = core.orbitNeighborhood(nodes, '1', 0);
  assert.equal(sibling.kind, '同级星球');
  assert.equal(sibling.total, 24);
  assert.ok(!sibling.members.includes('1'));
  assert.equal(core.orbitNeighborhood(nodes, 'missing', 0).total, 0);
});

test('native playback URL accepts only valid pickcodes and uses the 115 domain', () => {
  const url = new URL(core.videoPlaybackUrl({ pickcode: 'Abc12345' }));
  assert.equal(url.origin, 'https://115.com');
  assert.equal(url.searchParams.get('ct'), 'play');
  assert.equal(url.searchParams.get('ac'), 'location');
  assert.equal(url.searchParams.get('pickcode'), 'Abc12345');
  for (const bad of ['','../bad','abc?x=1','http://other.site','中文']) {
    assert.equal(core.videoPlaybackUrl({ pickcode: bad }), null);
  }
  assert.equal(core.humanFileSize(1024 * 1024), '1.0 MB');
  assert.equal(core.humanFileSize(0), '大小未知');
  assert.match(source, /ui\.previewPlay\.addEventListener\('click', open115Video\)/);
  assert.match(source, /changeOrbitPage\(-1\)/);
});


test('v0.2.3 video moons remain a bounded, deterministic, view-only orbit', () => {
  const sample = Array.from({ length: 16 }, (_, i) =>
    ({ id: String(100 + i), name: '视频 ' + i + '.mp4', parentId: '1' }));
  const folder = { id: '1', x: 100, y: 20, z: -70, depth: 1, sample };
  const a = core.orbitingVideoMoons(folder, 2000);
  const b = core.orbitingVideoMoons(folder, 2000);
  assert.equal(a.length, 9);
  assert.deepEqual(a, b, 'same time and samples yield identical positions');
  assert.equal(new Set(a.map(m => m.id)).size, 9);
  assert.ok(a.every(m => m.type === 'video' && m.record.parentId === '1'));
  assert.ok(a.every(m => Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.z)));
  assert.notDeepEqual(core.orbitingVideoMoons(folder, 4000)[0].x, a[0].x, 'moons orbit with time');
  assert.equal(folder.sample.length, 16, 'the sampled records must remain unchanged');
  assert.deepEqual(core.orbitingVideoMoons({ ...folder, sample: [] }, 100), []);
  assert.deepEqual(core.orbitingVideoMoons(null, 100), []);
});

test('v0.2.3 parent navigation uses real directory ancestry and never a video record', () => {
  const nodes = new Map([
    ['0', { id: '0', parentId: null }],
    ['1', { id: '1', parentId: '0' }],
    ['2', { id: '2', parentId: '1' }],
    ['dangling', { id: 'dangling', parentId: 'missing' }]
  ]);
  assert.equal(core.focusedParent(nodes, '2'), '1');
  assert.equal(core.focusedParent(nodes, '1'), '0');
  assert.equal(core.focusedParent(nodes, '0'), null);
  assert.equal(core.focusedParent(nodes, 'dangling'), null);
  assert.equal(core.focusedParent(nodes, 'absent'), null);
  assert.match(source, /if \(planet\?\.type === 'video'\) showVideoPreview\(planet\.record\)/);
  assert.match(source, /ui\.parent\.addEventListener\('click', returnToParent\)/);
  assert.match(source, /ui\.moonToggle\.addEventListener\('click'/);
  assert.doesNotMatch(source, /indexedDB\.deleteDatabase|GM_setValue/);
});


test('v0.2.4 only accepts trusted HTTPS 115-domain image references', () => {
  const url = 'https://thumb.115.com/preview/video.png?size=320';
  assert.equal(core.trusted115Poster(url), url);
  assert.equal(core.trusted115Poster('//img.115.com/cover.jpg'), 'https://img.115.com/cover.jpg');
  assert.equal(core.trusted115Poster('https://img.115cdn.com/a.jpg'), 'https://img.115cdn.com/a.jpg');
  for (const bad of [null, '', 'file:///c:/bad', 'javascript:alert(1)',
    'data:image/svg+xml;base64,xxx', 'https://not-115.com/a.jpg',
    'https://115.com.bad.site/thumb', 'http://thumb.115.com/a.jpg',
    'https://user:pass@115.com/cover', 'https://thumb.115.com:8443/a.jpg',
    'https://115.com.evil.org/a.jpg', 'https://example.org/a.jpg',
    'https://115.com/a'.padEnd(3000, 'x')]) {
    assert.equal(core.trusted115Poster(bad), null, 'untrusted source must not load: ' + String(bad).slice(0, 40));
  }
  const one = core.recordOf({
    fid: '8811', n: 'film.mkv', pc: 'A1234567', s: '1048576',
    v_img: 'https://thumb.115.com/film.jpg', thumb: 'https://evil.example/skip'
  }, '17');
  assert.equal(one.posterUrl, 'https://thumb.115.com/film.jpg');
  const two = core.recordOf({
    fid: '8812', n: 'film.mp4', thumb: 'https://115.com/thumb/image.png'
  }, '17');
  assert.equal(two.posterUrl, 'https://115.com/thumb/image.png');
  const bad = core.recordOf({ fid: '8813', n: 'film.ts', v_img: 'javascript:alert(1)' }, '17');
  assert.equal(bad.posterUrl, null);
});

test('v0.2.4 fallback poster labeling is deterministic and metadata-only', () => {
  const video = { id: '9001', name: 'season.01.mkv' };
  const a = core.videoPosterInfo(video);
  assert.deepEqual(a, core.videoPosterInfo(video));
  assert.equal(a.kind, 'MKV');
  assert.equal(a.image, null);
  assert.ok(a.hue >= 195 && a.hue < 330);
  assert.equal(core.videoPosterInfo({ id: '42', name: '1.ts' }).kind, 'TS');
  assert.equal(core.videoPosterInfo({ id: '42', name: '无后缀' }).kind, 'VIDEO');
  assert.match(source, /ui\.previewPoster\.replaceChildren\(makePoster\(record\)\)/);
  assert.match(source, /ui\.moonPeekPoster\.replaceChildren\(makePoster\(moon\.record\)\)/);
  assert.match(source, /const poster = coverImage\(node\.record\)/);
  assert.match(source, /MAX_POSTER_CACHE = 24/);
});


test('v0.2.5 HLS manifest is constrained to the 115 domain and valid pickcodes', () => {
  assert.equal(core.videoHlsManifestUrl({pickcode:'AbC012345'}),
    'https://115.com/api/video/m3u8/AbC012345.m3u8');
  for (const bad of [null, {}, {pickcode:''}, {pickcode:'https://evil.example/'},
    {pickcode:'../a'}, {pickcode:'a?x=y'}, {pickcode:'bad#frag'}]) {
    assert.equal(core.videoHlsManifestUrl(bad), null);
  }
});

test('v0.3.1 video satellite pages rotate through the bounded sample without overlap', () => {
  const folder = { sample: Array.from({ length: 16 }, (_, i) => ({ id: String(i), name: 'video-' + i })) };
  const first = core.orbitingVideoMoons(folder, 1000, 9, 0);
  const second = core.orbitingVideoMoons(folder, 1000, 9, 1);
  assert.equal(first.length, 9);
  assert.equal(second.length, 7);
  assert.equal(new Set([...first, ...second].map(x => x.record.id)).size, 16);
  assert.deepEqual(first.map(x => x.record.id), ['0','1','2','3','4','5','6','7','8']);
  assert.deepEqual(second.map(x => x.record.id), ['9','10','11','12','13','14','15']);
  assert.deepEqual(core.orbitingVideoMoons(folder, 1000, 9, 2), first);
});

test('v0.3.1 local search only finds known planets and scanned video samples', () => {
  const known = new Map([
    ['a', { id: 'a', name: 'Travel Galaxy', scanned: true, sample: [
      { id: 'v1', name: 'Summer Trip.mp4' }, { id: 'v2', name: 'Ocean.mov' }
    ] }],
    ['b', { id: 'b', name: 'Music World', scanned: false, sample: [
      { id: 'v3', name: 'Hidden Sample.mp4' }
    ] }]
  ]);
  const results = core.searchUniverse(known, 'summer');
  assert.equal(results.length, 1);
  assert.equal(results[0].type, 'video');
  assert.equal(results[0].id, 'v1');
  assert.equal(results[0].parentId, 'a');
  assert.equal(core.searchUniverse(known, 'music')[0].type, 'planet');
  assert.equal(core.searchUniverse(known, 'hidden').length, 0, 'unscanned folder samples are not searchable');
  assert.deepEqual(core.searchUniverse(known, ''), []);
  assert.equal(core.searchUniverse(known, 'summer', 1).length, 1);
});

test('v0.3.1 folder breadcrumbs return real ancestor paths and stop safely on cycles', () => {
  const nodes = new Map([
    ['0', { id: '0', parentId: null, name: '根目录' }],
    ['10', { id: '10', parentId: '0', name: '电影' }],
    ['20', { id: '20', parentId: '10', name: '科幻' }]
  ]);
  assert.deepEqual(core.folderPath(nodes, '20'), [
    { id: '0', name: '根目录' }, { id: '10', name: '电影' }, { id: '20', name: '科幻' }
  ]);
  assert.deepEqual(core.folderPath(nodes, '0'), [{ id: '0', name: '根目录' }]);
  assert.deepEqual(core.folderPath(nodes, 'missing'), []);
  nodes.get('0').parentId = '20';
  const cyclic = core.folderPath(nodes, '20');
  assert.equal(cyclic.length, 3);
  assert.deepEqual(new Set(cyclic.map(x => x.id)), new Set(['0', '10', '20']));
});

test('v0.3.1 search and satellite batch UI state are wired to real in-memory discoveries', () => {
  assert.match(source, /id="universe-search"/);
  assert.match(source, /仅搜索已发现星球和每个目录最多16条视频样本/);
  assert.match(source, /ui\.search\.addEventListener\('input', refreshSearchResults\)/);
  assert.match(source, /function refreshSearchResults\(/);
  assert.match(source, /ui\.moonShuffle\.addEventListener\('click'/);
  assert.match(source, /state\.moonPage = \(state\.moonPage \+ 1\) % pages/);
  assert.match(source, /orbitingVideoMoons\(selectedFolder, timestamp, VIDEO_MOON_LIMIT, state\.moonPage\)/);
  assert.match(source, /ui\.searchResults\.replaceChildren\(\)/);
  assert.match(source, /id="folder-breadcrumbs"/);
  assert.match(source, /function folderPath\(nodes, id\)/);
  assert.match(source, /ui\.breadcrumbs\.replaceChildren\(\)/);
  assert.match(source, /crumb\.addEventListener\('click', \(\) => selectPlanet\(item\.id, true\)\)/);
});

test('v0.3.4 planet favorites sanitize IDs, names, duplicates and bounded size', () => {
  const raw = [
    { id: '12', name: '  科幻   电影  ' }, { id: '12', name: '重复' },
    { id: '../13', name: '非法' }, null, { id: '14', name: '' }
  ];
  assert.deepEqual(core.normalizePlanetFavorites(raw), [
    { id: '12', name: '科幻 电影' }, { id: '14', name: '目录 14' }
  ]);
  const oversized = Array.from({ length: 40 }, (_, i) => ({ id: String(i + 1), name: '目录 ' + i }));
  assert.equal(core.normalizePlanetFavorites(oversized).length, core.MAX_PLANET_FAVORITES);
  assert.equal(core.FAVORITE_STORAGE_KEY, 'ramen-video-universe:planet-favorites:v1');
});

test('v0.3.4 planet favorites toggle by CID and keep the newest entries within the limit', () => {
  let favorites = core.togglePlanetFavorite([], { id: '100', name: '电影' });
  assert.deepEqual(favorites, [{ id: '100', name: '电影' }]);
  favorites = core.togglePlanetFavorite(favorites, { id: '100', name: '电影' });
  assert.deepEqual(favorites, []);
  favorites = [];
  for (let i = 1; i <= 30; i++) favorites = core.togglePlanetFavorite(favorites, { id: String(i), name: '目录 ' + i });
  assert.equal(favorites.length, 24);
  assert.equal(favorites[0].id, '7');
  assert.equal(favorites.at(-1).id, '30');
  assert.deepEqual(core.togglePlanetFavorite(favorites, { id: 'invalid', name: '不应保存' }), favorites);
});

test('v0.3.4 planet favorites use local storage defensively without account or network credentials', () => {
  const data = new Map();
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, value); }
  };
  const favorites = [{ id: '9', name: '纪录片' }, { id: '10', name: '旅行' }];
  assert.equal(core.writePlanetFavorites(storage, favorites), true);
  assert.deepEqual(core.readPlanetFavorites(storage), favorites);
  data.set(core.FAVORITE_STORAGE_KEY, '{broken');
  assert.deepEqual(core.readPlanetFavorites(storage), []);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(core.readPlanetFavorites(blocked), []);
  assert.equal(core.writePlanetFavorites(blocked, favorites), false);
  assert.doesNotMatch(source, /document\.cookie|GM_getValue|GM_setValue|unsafeWindow\.cookie/);
});

test('v0.3.4 favorite panel can save, remove and reopen real folders without modifying 115', () => {
  assert.match(source, /id="favorite-toggle"/);
  assert.match(source, /id="favorite-list"/);
  assert.match(source, /window\.localStorage/);
  assert.match(source, /function openFavoritePlanet\(/);
  assert.match(source, /clearUniverse\(favorite\.id, favorite\.name, 'real'\)/);
  assert.match(source, /ui\.favoriteToggle\.addEventListener\('click', toggleCurrentFavorite\)/);
  assert.match(source, /removePlanetFavorite\(favorite\.id\)/);
  assert.match(source, /仅保存在本机/);
});

test('v0.3.4 search and favorite CSS rules are closed independent selectors', () => {
  const searchRule = source.indexOf("'.search-results[hidden]{display:none!important}.search-result{");
  const searchBackground = source.indexOf("'background:#152847;border:1px solid #587eb244");
  const breadcrumbRule = source.indexOf("'.folder-breadcrumbs{");
  const favoriteRule = source.indexOf("'.favorite-heading{");
  assert.ok(searchRule >= 0 && searchBackground > searchRule && searchBackground < breadcrumbRule,
    'search-result styles must close before breadcrumb selectors begin');
  assert.ok(favoriteRule > breadcrumbRule, 'favorite selectors must remain top-level CSS rules');
  assert.match(source.slice(searchBackground, breadcrumbRule), /font-size:11px;}'/);
});

test('v0.2.9 HLS preview uses adaptive quality capped to the small preview viewport', () => {
  const config = core.motionPreviewHlsConfig();
  assert.equal(config.startLevel, -1, 'let HLS.js choose a rendition using measured bandwidth');
  assert.equal(config.capLevelToPlayerSize, true);
  assert.equal(config.ignoreDevicePixelRatio, true);
  assert.equal(config.maxBufferSize, 4 * 1024 * 1024);
  assert.equal(config.maxBufferLength, 3);
  assert.equal(config.maxMaxBufferLength, 6);
  assert.equal(config.backBufferLength, 0);
  assert.equal(config.manifestLoadingMaxRetry, 0);
  assert.equal(config.levelLoadingMaxRetry, 0);
  assert.equal(config.fragLoadingMaxRetry, 0);
  const xhr = { withCredentials: false };
  config.xhrSetup(xhr);
  assert.equal(xhr.withCredentials, true);
  assert.match(source, /Engine\.Events\.LEVEL_SWITCHED/);
  assert.match(source, /hoverMotion\.qualityLabel = height > 0 \? height \+ 'p' : '自动画质'/);
  assert.match(source, /真实视频短预览 · ' \+ hoverMotion\.qualityLabel/);
  assert.match(source, /const url = new URL\('https:\/\/115\.com\/'\)/);
  assert.match(source, /url\.searchParams\.set\('hls', '1'\)/);
});

test('v0.2.5 motion preview is opt-in, 115-only, and never runs in demo mode', () => {
  const record = {pickcode:'ABC01234'};
  assert.equal(core.canStartMotionPreview('real', true, 'https://115.com', record, false, true), true);
  assert.equal(core.canStartMotionPreview('real', true, 'https://115.com', record, true, false), true);
  for (const args of [
    ['demo', true, 'https://115.com', record, false, true],
    ['real', false, 'https://115.com', record, false, true],
    ['real', true, 'https://web.115.com', record, false, true],
    ['real', true, 'https://115.com', record, false, false],
    ['real', true, 'https://115.com', {}, false, true]
  ]) assert.equal(core.canStartMotionPreview(...args), false);
  assert.match(source, /const MOTION_HOVER_DELAY_MS = 700;/);
  assert.match(source, /const MOTION_PREVIEW_MS = 3000;/);
  assert.match(source, /stopMoonMotion\(/);
  assert.match(source, /manifestLoadingMaxRetry: 0/);
  assert.match(source, /@require\s+https:\/\/huntian0727\.github\.io\/userscript-hub\/vendor\/hls-1\.7\.4\.min\.js/);
  assert.doesNotMatch(source, /document\.cookie\s*=/);
});


test('v0.2.8 identifies expired login pages and classifies 115 connection failures', () => {
  assert.throws(() => core.parsePage('<!doctype html><html><body>login</body></html>', 0), /登录状态可能失效/);
  assert.equal(core.connectionStateForError(new Error('115返回了网页而不是目录数据，登录状态可能失效')), 'login');
  assert.equal(core.connectionStateForError(new Error('115登录状态失效或目录访问受限')), 'login');
  assert.equal(core.connectionStateForError(new Error('115 需要人机验证，请在网盘页面完成验证')), 'verify');
  assert.equal(core.connectionStateForError(new Error('115请求过于频繁')), 'limited');
  assert.equal(core.connectionStateForError(new Error('115目录请求超时')), 'error');
  assert.equal(core.connectionStateForError(new Error('网络连接失败')), 'error');
});

test('v0.2.8 connection diagnostics and progress are visible without reading credentials', () => {
  assert.match(source, /connectionStatus: 'idle'/);
  assert.match(source, /ui\.note\.dataset\.status = state\.mode === 'demo' \? 'demo' : state\.connectionStatus/);
  assert.match(source, /id="scan-progress"/);
  assert.match(source, /function refreshScanProgress\(/);
  assert.match(source, /登录后重新尝试/);
  assert.match(source, /验证后继续/);
  assert.match(source, /response\.status >= 300 && response\.status < 400/);
  assert.match(source, /115返回了网页而不是目录数据/);
  assert.doesNotMatch(source, /document\.cookie|GM_getValue|GM_setValue|unsafeWindow\.cookie/);
});

test('v0.2.6 HLS errors are grouped into actionable safe categories', () => {
  assert.match(core.previewFailureReason('manifestLoadError', 403), /权限/);
  assert.match(core.previewFailureReason('manifestLoadError', 401), /登录/);
  assert.match(core.previewFailureReason('manifestLoadError', 404), /转码/);
  assert.match(core.previewFailureReason('manifestLoadError', 429), /频繁/);
  assert.match(core.previewFailureReason('manifestLoadError', 503), /115视频服务/);
  assert.match(core.previewFailureReason('fragLoadTimeout'), /超时/);
  assert.match(core.previewFailureReason('notAllowedError'), /自动播放/);
  assert.match(core.previewFailureReason('mediaDecodeError'), /解码/);
  assert.match(core.previewFailureReason('manifestLoadError'), /网络或跨域/);
  assert.match(core.previewFailureReason('levelLoadError'), /网络或跨域/);
  assert.match(core.previewFailureReason('unknown'), /无法短预览/);
  const injected = 'https://example.net/secret?token=PrivateToken123';
  assert.doesNotMatch(core.previewFailureReason(injected), /PrivateToken123|example\.net/);
});

test('v0.2.6 retry flow and video resource limits stay opt-in and bounded', () => {
  assert.match(source, /ui\.motionRetry\.addEventListener\('click'/);
  assert.match(source, /hoverMotion\.failedIds\.clear\(\)/);
  assert.match(source, /function failMoonMotion\(/);
  assert.match(source, /const status = data\?\.response\?\.code \|\| data\?\.networkDetails\?\.status/);
  assert.match(source, /capLevelToPlayerSize: true/);
  assert.match(source, /maxBufferSize: 4 \* 1024 \* 1024/);
  assert.match(source, /if \(hoverMotion\.played\) return;/);
  assert.match(source, /document\.addEventListener\('visibilitychange'/);
  assert.match(source, /id="motion-diagnostics"/);
  assert.match(source, /id="retry-motion"/);
  assert.match(source, /MOTION_PREVIEW_MS = 3000/);
});
