import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const read = p => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const status = read('release-status.json');
const { version } = read('package.json');
const allowed = ['owner_approval', 'distribution_license', 'corresponding_source'];
const verified = id => status.requirements?.some(r => r.id === id && r.verified === true && typeof r.evidence === 'string' && r.evidence.trim());
if (version !== '5.20.0' || status.version !== version || status.release?.approved !== true || status.release?.tag !== 'v5.20.0' || !allowed.every(verified)) {
  throw new Error('Public v5.20.0 release not approved');
}
// Publication is limited to the exact production HTML approved by the owner.
const expected = '4afac41f032bc9d7e4a2f7890556692f27f97b276d49efc4f06cb015ca8be10a';
const actual = createHash('sha256').update(readFileSync(new URL('../dist/sortownik.html', import.meta.url))).digest('hex');
if (actual !== expected) throw new Error('Production HTML differs from owner-approved RC2');
console.log('Public v5.20.0 release approved; production SHA-256 verified. Pages gate is separate.');
