const test = require('node:test');
const assert = require('node:assert/strict');
const source = require('node:fs').readFileSync(require.resolve('../userscripts/feishu-admin-favorites.user.js'), 'utf8');
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const load = new Function('location', 'document', [
    section('const doubaoAdmin =', 'if (!adminPath(location.href)'),
    section('function favoriteAddress(', 'const host = document.createElement'),
    section('function configuration(', 'function applyBackup('),
    "const backupFormat = 'feishu-admin-favorites';",
    'return { adminPath, favoriteAddress, parseBackup, sameSiteEndpoint };',
].join('\n'));
const sites = ['https://baili-pharm.feishu.cn', 'https://admin.doubao.com'];
for (const origin of sites) {
    test('Shared admin routes and backup on ' + origin, () => {
        const { adminPath, favoriteAddress, parseBackup, sameSiteEndpoint } = load({ origin }, { baseURI: origin + '/' });
        const path = '/admin/aibilling/quota-manage?tab=member#detail';
        const endpoint = '/suite/admin/cond_access/query_policy_log';
        for (const site of sites) {
            assert.equal(new URL(favoriteAddress(site + path), origin).href, origin + path);
            assert.equal(sameSiteEndpoint(site + endpoint + '?page=2', endpoint), site === origin);
        }
        assert.ok(sameSiteEndpoint(endpoint, endpoint));
        assert.equal(sameSiteEndpoint('/other?next=' + endpoint, endpoint), false);
        assert.equal(adminPath(sites[1] + '/accounts/page/login/'), null);
        assert.equal(adminPath(sites[1] + '/'), sites[1] + '/');
        assert.equal(favoriteAddress('https://example.org/admin/x'), 'https://example.org/admin/x');
        assert.equal(favoriteAddress('https://u:p@admin.doubao.com/admin/x'), null);
        const backup = { format: 'feishu-admin-favorites', version: 1, position: null,
            favorites: sites.map(site => ({ name: site, path: site + path })),
            hiddenMenus: sites.map(site => 'url:' + site + path) };
        const result = parseBackup(JSON.stringify(backup));
        assert.deepEqual(result.favorites, [{ name: sites[0], path }]);
        assert.deepEqual(result.hiddenMenus, ['url:' + path]);
        backup.favorites.push({ name: 'bad', path: 'javascript:void(0)' });
        assert.throws(() => parseBackup(JSON.stringify(backup)));
    });
}
