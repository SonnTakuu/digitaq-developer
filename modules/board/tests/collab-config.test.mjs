import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCollabConfig } from '../server/collab/config.mjs';

test('collab configuration is off by default and validates enabled prerequisites and bounds', () => {
  assert.equal(typeof parseCollabConfig, 'function');
  assert.equal(parseCollabConfig({}).enabled, false);
  assert.throws(() => parseCollabConfig({ NWEB_COLLAB: 'on' }));
  assert.throws(() => parseCollabConfig({ NWEB_COLLAB: 'on', NWEB_PM_AGENT: 'pm', NWEB_COLLAB_OWNER: '0' }));
  const config = parseCollabConfig({ NWEB_COLLAB: 'on', NWEB_PM_AGENT: 'pm', NWEB_COLLAB_OWNER: '1' });
  assert.deepEqual(
    { enabled: config.enabled, ownerId: config.ownerId, intake: config.intake, leaseSec: config.leaseSec },
    { enabled: true, ownerId: 1, intake: 'inbox', leaseSec: 600 },
  );
  assert.equal(Object.hasOwn(config, 'undoSec'), false);
  assert.equal(config.pushMergeSec, 60);
  assert.deepEqual(config.digestProjects, []);
  assert.deepEqual(parseCollabConfig({ NWEB_COLLAB_DIGEST_PROJECTS: ' beta:贝塔 , alpha:阿尔法:示例 ' }).digestProjects,
    [['beta', '贝塔'], ['alpha', '阿尔法:示例']]);
  for (const value of ['alpha', 'alpha:', ':Alpha', 'Bad:Alpha', 'alpha:A,alpha:B']) {
    assert.throws(() => parseCollabConfig({ NWEB_COLLAB_DIGEST_PROJECTS: value }));
  }
  assert.equal(parseCollabConfig({ NWEB_COLLAB_PUSH_MERGE_SEC: '1' }).pushMergeSec, 1);
  assert.equal(parseCollabConfig({ NWEB_COLLAB_PUSH_MERGE_SEC: '300' }).pushMergeSec, 300);
  for (const value of ['0', '301', '1.5']) {
    assert.throws(() => parseCollabConfig({ NWEB_COLLAB_PUSH_MERGE_SEC: value }));
  }
  assert.throws(() => parseCollabConfig({ NWEB_COLLAB_LEASE_SEC: '59' }));
  assert.throws(() => parseCollabConfig({ NWEB_COLLAB_INTAKE: 'other' }));
});

