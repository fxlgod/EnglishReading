import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { test } from 'node:test';
import { loadSources } from '../../tools/content/sources.mjs';
import { compile, inspectArticle } from '../../tools/content/compile.mjs';
import { createContentLoader } from '../../src/core/content/load.ts';
import { matchingPhrases, words } from '../../src/core/content/words.ts';

const fixture = JSON.parse(await readFile('examples/article.example.json', 'utf8'));
const digest = raw => createHash('sha256').update(raw).digest('hex');
const sentence = article => article.paragraphs[0].sentences[0];

async function workspace(t) {
  await mkdir('.cache', { recursive: true });
  const dir = await mkdtemp(resolve('.cache', 'content-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function synthetic() {
  const article = structuredClone(fixture);
  article.id = 'test-synthetic';
  article.status = 'approved';
  const scores = Object.fromEntries(['engagement', 'naturalness', 'distinctiveness', 'value'].map(
    key => [key, { score: 4, reason: 'Synthetic test input only.' }],
  ));
  article.review = { producer_id: 'test-producer', independent_reviewer_id: 'test-reviewer',
    producer_scores: scores, independent_scores: structuredClone(scores), result: 'pass',
    evidence_ref: 'content/rights/test-evidence.json', level_reason: 'Synthetic test input only.' };
  return article;
}

async function save(dir, article, name = 'input.json') {
  const raw = JSON.stringify(article);
  const file = join(dir, name);
  await writeFile(file, raw);
  const report = { id: article.id, revision: article.revision, source_sha256: 'a'.repeat(64),
    summary_sha256: digest(article.reading_summary_zh), decision: 'pass', reviewed_full_source: true, findings: [] };
  await writeFile(join(dir, article.review.evidence_ref.split('/').at(-1)), JSON.stringify({
    id: article.id, revision: article.revision, sha256: digest(raw),
    admitted_at: article.admitted_at, featured: article.featured,
    producer_id: article.review.producer_id, independent_reviewer_id: article.review.independent_reviewer_id,
    reading_summary_review: { article_id: article.id, revision: article.revision, source_revision: article.revision,
      source_sha256: report.source_sha256, article_sha256: digest(raw),
      summary_sha256: report.summary_sha256, producer_id: 'summary-producer',
      independent_reviewer_id: 'summary-reviewer', decision: 'pass', reviewed_full_source: true,
      report, report_sha256: digest(JSON.stringify(report) + '\n') },
  }));
  return file;
}

test('UTF-16 locations, initials, punctuation and overlapping phrases', async () => {
  const article = structuredClone(fixture);
  const s = sentence(article);
  s.text = '📘 “Dr. Lee can’t re-read U.S. signs”—27 times.';
  assert.deepEqual(words(s.text).map(x => x.surface), ['Dr.', 'Lee', 'can’t', 're-read', 'U.S.', 'signs', 'times']);
  assert.equal(words(s.text)[0].start, 4);
  s.tokens = words(s.text).map(span => ({ ...span, lemma: span.surface, pos: 'test', gloss_zh: '示例' }));
  const [first, second, third] = s.tokens;
  s.phrases = [[second, third], [first, second], [first, third]].map(([a, b]) =>
    ({ start: a.start, end: b.end, surface: s.text.slice(a.start, b.end), gloss_zh: '示例' }));
  assert.deepEqual(matchingPhrases(s.phrases, second), [s.phrases[2], s.phrases[0], s.phrases[1]]);
  assert.deepEqual(matchingPhrases([{ start: 2, end: 7 }, { start: 1, end: 6 }], { start: 3, end: 4 }),
    [{ start: 1, end: 6 }, { start: 2, end: 7 }]);
  await inspectArticle(JSON.stringify(article), 'fixture');
});

for (const [label, change, error] of [
  ['wrong UTF-16 offset', a => sentence(a).tokens[0].start++, /offsets/],
  ['missing word', a => sentence(a).tokens.pop(), /coverage/],
  ['misaligned phrase', a => sentence(a).phrases.push({ start: 1, end: 3, surface: 'ia', gloss_zh: '示例' }), /phrase span/],
  ['blank translation', a => { sentence(a).translation_zh = ' '; }, /blank/],
  ['missing gloss', a => { delete sentence(a).tokens[0].gloss_zh; }, /gloss_zh/],
  ['unsafe URL', a => { a.rights.source_url = 'javascript:alert(1)'; }, /unsafe/],
  ['invalid date', a => { a.rights.review_date = '2026-02-30'; }, /date/],
]) {
  test(`rejects ${label}`, async () => {
    const article = structuredClone(fixture);
    change(article);
    await assert.rejects(inspectArticle(JSON.stringify(article), 'fixture'), error);
  });
}

for (const status of ['fixture', 'staging', 'rejected', 'withdrawn']) {
  test(`release rejects ${status}`, async () => {
    await assert.rejects(inspectArticle(JSON.stringify({ ...fixture, status }), 'release'), /invalid status/);
  });
}

for (const role of ['producer_scores', 'independent_scores']) {
  test(`release rejects missing ${role}`, async () => {
    const article = synthetic();
    delete article.review[role];
    await assert.rejects(inspectArticle(JSON.stringify(article), 'release'), /required/);
  });
  for (const dimension of ['engagement', 'naturalness', 'distinctiveness', 'value']) {
    test(`release rejects ${role}.${dimension} below four`, async () => {
      const article = synthetic();
      article.review[role][dimension].score = 3;
      await assert.rejects(inspectArticle(JSON.stringify(article), 'release'), />= 4/);
    });
  }
}

test('release rejects self-review, missing evidence and revised bytes', async t => {
  const dir = await workspace(t);
  const article = synthetic();
  const raw = JSON.stringify(article);
  await assert.rejects(inspectArticle(raw, 'release', dir), /ENOENT/);
  await save(dir, article);
  await assert.rejects(inspectArticle(raw + '\n', 'release', dir), /does not match/);
  article.review.independent_reviewer_id = article.review.producer_id;
  await assert.rejects(inspectArticle(JSON.stringify(article), 'release', dir), /independent/);
});

test('fixture output is separate and reproducible', async t => {
  const dir = await workspace(t);
  const options = { mode: 'fixture', files: ['examples/article.example.json'], output: join(dir, 'fixture') };
  await compile(options);
  const manifest = await readFile(join(options.output, 'manifest.json'), 'utf8');
  assert.match(manifest, /fixture-/);
  await compile(options);
  assert.equal(await readFile(join(options.output, 'manifest.json'), 'utf8'), manifest);
});

test('release output is reproducible, strips private data and rejects duplicate IDs and chapter gaps', async t => {
  const dir = await workspace(t);
  const article = synthetic();
  const second = structuredClone(article);
  second.id = 'test-second';
  for (const [item, chapter] of [[article, 1], [second, 2]]) {
    item.series = { id: 'test-series', chapter };
    item.source_type = 'original_serial';
    item.review.evidence_ref = `content/rights/${item.id}.json`;
  }
  const firstFile = await save(dir, article);
  const secondFile = await save(dir, second, 'chapter2.json');
  const output = join(dir, 'out');
  const seriesFile = join(dir, 'test-series.json');
  await writeFile(seriesFile, JSON.stringify({schema_version:2,id:'test-series',title:'A Small Morning',synopsis_zh:'走进米娅的早晨。'}));
  const options = { mode: 'release', files: [firstFile, secondFile], reviews: dir, output, seriesFiles: [seriesFile] };
  await compile(options);
  const snapshot = async () => Promise.all(['manifest.json', 'series.json', 'attributions.json',
    'articles/test-synthetic.1.json', 'articles/test-second.1.json'].map(path => readFile(join(output, path), 'utf8')));
  const original = await snapshot();
  await compile({ ...options, files: [secondFile, firstFile] });
  assert.deepEqual(await snapshot(), original);
  assert.doesNotMatch(original.join(''), /evidence_ref|test-producer|test-reviewer|territory_review/);
  assert.doesNotMatch(original[0], /paragraphs|translation_zh|gloss_zh/);
  assert.deepEqual(JSON.parse(original[1]).series[0].chapters.map(chapter => chapter.chapter), [1, 2]);
  await assert.rejects(compile({ ...options, files: [firstFile, firstFile] }), /duplicate article ID/);
  await assert.rejects(compile({ ...options, files: [secondFile] }), /missing or duplicate chapter/);
  assert.deepEqual(await snapshot(), original);
});

test('HTTP loader supports a project subpath, defers body requests and rejects bad responses', async t => {
  const dir = await workspace(t);
  const file = await save(dir, synthetic());
  await compile({ mode: 'release', files: [file], reviews: dir, output: join(dir, 'out') });
  const paths = [];
  let responseMode = 'normal';
  const server = createServer(async (req, res) => {
    paths.push(req.url);
    if (responseMode === 'missing') { res.writeHead(404).end(); return; }
    const path = req.url.replace('/EnglishReading/content/', '');
    const raw = await readFile(join(dir, 'out', path), 'utf8');
    res.end(responseMode === 'corrupt' ? raw + ' ' : raw);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const loader = createContentLoader(new URL(`http://127.0.0.1:${server.address().port}/EnglishReading/content/`));
  const { articles: [entry] } = await loader.loadManifest();
  assert.deepEqual(paths, ['/EnglishReading/content/manifest.json']);
  const article = await loader.loadArticle(entry);
  assert.equal(sentence(article).translation_zh, sentence(fixture).translation_zh);
  assert.equal(paths[1], '/EnglishReading/content/articles/test-synthetic.1.json');
  await assert.rejects(loader.loadArticle({ ...entry, path: '../wrong.json' }), /invalid article reference/i);
  responseMode = 'corrupt';
  await assert.rejects(loader.loadArticle(entry), /integrity/);
  responseMode = 'missing';
  await assert.rejects(loader.loadArticle(entry), /404/);
});


for (const [field, invalid] of [
  ['summary_zh', [undefined, ' ', '字'.repeat(241), '两行\n正文']],
  ['featured', [undefined, 'true', 1]],
  ['admitted_at', [undefined, '2026-02-30T00:00:00Z', '2026-11-18T00:00:00+00:00']],
]) {
  test('rejects missing or invalid ' + field, async () => {
    for (const value of invalid) {
      await assert.rejects(inspectArticle(JSON.stringify({...fixture,[field]:value}), 'fixture'), new RegExp(field + '|blank'));
    }
  });
}

test('admission and featured must match editorial evidence for approved data', async t => {
  const dir = await workspace(t);
  const article = synthetic();
  const file = await save(dir, article);
  const path = join(dir, 'test-evidence.json');
  const evidence = JSON.parse(await readFile(path,'utf8'));
  for (const wrong of [{admitted_at:'2026-11-17T00:00:00Z'}, {featured:!article.featured}]) {
    await writeFile(path, JSON.stringify({...evidence,...wrong}));
    await assert.rejects(inspectArticle(await readFile(file), 'release', dir), /review evidence does not match/);
  }
});

test('serial compilation rejects missing, malformed and duplicate metadata', async t => {
  const dir = await workspace(t);
  const article = synthetic();
  article.source_type = 'original_serial';
  article.series = {id:'test-series',chapter:1};
  const file = await save(dir, article);
  const options = {mode:'release',files:[file],reviews:dir};
  await assert.rejects(compile(options), /missing series definition/);
  const seriesPath = join(dir,'series.json');
  const valid = {schema_version:2,id:'test-series',title:'The Small Morning',synopsis_zh:'米娅从一扇窗看见平常生活中容易忽略的细节。'};
  for (const wrong of [{title:undefined},{title:'test-series'},{synopsis_zh:' '},{synopsis_zh:'字'.repeat(601)}]) {
    await writeFile(seriesPath,JSON.stringify({...valid,...wrong}));
    await assert.rejects(compile({...options,seriesFiles:[seriesPath]}),/required|title|synopsis/);
  }
  await writeFile(seriesPath,JSON.stringify(valid));
  await assert.rejects(compile({...options,seriesFiles:[seriesPath,seriesPath]}),/duplicate series ID/);
});


test('release requires a verified external source and publishes only safe attribution metadata', async t => {
  const dir = await workspace(t);
  const sources = await loadSources();
  const row = sources.get('doi-10-3389-frym-2021-752743');
  const article = synthetic();
  article.source_type = 'licensed_adaptation';
  article.rights = {kind:row.license.kind, author:row.author, source_url:row.source_url,
    license_url:row.license.url, original_work_id:row.original_work_id, review_date:row.review.checked_on,
    evidence_ref:`content/rights/sources.json#${row.source_id}`, territory_review:'Synthetic pipeline test only.',
    modifications:'Synthetic pipeline test only; no externally sourced text included.'};
  const first = await save(dir,article);
  await assert.rejects(compile({mode:'release',files:[first],reviews:dir}), /no approved source/);
  const output = join(dir,'output');
  assert.equal(await compile({mode:'release',files:[first],reviews:dir,sources,output}),1);
  const { articles:[credit] } = JSON.parse(await readFile(join(output,'attributions.json'),'utf8'));
  assert.equal(credit.original_title,row.title);
  assert.equal(credit.attribution_notice,row.attribution.notice);
  assert.equal(credit.license_url,row.license.url);
  for (const field of ['evidence_ref','territory_review','review_date','original_work_id','evidence_urls']) {
    assert.equal(Object.hasOwn(credit,field),false);
  }
  const second = await save(dir,{...article,id:'test-external-copy', review:{...article.review,evidence_ref:'content/rights/test-copy.json'}},'second.json');
  await assert.rejects(compile({mode:'release',files:[first,second],reviews:dir,sources,output}), /duplicate external original work/);
  assert.equal(JSON.parse(await readFile(join(output,'attributions.json'),'utf8')).articles.length,1);
});
