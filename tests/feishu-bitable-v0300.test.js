'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'registry.json'), 'utf8'));
const { withUpdateUrls } = require('../scripts/build-pages.js');

test('v0.30.0 update/install endpoints point to internal relay, publish stays on github', () => {
    const item = registry.scripts.find(x => x.id === 'feishu-bitable-enhance');
    assert.ok(item, 'registry item exists');
    assert.equal(item.endpointBaseUrl, 'http://10.11.0.40:8123');

    assert.match(source, /^\/\/ @connect\s+10\.11\.0\.40$/m);
    assert.match(source, /SCRIPT_META_URL = `http:\/\/10\.11\.0\.40:8123\/userscripts\/\$\{SCRIPT_ID\}\.meta\.js`;/);
    assert.match(source, /SCRIPT_DOWNLOAD_URL = `http:\/\/10\.11\.0\.40:8123\/userscripts\/\$\{SCRIPT_ID\}\.user\.js`;/);
    assert.match(source, /helpLink\.href = 'https:\/\/baili-pharm\.feishu\.cn\/docx\/[A-Za-z0-9]+';/);
    assert.doesNotMatch(source, /huntian0727\.github\.io/);

    const github = 'https://huntian0727.github.io/userscript-hub';
    const served = withUpdateUrls(source, 'feishu-bitable-enhance', github, 'http://10.11.0.40:8123');
    assert.equal(served.updateUrl, 'http://10.11.0.40:8123/userscripts/feishu-bitable-enhance.meta.js');
    assert.equal(served.downloadUrl, 'http://10.11.0.40:8123/userscripts/feishu-bitable-enhance.user.js');
});