import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { exportDocx, isEditable, parseDocx } from '../src/core';

const load = async () => new Uint8Array(await readFile(new URL('./test.docx', import.meta.url)));

test('parseDocx reads sections and fields', async () => {
  const doc = await parseDocx(await load());
  assert.ok(doc.sections.length > 0);
  assert.ok(doc.sections[0].blocks.length > 0);
  assert.ok(doc.fields.length > 0);
});

test('exportDocx writes a field value back to the file', async () => {
  const src = await load();
  const doc = await parseDocx(src);
  const field = doc.fields.find((f) => isEditable(f) && f.type === 'text');
  assert.ok(field);
  const out = await exportDocx(src, doc.fields, { [field.uid]: 'Test & <value> é' });
  const again = await parseDocx(out);
  assert.equal(again.fields.length, doc.fields.length);
  assert.equal(again.fields.find((f) => f.uid === field.uid)?.text, 'Test & <value> é');
});
