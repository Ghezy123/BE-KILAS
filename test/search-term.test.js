const { test } = require('node:test');
const assert = require('node:assert/strict');

const { escapeLike } = require('../src/utils/searchTerm');

test('FR-B3/FR-B4: karakter wildcard LIKE dicari sebagai karakter biasa', () => {
  assert.equal(escapeLike('_'), '\\_');
  assert.equal(escapeLike('%'), '\\%');
  assert.equal(escapeLike('fadhil_r'), 'fadhil\\_r');
  assert.equal(escapeLike('50% diskon'), '50\\% diskon');
  assert.equal(escapeLike('a\\b'), 'a\\\\b');
  assert.equal(escapeLike('gedung gkb'), 'gedung gkb');
});
