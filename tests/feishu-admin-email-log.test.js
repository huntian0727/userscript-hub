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
