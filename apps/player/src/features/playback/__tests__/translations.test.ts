import assert from 'node:assert/strict';
import { test } from 'node:test';
import en from '../../../locales/en.json';
import es from '../../../locales/es.json';
import pt from '../../../locales/pt-BR.json';

test('all locale keys are alphabetical and placeholders match English', () => {
  const keys = Object.keys(en) as (keyof typeof en)[];
  for (const catalog of [en, es, pt]) {
    assert.deepEqual(Object.keys(catalog), [...keys].sort());
    for (const key of keys) {
      const placeholders = (value: string) => [...value.matchAll(/\{\{(\w+)\}\}/g)].map(x => x[1]).sort();
      assert.deepEqual(placeholders(catalog[key]), placeholders(en[key]), key);
    }
  }
});
