import { expect, test } from '@playwright/test';
import { words } from '../../src/core/content/words.ts';
import { exactGrammarPolicy } from '../../src/core/extensions/grammar-policy.ts';
import { encode, sha256 } from '../../tools/content/catalog.mjs';

const files = new Map();
const exerciseId = 'ge-rule-fixture';
const text = 'By the time we arrived, most of the packets had gone.';
const answer = 'had gone';
const start = text.indexOf(answer);
const explanation = 'were gone 是自然英语，表示当时已经不在的状态。were 在这里是系动词，超出本题允许补入的成分。';
const base = { schema_version: 1, revision: 1 };
function save(document) {
  const { kind, id, revision } = document;
  const path = `${kind}/${id}.${revision}.json`;
  const bytes = encode(document);
  files.set(path, bytes);
  return { kind, id, revision, path, sha256: sha256(bytes) };
}
const passage = save({
  ...base, kind: 'passage', id: 'gp-rule-fixture', exercise_id: exerciseId,
  paragraphs: [{ sentences: [{
    id: 's1', text, separator_after: '', translation_zh: '我们到时，大多数纸袋已经不在了。',
    tokens: words(text).map(token => ({ ...token, lemma: token.surface.toLowerCase(), pos: '测试词性', gloss_zh: '测试释义' })),
    phrases: [],
  }] }],
});
const key = save({
  ...base, kind: 'key', id: 'gk-rule-fixture', exercise_id: exerciseId, exercise_revision: 1, passage_sha256: passage.sha256,
  answers: [{ blank_id: 'b1', canonical_answer: answer, accepted_variants: [], explanation_zh: explanation, knowledge_tags: ['过去完成时'] }],
});
const exercise = save({
  ...base, kind: 'exercise', id: exerciseId, title: '填写规则验证', difficulty: '测试', knowledge_tags: ['过去完成时'],
  score_policy_id: exactGrammarPolicy.id, passage_ref: passage, key_ref: key,
  blanks: [{ id: 'b1', order: 1, sentence_id: 's1', start, end: start + answer.length, cue: 'go', points: 1 }],
  rights: { kind: 'project_original', attribution: '测试夹具' },
});
const withdrawn = encode({ schema_version: 1, ids: [] });
files.set('withdrawn.json', withdrawn);
const manifest = { schema_version: 1, section: 'grammar', entries: [exercise, key, passage], counts: { exercises: 1 }, withdrawn_sha256: sha256(withdrawn) };
files.set('manifest.json', encode({ ...manifest, content_version: sha256(encode(manifest)) }));

for (const { name, viewport, input, point } of [
  { name: 'desktop', viewport: { width: 1280, height: 900 }, input: answer, point: 1 },
  { name: 'mobile', viewport: { width: 360, height: 800 }, input: 'were gone', point: 0 },
]) {
  test(`production grammar route shows the exact-v1 rules before answering on ${name}`, async ({ page }) => {
    const requests = [];
    await page.setViewportSize(viewport);
    await page.route('**/content/extensions/grammar/**', async route => {
      const name = new URL(route.request().url()).pathname.split('/content/extensions/grammar/')[1];
      requests.push(name);
      const body = files.get(name);
      await route.fulfill(body ? { contentType: 'application/json', body } : { status: 404 });
    });
    await page.goto('/#/grammar/' + exerciseId);
    const rules = page.getByRole('region', { name: '作答规则' });
    const blank = page.getByRole('textbox', { name: /^第 1 空/ });
    const submit = page.getByRole('button', { name: '交卷' });
    await expect(rules).toBeVisible();
    await expect(rules.getByText(exactGrammarPolicy.instructions, { exact: false })).toBeVisible();
    await expect(blank).toHaveAccessibleDescription(exactGrammarPolicy.instructions + ' ' + exactGrammarPolicy.matching);
    await expect(submit).toHaveAccessibleDescription(exactGrammarPolicy.instructions + ' ' + exactGrammarPolicy.matching);
    await expect(page.getByText(answer, { exact: false })).toHaveCount(0);
    await expect(page.getByText('were gone', { exact: false })).toHaveCount(0);
    expect(requests).not.toContain(key.path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.reload();
    await expect(rules).toBeVisible();
    await expect(blank).toHaveAccessibleDescription(exactGrammarPolicy.instructions + ' ' + exactGrammarPolicy.matching);
    await blank.pressSequentially(input);
    await expect(blank).toBeFocused();
    await submit.press('Enter');
    await expect(page.getByText(`无提示成绩 · ${point} / 1`)).toBeVisible();
    await expect(page.getByText(explanation)).toBeVisible();
    expect(requests).toContain(key.path);
    await page.reload();
    await expect(rules).toBeVisible();
    await expect(page.getByText(`无提示成绩 · ${point} / 1`)).toBeVisible();
  });
}

test('production grammar route with no release catalogue does not load development fixtures', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(request.url()));
  await page.route('**/content/extensions/grammar/manifest.json', route => route.fulfill({ status: 404 }));
  await page.goto('/#/grammar');
  await expect(page.getByRole('alert')).toContainText('暂无可用的语法填空练习');
  expect(requests.some(url => url.includes('/tests/fixtures/'))).toBe(false);
});

test('formal catalogue renders thirty named cards and reflects saved practice without preloading answers', async ({page})=>{
  const requests=[];
  page.on('request', request=>requests.push(request.url()));
  await page.setViewportSize({width:360,height:800});
  await page.goto('/#/grammar');
  const cards=page.getByRole('article');
  await expect(cards).toHaveCount(30);
  await expect(page.locator('main')).not.toContainText('ge-pilot-');
  const links=await cards.getByRole('link').evaluateAll(rows=>rows.map(row=>row.getAttribute('href')));
  expect(new Set(links).size).toBe(30);
  expect(requests.some(url=>/\/grammar\/(passage|key)\//.test(url))).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  for(const link of links){
    await page.goto('/'+link);
    await expect(page.getByRole('textbox',{name:/^第 1 空/})).toBeVisible();
  }
  const card=cards.filter({hasText:'The Longer Way Home'});
  await page.goto('/#/grammar');
  await card.getByRole('link',{name:/开始练习/}).press('Enter');
  await page.getByRole('textbox',{name:/^第 1 空/}).fill('test incorrect');
  await page.goto('/#/grammar');
  await card.getByRole('link',{name:/继续练习/}).click();
  await expect(page.getByRole('textbox',{name:/^第 1 空/})).toHaveValue('test incorrect');
  await page.getByRole('button',{name:'交卷'}).click();
  await expect(page.getByText('无提示成绩 · 0 / 10')).toBeVisible();
  await page.goto('/#/grammar');
  await expect(card).toContainText('已完成 · 最近无提示成绩 0 / 10');
  await card.getByRole('link',{name:/查看成绩/}).click();
  await expect(page.getByText('无提示成绩 · 0 / 10')).toBeVisible();
});
