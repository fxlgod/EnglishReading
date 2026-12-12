import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('site preferences follow the reader, survive backup and leave practice controls available',async({page})=>{
  await page.goto('/#/settings');
  await page.getByRole('button',{name:/复古纸质/}).click();
  await page.getByLabel('字号').selectOption('24');
  await page.goto('/#/library');
  await page.locator('.article-card h2 a').first().click();
  await expect(page.locator('.reader-body')).toHaveCSS('font-size','24px');
  await page.getByRole('button',{name:'专注阅读'}).click();
  await expect(page.locator('header')).toBeHidden();
  await page.reload();
  await expect(page.locator('.app')).toHaveAttribute('data-theme','paper');
  await expect(page.locator('.reader')).toHaveAttribute('data-focus','true');
  await page.locator('.reader-word').first().click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'退出专注'})).toBeVisible();
  await page.goto('/#/novels');
  await page.locator('.article-card a').first().click();
  await page.locator('.chapter-list a').first().click();
  await expect(page.locator('.reader')).toHaveAttribute('data-focus','true');
  await page.goto('/#/grammar');
  await page.locator('.article-card a').first().click();
  await expect(page.getByRole('button',{name:'交卷'})).toBeVisible();
  await expect(page.locator('.reader')).toHaveAttribute('data-focus','false');
  await page.goto('/#/privacy');
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'导出 JSON 备份'}).click();
  const buffer=await readFile(await (await pending).path());
  expect(JSON.parse(buffer).settings).toEqual(expect.arrayContaining([
    expect.objectContaining({id:'theme',value:'paper'}),expect.objectContaining({id:'focus',value:true}),
  ]));
  await page.getByLabel('选择备份文件').setInputFiles({name:'ui.json',mimeType:'application/json',buffer});
  await expect(page.getByRole('heading',{name:'导入预览'})).toBeVisible();
  await page.goto('/#/library');
  await page.locator('.article-card h2 a').first().click();
  await expect(page.locator('.reader')).toHaveAttribute('data-focus','true');
  await page.keyboard.press('Escape');
  await expect(page.locator('header')).toBeVisible();
  await page.reload();
  await expect(page.locator('.reader')).toHaveAttribute('data-focus','false');
});

test('four editions retain their selection and fit a phone',async({page})=>{
  await page.setViewportSize({width:360,height:820});
  for (const theme of ['minimal','paper','dark','light']) {
    await page.goto('/#/settings');
    await page.locator(`.swatches [data-theme="${theme}"]`).click();
    await page.goto('/#/');
    await page.reload();
    await expect(page.locator('.app')).toHaveAttribute('data-theme',theme);
    await expect(page.locator('.article-card').first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});

test('words from novels remain searchable with their original context and source link',async({page})=>{
  await page.goto('/#/novels');
  await page.locator('.article-card a').first().click();
  await page.locator('.chapter-list a').first().click();
  const chapter=page.url();
  await page.locator('.reader-word').first().click();
  await page.getByRole('button',{name:'加入生词本'}).click();
  await expect(page.getByRole('button',{name:'移出生词本'})).toBeVisible();
  const word=await page.locator('.lookup h2').innerText();
  await page.goto('/#/vocab');
  await page.getByLabel('检索生词或释义').fill(word);
  await expect(page.locator('.words strong')).toHaveText(word);
  await page.getByRole('link',{name:'返回小说章节'}).click();
  expect(page.url()).toEqual(chapter);
  await page.goto('/#/vocab');
  await page.locator('.words button').click();
  await expect(page.locator('.word-empty')).toBeVisible();
  await page.reload();
  await expect(page.locator('.words strong')).toHaveCount(0);
});
