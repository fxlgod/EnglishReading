import { test, expect } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inspectArticle } from '../../tools/content/compile.mjs';
import { words } from '../../src/core/content/words.ts';

const template = JSON.parse(await readFile('examples/article.example.json', 'utf8'));
const digest = raw => createHash('sha256').update(raw).digest('hex');
const first = '📘 “Dr. Lee can’t give up,” Mia said — then checked the river bank.';
const second = 'The bank opens at nine, even on test-days.';
const gloss = {
  'Dr.': '博士', Lee: '李（姓氏）', 'can’t': '不能', give: '给予', up: '向上',
  Mia: '米娅（人名）', said: '说', then: '然后', checked: '查看', the: '这个（特指）',
  river: '河流', The: '这家（特指）', opens: '营业', at: '在（时间）',
  nine: '九点', even: '甚至', on: '在（日期）', 'test-days': '测试日',
};
function sentence(id, text, bank, translation_zh, separator_after = '') {
  const tokens = words(text).map(span => ({ ...span, lemma: span.surface.toLowerCase(),
    pos: span.surface === 'bank' ? 'noun' : 'fixture', gloss_zh: span.surface === 'bank' ? bank : gloss[span.surface] }));
  const phrases = ['give up', 'can’t give up'].filter(surface => text.includes(surface)).map(surface => {
    const start = text.indexOf(surface);
    return {start, end:start + surface.length, surface, gloss_zh:surface === 'give up' ? '放弃' : '不能放弃'};
  });
  return {id, text, translation_zh, separator_after, tokens, phrases};
}

async function compileFixture(id, paragraphs, chapter, readingSummary = template.reading_summary_zh) {
  const raw = JSON.stringify({ ...template, id, title_en: chapter === 1 ? 'Two meanings of bank' : 'At nine',
    title_zh: chapter === 1 ? 'Bank 的两种意思' : '九点钟', paragraphs, reading_summary_zh:readingSummary,
    source_type: 'original_serial', series: {id:'reader-series',chapter} });
  const { article, summary, word_count } = await inspectArticle(raw, 'fixture');
  const body = JSON.stringify(article);
  return { body, entry: { ...summary, word_count, path: 'articles/' + id + '.1.json', sha256: digest(body) } };
}
const a = sentence('s1', first, '河岸', '米娅说：“李博士不能放弃。”然后看了看河岸。', ' ');
const b = sentence('s2', second, '银行', '这家银行九点营业，测试日也一样。');
const one = await compileFixture('reader-one', [{sentences:[a,b]}, {sentences:[{...b,id:'s3'}]}], 1);
const longSummary = '城市生态受到树木、食物来源和人类活动共同影响；研究者需要结合现场观察与实验，并谨慎区分相关关系和因果解释。'.repeat(4);
const two = await compileFixture('reader-two', Array.from({length:80}, (_, i) => ({sentences:[{...b,id:'long-'+i}]})), 2, longSummary);
const version = 'c'.repeat(64);

async function serve(page, firstFixture = one, corrupt = false) {
  const requests = [];
  page.on('request', request => { if (request.resourceType() === 'fetch') requests.push(new URL(request.url()).pathname); });
  await page.route('**/content/manifest.json', route => route.fulfill({json:{schema_version:2,
    series:[{id:'reader-series',title:'A Story of Two Banks',synopsis_zh:'从河岸到街角，看看同一个词的两种含义。'}],
    build_id:'release-'+version, content_version:version, articles:[firstFixture.entry,two.entry], counts:{levels:{},topics:{}}}}));
  await page.route('**/content/articles/*.json', route => {
    const body = route.request().url().endsWith(two.entry.path) ? two.body : firstFixture.body;
    return route.fulfill({contentType:'application/json',body:corrupt ? body + ' ' : body});
  });
  return requests;
}

