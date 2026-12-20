'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');

test('v0.24.2 removes forced-reinstall message and keeps update check passive', () => {
    assert.doesNotMatch(source, /当前已是最新版 v\$\{LOCAL_VERSION\}（8 秒内再次点击可强制重装）/);
    assert.doesNotMatch(source, /forceReinstallUntil/);
    assert.doesNotMatch(source, /8 秒内再次点击/);
    assert.match(source, /if \(!auto && result\.status === 'latest'\) \{\s*finishUpdateCheck\(result, ''\);\s*return;\s*\}/);
    assert.match(source, /finishUpdateCheck\(result, message\) \{[\s\S]*?setStatus\(message \|\| ''\);/);
    assert.match(source, /updateBtn\.addEventListener\('click', \(\) => \{\s*performUpdateCheck\(\{ auto: false \}\);\s*\}\);/);
});
