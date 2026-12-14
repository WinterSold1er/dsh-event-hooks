import test from 'node:test'
import assert from 'node:assert/strict'
import { clip } from '../lib/text.js'

test('clip collapses whitespace and truncates with an ellipsis', () => {
  assert.equal(clip('  a\n\n b  '), 'a b')
  const clipped = clip('x'.repeat(50), 10)
  assert.equal(clipped.length, 10)
  assert.ok(clipped.endsWith('…'))
})

test('clip passes short text through unchanged', () => {
  assert.equal(clip('hello world'), 'hello world')
  assert.equal(clip(''), '')
  assert.equal(clip(undefined), '')
})