for (const width of [1280,390]) {
  test('reader interaction and screenshots at ' + width, async ({page}) => {
    const requests = await serve(page);
    const shot = name => page.screenshot({path:'.cache/goal-summary-reader-' + width + '-' + name + '.png'});
    await page.setViewportSize({width,height:920});
    await page.goto('/#/library');
    await expect(page.getByRole('link',{name:'Two meanings of bank'})).toBeVisible();
    await expect(page.locator('.reading-summary')).toHaveCount(0);
    expect(requests).toEqual(['/content/manifest.json']);
    await page.getByRole('link',{name:'Two meanings of bank'}).click();
    const reader = page.locator('.reader');
    const word = (name, index = 0) => reader.getByRole('button',{name,exact:true}).nth(index);
    const dialog = page.getByRole('dialog');
    await expect(reader.locator('.reader-word')).toHaveCount(a.tokens.length + b.tokens.length * 2);
    await expect(reader.locator('.sentence-text').first()).toHaveText(first);
    expect(await reader.locator('.sentence-text').first().textContent()).toBe(first);
    expect(await reader.locator('.sentence-line').first().evaluate(el=>el.lastChild.textContent)).toBe(' ');
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(0);
    const summary = reader.locator('.reading-summary');
    await expect(summary).not.toHaveAttribute('open','');
    await expect(summary.locator('.reading-summary-content')).toBeHidden();
    const summaryToggle = summary.locator('summary');
    await summaryToggle.focus();
    await page.keyboard.press('Enter');
    await expect(summary).toHaveAttribute('open','');
    await expect(summary.locator('.reading-summary-content')).toBeVisible();
    await expect(summary.locator('.reading-summary-content')).toHaveAttribute('lang','zh-CN');
    await expect(summary.locator('.reading-summary-content')).toContainText(template.reading_summary_zh);
    await page.addScriptTag({path:'node_modules/axe-core/axe.min.js'});
    const summaryA11y = await page.evaluate(async () => window.axe.run(document.querySelector('.reading-summary')));
    expect(summaryA11y.violations.map(({id}) => id)).toEqual([]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await shot('body');
    await word('bank').focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toContainText('河岸');
    await expect(dialog.getByRole('button',{name:'关闭词义'})).toBeFocused();
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(0);
    await shot('word');
    await page.keyboard.press('Escape');
    await expect(word('bank')).toBeFocused();
    await word('bank').click();
    await word('bank',1).click();
    await expect(dialog).toContainText('银行');
    await word('bank',2).click();
    await expect(dialog).toContainText('银行');
    await word('bank',2).click();
    await expect(dialog).toHaveCount(0);
    await word('give').click();
    await expect(dialog.getByRole('heading')).toHaveText('can’t give up');
    const rect = await dialog.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width);
    expect(rect.height).toBeLessThan(350);
    await shot('phrase');
    await dialog.getByRole('button',{name:'give up',exact:true}).click();
    await expect(dialog).toContainText('放弃');
    await dialog.getByRole('button',{name:'单词义'}).click();
    await expect(dialog).toContainText('给予');
    await dialog.getByRole('button',{name:'关闭词义'}).click();
    const toggle = reader.getByRole('button',{name:'展开句译'}).first();
    await toggle.click();
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(1);
    await shot('sentence');
    await reader.getByRole('button',{name:'收起句译'}).click();
    await reader.getByRole('button',{name:'全文译文'}).click();
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(3);
    await reader.getByRole('button',{name:'全文译文'}).click();
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(0);
    await page.getByRole('button',{name:'切换到深色模式'}).click();
    await word('bank').click();
    await expect(page.locator('.app')).toHaveAttribute('data-theme','dark');
    await shot('dark');
    expect(requests).toEqual(['/content/manifest.json','/content/articles/reader-one.1.json']);
    await dialog.getByRole('button',{name:'关闭词义'}).click();
    await reader.getByRole('button',{name:'全文译文'}).click();
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(3);
    await page.getByRole('link',{name:'下一章'}).click();
    await expect(reader.locator('.reader-body > p')).toHaveCount(80);
    const nextSummary = reader.locator('.reading-summary');
    await expect(nextSummary).not.toHaveAttribute('open','');
    await nextSummary.locator('summary').click();
    await expect(nextSummary.locator('.reading-summary-content')).toContainText(longSummary);
    expect(await nextSummary.locator('.reading-summary-content').evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await expect(dialog).toHaveCount(0);
    await expect(reader.locator('.sentence-translation:visible')).toHaveCount(0);
    await word('bank',79).click();
    await expect(dialog).toContainText('银行');
    expect(requests.at(-1)).toBe('/content/articles/reader-two.1.json');
  });
}

test('release summary stays out of the library and loads from the static article at its end', async ({page}) => {
  const manifest=JSON.parse(await readFile('dist/content/manifest.json','utf8'));
  const entry=manifest.articles[0];
  const article=JSON.parse(await readFile('dist/content/'+entry.path,'utf8'));
  const requests=[];
  page.on('request',request=>{if(request.resourceType()==='fetch')requests.push(new URL(request.url()).pathname);});
  await page.setViewportSize({width:1280,height:900});
  await page.goto('/#/library');
  await expect(page.locator('.reading-summary')).toHaveCount(0);
  await expect(page.getByText(article.reading_summary_zh,{exact:true})).toHaveCount(0);
  expect(requests).toEqual(['/content/manifest.json']);
  await page.goto('/#/article/'+entry.id);
  const summary=page.locator('.reading-summary');
  await expect(summary).toBeVisible();
  expect(await summary.evaluate(el=>el.parentElement?.classList.contains('reader-body') && el.parentElement.lastElementChild===el)).toBeTruthy();
  await expect(summary).not.toHaveAttribute('open','');
  await expect(summary.locator('.reading-summary-content')).toBeHidden();
  await summary.locator('summary').click();
  await expect(summary.locator('.reading-summary-content')).toHaveText(article.reading_summary_zh);
  expect(requests).toEqual(['/content/manifest.json','/content/'+entry.path]);
});

test('reader rejects tampered bytes and annotation errors even with a matching hash', async ({page}) => {
  const body = JSON.parse(one.body);
  body.paragraphs[0].sentences[0].tokens[0].start++;
  const malformed = JSON.stringify(body);
  await serve(page,{body:malformed,entry:{...one.entry,sha256:digest(malformed)}});
  await page.goto('/#/article/reader-one');
  await expect(page.getByRole('alert')).toContainText('无法加载这篇文章');
  await expect(page.locator('.reader-word')).toHaveCount(0);
  await page.unrouteAll();
  await serve(page,one,true);
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unrouteAll();
  await serve(page);
  await page.getByRole('button',{name:'重试'}).click();
  await expect(page.locator('.reader-word').first()).toBeVisible();
});
