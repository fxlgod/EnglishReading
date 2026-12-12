import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inspectArticle } from '../../tools/content/compile.mjs';

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const placeholder = /(?:TODO|TBD|PLACEHOLDER|待补充|待填写|占位符|梗概待审核|未完成)/iu;

test('new article admission rejects missing, placeholder and empty reading summaries', async () => {
  const example = await readJson('examples/article.example.json');
  const missing = structuredClone(example);
  delete missing.reading_summary_zh;
  await assert.rejects(inspectArticle(JSON.stringify(missing), 'staging'), /reading_summary_zh/);
  for (const value of ['', '   ', 'TODO: add a summary', '梗概待审核']) {
    await assert.rejects(inspectArticle(JSON.stringify({...example, reading_summary_zh:value}), 'staging'), /reading_summary_zh/);
  }
});

test('all formal release articles carry a bound Chinese reading summary for every level', async () => {
  const manifest = await readJson('release-content/manifest.json');
  assert.equal(manifest.articles.length, 200);
  const ids = new Set();
  const levels = {};
  for (const entry of manifest.articles) {
    assert(!ids.has(entry.id), `duplicate article ID: ${entry.id}`);
    ids.add(entry.id);
    const bytes = await readFile(`release-content/${entry.path}`);
    assert.equal(hash(bytes), entry.sha256, `article hash mismatch: ${entry.id}`);
    const article = JSON.parse(bytes);
    assert.equal(article.id, entry.id, `wrong article binding: ${entry.id}`);
    assert.equal(article.revision, entry.revision, `wrong article revision: ${entry.id}`);
    assert.equal(typeof article.reading_summary_zh, 'string', `missing summary: ${entry.id}`);
    assert(article.reading_summary_zh.trim().length > 0, `empty summary: ${entry.id}`);
    assert(!placeholder.test(article.reading_summary_zh), `placeholder summary: ${entry.id}`);
    assert(/[\u3400-\u9fff]/u.test(article.reading_summary_zh), `summary has no Chinese text: ${entry.id}`);
    assert(!Object.hasOwn(entry, 'reading_summary_zh'), `summary leaked into library listing: ${entry.id}`);
    levels[entry.level] = (levels[entry.level] ?? 0) + 1;
  }
  assert.deepEqual(levels, {A1:20,A2:40,B1:70,B2:50,C1:16,C2:4});
  assert.equal(ids.size, manifest.articles.length);
});
