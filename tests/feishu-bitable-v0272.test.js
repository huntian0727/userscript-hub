'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const userscriptPath = require.resolve('../userscripts/feishu-bitable-enhance.user.js');
const source = fs.readFileSync(userscriptPath, 'utf8');
const helpers = require(userscriptPath);

test('v0.27.2 hides redundant inline cards for marks, color marks, and view settings on personal tab', () => {
    assert.doesNotMatch(source, /mTitle\.textContent = `📌 我的标记/);
    assert.doesNotMatch(source, /titleEl\.textContent = `🎨 颜色标记/);
    assert.doesNotMatch(source, /wsTitle\.textContent = `🎛 视图设置/);
    // Toolbar 视图设置 quick panel remains wired live.
    assert.match(source, /workStateUIHandles = \{ render: \(\) => workStateQuickHandles\?\.render\?\.\(\) \};/);
});

test('v0.27.2 makes config backup always-on built-in without switch and full 15-category default', () => {
    assert.match(source, /if \(item\.key !== 'configBackup'\) \{\s*list\.append\(createFeatureButton\(item\)\);/);
    assert.match(source, /backupCardUIHandles = \{ render: \(\) => \{ card\.hidden = false; \} \};/);
    assert.doesNotMatch(source, /if \(!settings\.configBackup\) return;/);
    assert.doesNotMatch(source, /if \(!settings\.configBackup\) closeConfigBackupImportModal\(\);/);
    assert.equal(helpers.BACKUP_STORAGE_KEYS.length, 16);
    const keys = new Set(helpers.BACKUP_STORAGE_KEYS.map(k => k.key));
    for (const reqKey of [
        'fbe_settings_v1',
        'fbe_launcher_position_v2',
        'fbe_plugin_favorites_v1',
        'fbe_filter_snapshots_v1',
        'fbe_filter_cache_v1',
        'fbe_filter_hide_hidden_fields_v1',
        'fbe_record_marks_v1',
        'fbe_cell_color_marks_v1',
        'fbe_work_state_snapshots_v1',
        'fbe_schema_snapshots_v1',
        'fbe_group_collapse_v1',
    ]) {
        assert.ok(keys.has(reqKey), `missing backup key ${reqKey}`);
    }
});
