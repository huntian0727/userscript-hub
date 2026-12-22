const test = require('node:test');
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../userscripts/feishu-admin-favorites.user.js'), 'utf8');
const section = source.slice(
    source.indexOf('function installEmailLogPreview()'),
    source.indexOf('function installHitLogDecisionFilter()'),
);

test('Email log preview installs on the send and receive log page', () => {
    assert.match(source, /installEmailLogPreview\(\);/);
    assert.ok(section.includes("'/admin/email/tools/sendAndReceiveLog'"));
    assert.ok(section.includes('ud__drawer__root'));
    assert.ok(section.includes('ud__drawer__content__wrapper'));
});

test('Email log preview docks left and keeps recipient and status visible', () => {
    assert.ok(section.includes('left: 0 !important;'));
    assert.ok(section.includes('right: auto !important;'));
    assert.ok(section.includes('transform: translateX(0) !important;'));
    assert.ok(section.includes('width: min(680px, 56.7%) !important;'));
    assert.ok(section.includes('tr[${selectedRowAttr}] > td:nth-child(5)'));
    assert.ok(section.includes('tr[${selectedRowAttr}] > td:nth-child(6)'));
});

test('Email log preview expands key fields and collapses attachments and recipient details', () => {
    assert.ok(section.includes('toggle.click()'));
    assert.ok(section.includes('attachmentsRowAttr'));
    assert.ok(section.includes('ud__collapse-header'));
    assert.ok(section.includes('data-feishu-email-attachments-toggle'));
    assert.ok(section.includes('Show') && section.includes('Hide') && section.includes('attachments'));
});

test('Email log status filter dynamically observes real row statuses', () => {
    const statusSection = source.slice(
        source.indexOf('function installEmailLogStatusFilter()'),
        source.indexOf('function installHitLogDecisionFilter()'),
    );
    assert.match(source, /installEmailLogStatusFilter\(\);/);
    assert.ok(statusSection.includes("'/admin/email/tools/sendAndReceiveLog'"));
    assert.ok(statusSection.includes('data-feishu-email-status-row'));
    assert.ok(statusSection.includes('data-feishu-email-status-control'));
    assert.ok(statusSection.includes('feishu-email-status-menu'));
    assert.ok(statusSection.includes('All statuses') && statusSection.includes('全部状态'));
    assert.ok(statusSection.includes('const observed = new Set()'));
    assert.ok(statusSection.includes('return [...observed].map(text => ({ id: text, label: text }));'));
    assert.ok(!statusSection.includes('statusDefs'));
});

test('Email log status filter scans all pages and renders a virtual full-result list', () => {
    const statusSection = source.slice(
        source.indexOf('function installEmailLogStatusFilter()'),
        source.indexOf('function installHitLogDecisionFilter()'),
    );
    assert.ok(statusSection.includes('SCAN_PAGE_SIZE = 100'));
    assert.ok(statusSection.includes('SCAN_CONCURRENCY = 10'));
    assert.ok(statusSection.includes('SCAN_MAX_TOTAL = 10000'));
    assert.ok(statusSection.includes('/email/mail_log/search'));
    assert.ok(statusSection.includes('get_detail'));
    assert.ok(statusSection.includes('data-feishu-email-bulk-panel'));
    assert.ok(statusSection.includes('data-feishu-email-bulk-native-hidden'));
    assert.ok(statusSection.includes('data-feishu-bulk-body'));
    assert.ok(statusSection.includes('renderBulkWindow'));
    assert.ok(statusSection.includes('bulkCache'));
    assert.ok(statusSection.includes('Math.min(SCAN_PAGE_SIZE, current.total - offset)'));
    assert.ok(statusSection.includes('resetBulk'));
    assert.ok(statusSection.includes('Reset|重置'));
    assert.ok(statusSection.includes('rowRecords.get(rowElement)'));
    assert.ok(!statusSection.includes('pendingDetailRow'));
    assert.ok(!statusSection.includes('nativeRowDepsKey'));
    assert.ok(statusSection.includes('activeDetailXhr !== xhr'));
});

test('Filtered preview rejects mismatched email identities even with identical subjects', () => {
    const matches = new Function(section.slice(section.indexOf('function detailMatches('),
        section.indexOf('function closeBulkDetail(')) + 'return detailMatches;')();
    const row = { messageID: 'm1', sender: 'a', recipient: 'b', subject: 'same' };
    assert.equal(matches(row, { ...row, createdTimeStamp: 9 }), true);
    for (const key of Object.keys(row)) assert.equal(matches(row, { ...row, [key]: 'different' }), false);
    assert.equal(matches({ ...row, messageID: '' }, { ...row, messageID: '' }), false);
});
