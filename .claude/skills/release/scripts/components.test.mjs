import assert from 'node:assert/strict';
import test from 'node:test';
import { offendingCliDependency } from './components.mjs';

test('CLI verify package check allows only the pinned lock runtime dependency', () => {
  assert.equal(offendingCliDependency({ '@deepseek-ai/node-addon-system': '0.1.2' }), null);
  assert.equal(
    offendingCliDependency({ '@deepseek-ai/node-addon-system': '^0.1.2' }),
    '@deepseek-ai/node-addon-system',
  );
  assert.equal(offendingCliDependency({}), '@deepseek-ai/node-addon-system');
  assert.equal(offendingCliDependency({ lodash: '4.0.0' }), '@deepseek-ai/node-addon-system');
  assert.equal(offendingCliDependency({ '@deepseek-ai/node-addon-system': '0.1.2', lodash: '4.0.0' }), 'lodash');
});
