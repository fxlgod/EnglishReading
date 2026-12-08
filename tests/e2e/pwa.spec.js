import { test, expect, chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { inspectArticle } from '../../tools/content/compile.mjs';
import { buildPwa } from '../../tools/pwa/build.mjs';

const template = JSON.parse(await readFile('examples/article.example.json', 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mime = {html:'text/html', js:'text/javascript', css:'text/css', webmanifest:'application/manifest+json', png:'image/png', json:'application/json'};
const demo = template.paragraphs[0].sentences[0];
demo.phrases = [{start:4,end:20,surface:'opens the window',gloss_zh:'把窗户打开'}];

async function writeRelease(root, version, ids) {
  const dir = await mkdtemp(join(root, 'release-'));
  await cp('dist', dir, {recursive:true});
  await mkdir(join(dir, 'content/articles'), {recursive:true});
  const articles = [];
  for (const id of ids) {
    const revision = id === 'revise-me' && version > 1 ? 2 : 1;
    const source = {...template,id,revision,title_en:id === 'pwa-story' ? 'A Small Morning' : id,
      paragraphs:[{sentences:[demo, {...demo,id:'s2'}, {...demo,id:'s3'}]}]};
    const {article, summary, word_count} = await inspectArticle(JSON.stringify(source), 'fixture');
    const data = JSON.stringify(article);
    const path = `articles/${id}.${revision}.json`;
    await writeFile(join(dir, 'content', path), data);
    articles.push({...summary,word_count,path,sha256:hash(data)});
  }
  const content_version = hash(JSON.stringify(articles));
  await writeFile(join(dir, 'content/manifest.json'), JSON.stringify({schema_version:2,
    build_id:'release-'+content_version,content_version,articles,counts:{levels:{},topics:{}},series:[]}));
  await buildPwa(dir);
  return dir;
}

async function host(root, initial) {
  let release = initial;
  let failPath;
  const requests = [];
  const server = createServer(async (request,response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    requests.push(path);
    if (!path.startsWith('/library/')) { response.writeHead(404).end(); return; }
    const file = path.slice('/library/'.length) || 'index.html';
    if (file === failPath) { response.writeHead(503).end(); return; }
    try {
      const body = await readFile(join(release,file));
      response.writeHead(200, {'Content-Type':mime[file.split('.').at(-1)],'Cache-Control':'no-store'}).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  return {base:`http://127.0.0.1:${server.address().port}/library/`, root, requests,
    publish(next, broken) { release = next; failPath = broken; },
    close() { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); }};
}

async function controlled(page) {
  // The first controllerchange deliberately reloads the app.
  await page.waitForFunction(() => performance.getEntriesByType('navigation')[0]?.type === 'reload' &&
    Boolean(navigator.serviceWorker.controller));
}
async function openArticle(page, base, id) {
  await page.goto(base+'#/article/'+id);
  await expect(page.getByRole('region',{name:'文章正文'}).or(page.locator('.reader-body'))).toBeVisible();
}
const managed = page => page.getByRole('heading',{name:'已缓存文章'});
const cached = page => page.getByText('已缓存 · 可离线阅读');
const cacheNames = page => page.evaluate(() => caches.keys());

for (const channel of ['chrome','msedge']) {
  test(`${channel} subpath installability and offline refresh, new tab and reading interactions`, async () => {
    const root = await mkdtemp(resolve('.cache/P2-05-browser-'));
    const initial = await writeRelease(root,1,['pwa-story','other-story']);
    const site = await host(root,initial);
    const context = await chromium.launchPersistentContext(join(root,'profile'), {channel,serviceWorkers:'allow',viewport:channel==='chrome'?{width:1280,height:900}:{width:390,height:880}});
    try {
      const page = await context.newPage();
      await page.goto(site.base+'#/offline');
      await controlled(page);
      await expect(managed(page)).toBeVisible();
      const session = await context.newCDPSession(page);
      await session.send('Page.enable');
      const {manifest} = await session.send('Page.getAppManifest');
      expect(manifest.startUrl).toBe(site.base);
      expect(manifest.scope).toBe(site.base);
      expect(manifest.icons).toHaveLength(2);
      expect((await session.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([]);
      console.log(channel, context.browser()?.version(), 'installability diagnostics clear; scoped manifest and worker');
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).scope)).toBe(site.base);
      expect(site.requests.filter(path => path.includes('/articles/'))).toEqual([]);
      await openArticle(page,site.base,'pwa-story');
      await expect(cached(page)).toBeVisible();
      await context.setOffline(true);
      await page.reload();
      await expect(cached(page)).toBeVisible();
      const readingSummary = page.locator('.reading-summary');
      await expect(readingSummary).toBeVisible();
      await expect(readingSummary).not.toHaveAttribute('open','');
      await readingSummary.locator('summary').click();
      await expect(readingSummary.locator('.reading-summary-content')).toContainText(template.reading_summary_zh);
      await page.getByRole('button',{name:'window',exact:true}).first().click();
      await expect(page.getByRole('dialog')).toContainText('把窗户打开');
      await page.getByRole('button',{name:'单词义'}).click();
      await expect(page.getByRole('dialog')).toContainText('窗户');
      await page.screenshot({path:'.cache/goal-summary-pwa-'+channel+'-offline-lookup.png'});
      await page.getByRole('button',{name:'关闭词义'}).click();
      await page.getByRole('button',{name:'展开句译'}).first().click();
      await expect(page.getByText('米娅打开窗户。').first()).toBeVisible();
      await page.getByRole('button',{name:'标记已读',exact:true}).click();
      await expect(page.getByRole('button',{name:'取消标记已读'})).toBeVisible();
      await page.close();
      const reopened = await context.newPage();
      await openArticle(reopened,site.base,'pwa-story');
      await expect(reopened.getByRole('button',{name:'取消标记已读'})).toBeVisible();
      await expect(reopened.getByRole('button',{name:'展开句译'}).first()).toBeVisible();
      await reopened.goto(site.base+'#/article/other-story');
      await expect(reopened.getByRole('alert')).toContainText('这篇文章未缓存');
      await reopened.goto(site.base+'#/offline');
      await expect(managed(reopened)).toBeVisible();
      await expect(reopened.getByRole('link',{name:'A Small Morning'})).toBeVisible();
      await reopened.screenshot({path:'.cache/goal-summary-pwa-'+channel+'-offline-library.png'});
      await reopened.getByRole('button',{name:'清除全部文章缓存'}).click();
      await expect(reopened.getByText('暂无已缓存文章。',{exact:false})).toBeVisible();
      await reopened.goto(site.base+'#/personal');
      await expect(reopened.getByRole('heading',{name:'我的阅读'})).toBeVisible();
      await expect(reopened.getByText('最近阅读',{exact:true})).toBeVisible();
      await context.setOffline(false);
      await openArticle(reopened,site.base,'other-story');
      await expect(cached(reopened)).toBeVisible();
    } finally { await context.close(); await site.close(); }
  });
}

test('updates across open tabs, safely keeps unchanged articles and removes withdrawn/revised copies', async ({browser}) => {
  const root = await mkdtemp(resolve('.cache/P2-05-update-'));
  const first = await writeRelease(root,1,['pwa-story','withdraw-me','revise-me']);
  const second = await writeRelease(root,2,['pwa-story','revise-me']);
  const site = await host(root,first);
  const context = await browser.newContext({serviceWorkers:'allow'});
  try {
    const page = await context.newPage();
    await page.goto(site.base+'#/offline');
    await controlled(page);
    for (const id of ['pwa-story','withdraw-me','revise-me']) {
      await openArticle(page,site.base,id);
      await expect(cached(page)).toBeVisible();
    }
    await page.getByRole('button',{name:'收藏文章',exact:true}).click();
    await expect(page.getByRole('button',{name:'取消收藏文章'})).toBeVisible();
    await page.goto(site.base+'#/offline');
    const secondTab = await context.newPage();
    await openArticle(secondTab,site.base,'withdraw-me');
    const original = await cacheNames(page);
    site.publish(second,'content/manifest.json');
    await page.getByRole('button',{name:'检查更新'}).click();
    await expect(page.getByText('离线更新未完成。',{exact:false})).toBeVisible();
    expect(await cacheNames(page)).toEqual(original);
    await expect(secondTab.locator('.reader-body')).toBeVisible();
    site.publish(second);
    await context.setOffline(true);
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
    await context.setOffline(false);
    await expect(secondTab.getByRole('heading',{name:'未找到这篇文章'})).toBeVisible();
    await expect(page.getByRole('link',{name:'A Small Morning'})).toBeVisible();
    await expect(page.getByRole('link',{name:'withdraw-me'})).toHaveCount(0);
    await expect(page.getByRole('link',{name:'revise-me'})).toHaveCount(0);
    expect((await cacheNames(page)).some(name => original.includes(name))).toBe(false);
    await context.setOffline(true);
    await openArticle(page,site.base,'pwa-story');
    await expect(cached(page)).toBeVisible();
    await page.goto(site.base+'#/article/revise-me');
    await expect(page.getByRole('alert')).toContainText('这篇文章未缓存');
    await context.setOffline(false);
    await page.getByRole('button',{name:'重试'}).click();
    await expect(page.getByRole('button',{name:'取消收藏文章'})).toBeVisible();
    expect(site.requests).toContain('/library/content/articles/revise-me.2.json');
    const direct = await page.evaluate(async () => (await fetch('./content/articles/withdraw-me.1.json')).status);
    expect(direct).toBe(404);
  } finally { await context.close(); await site.close(); }
});

test('corrupt cache, bounded eviction, explicit download and simulated quota failure', async ({browser}) => {
  const root = await mkdtemp(resolve('.cache/P2-05-faults-'));
  const ids = Array.from({length:32},(_,i)=>'capacity-'+i);
  const release = await writeRelease(root,1,ids);
  const site = await host(root,release);
  const context = await browser.newContext({serviceWorkers:'allow'});
  try {
    const page = await context.newPage();
    await page.goto(site.base+'#/offline');
    await controlled(page);
    await expect(managed(page)).toBeVisible();
    await page.evaluate(async () => {
      for (let i=0; i<31; i++) {
        const response = await fetch('./content/articles/capacity-'+i+'.1.json');
        if (!response.ok) throw new Error('fixture article unavailable');
      }
    });
    await page.goto(site.base+'#/library');
    await page.goto(site.base+'#/offline');
    await expect(page.getByText('30 / 30 篇',{exact:false})).toBeVisible();
    await expect(page.getByRole('link',{name:'capacity-0',exact:true})).toHaveCount(0);
    await page.evaluate(async () => {
      const name = (await caches.keys()).find(key => key.includes(':articles:'));
      await (await caches.open(name)).put('./content/articles/capacity-1.1.json',new Response('damaged'));
    });
    await context.setOffline(true);
    await page.goto(site.base+'#/article/capacity-1');
    await expect(page.getByRole('alert')).toContainText('离线副本已损坏');
    await context.setOffline(false);
    await page.getByRole('button',{name:'重试'}).click();
    await expect(cached(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto(site.base+'#/offline');
    await expect(other.getByRole('link',{name:'capacity-1',exact:true})).toBeVisible();
    await page.goto(site.base+'#/offline');
    await page.getByRole('button',{name:'移除离线缓存：capacity-1',exact:true}).click();
    await expect(page.getByRole('link',{name:'capacity-1',exact:true})).toHaveCount(0);
    await expect(other.getByRole('link',{name:'capacity-1',exact:true})).toHaveCount(0);
    // Simulate storage pressure at the worker's Cache API boundary.
    const workerPath = join(release,'sw.js');
    const worker = (await readFile(workerPath,'utf8')).replace(/^const VERSION = "[a-f0-9]{64}";/, 'const VERSION = ' + JSON.stringify(hash('quota-injection')) + ';');
    await writeFile(workerPath, worker + `\nconst save = Cache.prototype.put;
Cache.prototype.put = function (key, response) {
  const path = typeof key === 'string' ? key : key.url;
  if (path.endsWith('capacity-31.1.json')) return Promise.reject(new DOMException('full', 'QuotaExceededError'));
  return save.call(this, key, response);
};`);
    const updated = page.waitForEvent('framenavigated', {predicate: frame => frame === page.mainFrame()});
    await page.getByRole('button',{name:'检查更新'}).click();
    await updated;
    await openArticle(page,site.base,'capacity-31');
    await expect(page.getByText('未缓存',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'保存离线副本'}).click();
    await expect(page.getByRole('alert')).toContainText('浏览器存储空间不足');
    await expect(page.locator('.reader-body')).toBeVisible();
  } finally { await context.close(); await site.close(); }
});


test('offline reader survives a Chrome process restart after the static host stops', async () => {
  const root = await mkdtemp(resolve('.cache/P2-05-restart-'));
  const release = await writeRelease(root,1,['pwa-story']);
  const site = await host(root,release);
  const profile = join(root,'profile');
  const options = {channel:'chrome',serviceWorkers:'allow'};
  let context;
  let running = true;
  try {
    context = await chromium.launchPersistentContext(profile,options);
    let page = context.pages()[0];
    await page.goto(site.base+'#/offline');
    await controlled(page);
    const session = await context.newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {offline:false, latency:350, downloadThroughput:32000, uploadThroughput:16000});
    await openArticle(page,site.base,'pwa-story');
    await expect(cached(page)).toBeVisible();
    await page.getByRole('button',{name:'收藏文章',exact:true}).click();
    await expect(page.getByRole('button',{name:'取消收藏文章'})).toBeVisible();
    await page.getByRole('button',{name:'window',exact:true}).first().click();
    await page.getByRole('button',{name:'加入生词本'}).click();
    await expect(page.getByRole('button',{name:'移出生词本'})).toBeVisible();
    await page.getByRole('button',{name:'关闭词义'}).click();
    await page.getByRole('button',{name:'标记已读',exact:true}).click();
    await expect(page.getByRole('button',{name:'取消标记已读'})).toBeVisible();
    await context.close();
    context = undefined;
    await site.close();
    running = false;
    context = await chromium.launchPersistentContext(profile,options);
    page = context.pages()[0];
    await openArticle(page,site.base,'pwa-story');
    expect(await page.evaluate(async () => fetch('./uncached-probe').then(() => false, () => true))).toBe(true);
    await expect(cached(page)).toBeVisible();
    await expect(page.getByRole('button',{name:'取消标记已读'})).toBeVisible();
    await expect(page.getByRole('button',{name:'取消收藏文章'})).toBeVisible();
    await page.getByRole('button',{name:'window',exact:true}).first().click();
    await expect(page.getByRole('dialog')).toContainText('把窗户打开');
    await expect(page.getByRole('button',{name:'移出生词本'})).toBeVisible();
    await page.getByRole('button',{name:'关闭词义'}).click();
    await page.getByRole('button',{name:'展开句译'}).first().click();
    await expect(page.getByText('米娅打开窗户。').first()).toBeVisible();
  } finally {
    if (context) await context.close();
    if (running) await site.close();
  }
});
