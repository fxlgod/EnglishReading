import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cp, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { compile, inspectArticle } from '../../tools/content/compile.mjs';
import { ensureWorkspace, readCatalog, readJson, encode, sha256, compilerInputs } from '../../tools/content/catalog.mjs';
import { runBatch } from '../../tools/content/produce.mjs';
import { migrateReadingSummaries } from '../../tools/content/summary-migration.mjs';
import { chapterContext, loadSerialPlans, serialPacket } from '../../tools/content/serial.mjs';
import { articleText, duplicateIndex } from '../../tools/content/fingerprints.mjs';
import { loadSources } from '../../tools/content/sources.mjs';
import { words } from '../../src/core/content/words.ts';

const limits = await readJson('content/QUOTAS.json');
const example = await readJson('examples/article.example.json');
const dimensions = ['engagement','naturalness','distinctiveness','value'];
const checkNames = ['rights','level','translation','glosses','facts','age','continuity','originality','summary'];
const scores = score => Object.fromEntries(dimensions.map(key => [key,{score,reason:'Synthetic evidence only.',sentence_ids:['s1']}]));
const day = new Date().toISOString().slice(0,10);
const syntheticSource = {
  source_id:'source-fixture',original_work_id:'fixture-work',title:'Synthetic source',author:'Fixture Author',
  source_url:'https://example.invalid/original',version:'synthetic-edition-1',collection_method:'isolated simulation',
  review:{status:'approved',checked_on:day,reviewer:'fixture-rights',reason:'Synthetic P3-01-shaped test only.'},
  license:{kind:'CC-BY',version:'4.0',url:'https://creativecommons.org/licenses/by/4.0/',
    evidence_urls:['https://example.invalid/evidence'],territory:'worldwide',third_party:'cleared',scope_notes:'Synthetic only.',
    permissions:Object.fromEntries(['reproduce','translate','adapt','distribute'].map(k => [k,'allowed']))},
  attribution:{notice:'Fixture Author, Synthetic source.'},
  editorial:{level:'A1',topic:'daily_life',hook:'Synthetic only.',age_notes:'Synthetic only.',suitability:'pass'},
};

const json = (path,data) => writeFile(path,encode(data));
async function fixtureRoot(t) {
  await mkdir('.cache',{recursive:true});
  const root = await mkdtemp(resolve('.cache','P3-02-production-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  await ensureWorkspace(root);
  await mkdir(join(root,'content','series'));
  await mkdir(join(root,'content','rights'));
  await json(join(root,'content','rights','sources.json'),{format_version:1,sources:[syntheticSource]});
  await json(join(root,'content','QUOTAS.json'),limits);
  return root;
}
const item = (id,source_type='ai_original',action='new',revision=1) => ({
  id,source_type,action,revision,level:'A1',primary_topic:'daily_life',brief:'Synthetic pipeline fixture.',
  ...(source_type.startsWith('licensed_') && {original_work_id:syntheticSource.original_work_id}),
});

async function batch(root,id,items,mode='fixture') {
  const path = join(root,'content','staging',id);
  await mkdir(path,{recursive:true});
  await json(join(path,'manifest.json'),{format_version:1,batch_id:id,mode,purpose:'Isolated P3-02 test',items});
  return path;
}
function filenames(path,item) {
  return key => join(path,item.id+'.'+item.revision+'.'+key+'.json');
}
const run = (root,action,batch,id) => runBatch(root,action,batch,id,{allowSmall:true});

test('reading summaries are required, bounded plain text and cannot be placeholders',async()=>{
  const missing=structuredClone(example);
  delete missing.reading_summary_zh;
  await assert.rejects(inspectArticle(JSON.stringify(missing),'fixture'),/reading_summary_zh/);
  await assert.rejects(inspectArticle(JSON.stringify({...example,reading_summary_zh:'TODO: add summary'}),'fixture'),/invalid reading_summary_zh/);
  await assert.rejects(inspectArticle(JSON.stringify({...example,reading_summary_zh:'x'.repeat(1001)}),'fixture'),/reading_summary_zh/);
});

async function draft(path,item,text,series) {
  const file = filenames(path,item);
  const {status,review,admitted_at,...base} = example;
  assert.equal(status,'fixture');
  assert.equal(review.result,'pending');
  assert.ok(admitted_at);
  const source = syntheticSource;
  const external = item.source_type.startsWith('licensed_');
  const data = {...base,id:item.id,revision:item.revision,source_type:item.source_type,
    rights:external ? {kind:source.license.kind,author:source.author,original_work_id:source.original_work_id,
      source_url:source.source_url,license_url:source.license.url,evidence_ref:'content/rights/sources.json#'+source.source_id,
      modifications:'Synthetic text for pipeline testing only.',territory_review:'Isolated scope.',review_date:day}
      : {...example.rights,original_work_id:item.id},
    paragraphs:[{sentences:[{id:'s1',text,separator_after:''}]}],
    ...(external && {capture:{version:source.version,source_url:source.source_url,checked_on:day,
      verified_by:'fixture-producer',rights_note:'Synthetic isolated sample, not an actual license.'}}),
    ...(item.source_type === 'original_serial' && {series:series ?? {id:'fixture-series',chapter:1}})};
  await json(file('draft'),data);
  if (external) await writeFile(join(path,item.id+'.'+item.revision+'.source.txt'),'Mia observes a tall ship.');
  return file;
}
async function annotations(file) {
  const prepared = await readJson(file('tokens'));
  const spans = prepared.sentences[0].tokens;
  const data = {draft_sha256:prepared.draft_sha256,sentences:[{id:'s1',translation_zh:'测试例句。',
    tokens:spans.map(({surface}) => ({surface,lemma:surface.toLowerCase(),pos:'fixture',gloss_zh:'测试'})),
    phrases:[]}]};
  const index = spans.findIndex((span,i) => span.surface === 'window' && spans[i-1]?.surface === 'the');
  if (index >= 0) {
    data.sentences[0].phrases.push({first_token:index-1,last_token:index,surface:'the window',gloss_zh:'那扇窗'});
  }
  await saveAnnotations(file,data);
}
async function saveAnnotations(file,data,score=4) {
  await json(file('annotations'),data);
  await json(file('producer'),{producer_id:'fixture-producer',draft_sha256:data.draft_sha256,
    annotations_sha256:sha256(encode(data)),featured_reason:'Synthetic non-featured decision.',
    level:{vocabulary:'Synthetic',syntax:'Synthetic',comprehension:'Synthetic'},scores:scores(score)});
}
async function review(root,batchId,item,file,decision='pass',score=4,role='fixture-independent',serial) {
  const candidate = await readJson(file('candidate'));
  const sourceSha256 = sha256(articleText(candidate.candidate));
  const summarySha256 = sha256(candidate.candidate.reading_summary_zh);
  const summaryReport = {id:item.id,revision:item.revision,source_sha256:sourceSha256,
    summary_sha256:summarySha256,decision,reviewed_full_source:true,
    findings:decision === 'pass' ? [] : [{severity:'A',claim:'Synthetic rejection.',source_evidence:'Synthetic test only.'}]};
  await json(file('review'),{candidate_sha256:sha256(encode(candidate)),reviewer_id:role,
    decision,reason:'Synthetic quality check.',scores:scores(score),
    checks:Object.fromEntries(checkNames.map(name => [name,true])),similarity_checked:candidate.similarity,
    reading_summary_review:{candidate_sha256:sha256(encode(candidate)),article_id:item.id,revision:item.revision,
      summary_sha256:summarySha256,producer_id:candidate.producer.producer_id,
      independent_reviewer_id:role,decision,reviewed_full_source:true,
      checks:Object.fromEntries(['main_idea','key_information','logic_and_qualification','supported_claims',
        'viewpoint_attribution','chinese_quality','article_binding'].map(name => [name,true])),
      report:summaryReport,report_sha256:sha256(encode(summaryReport))},...(serial && {serial})});
  return run(root,'review',batchId,item.id);
}
async function stageOne(root,batchId,path,entry,text,series) {
  const file = await draft(path,entry,text,series);
  await run(root,'prepare',batchId,entry.id);
  await annotations(file);
  await run(root,'stage',batchId,entry.id);
  return file;
}
async function release(root,output) {
  const catalog = await readCatalog(root);
  return compile({mode:'release',...compilerInputs(catalog.active),output,
    sources:await loadSources(join(root,'content','rights','sources.json'))});
}

test('original and authorized-adaptation paths, exact published counts and idempotent atomic commit',async t => {
  const root = await fixtureRoot(t), id = 'mixed-batch';
  const one = item('original-one'), two = item('adapted-two','licensed_adaptation');
  const path = await batch(root,id,[one,two]);
  const file1 = await stageOne(root,id,path,one,'📘 “Dr. Lee opens the window.”');
  const actual = await readJson(file1('candidate'));
  assert.equal(actual.candidate.paragraphs[0].sentences[0].tokens[0].start,4);
  assert.equal(actual.candidate.paragraphs[0].sentences[0].phrases[0].surface,'the window');
  await review(root,id,one,file1);
  const output = join(root,'dist');
  assert.equal(await release(root,output),0);
  await assert.rejects(run(root,'promote',id),{code:'ENOENT'});
  assert.equal((await run(root,'status',id)).state,'failed');
  await mkdir(join(path,'.promotion-killed-process'));
  await writeFile(join(path,'.promotion-killed-process','partial.json'),'incomplete');
  assert.equal(await release(root,output),0);
  const file2 = await stageOne(root,id,path,two,'A small boat crossed the lake.');
  await review(root,id,two,file2);
  const first = await run(root,'promote',id);
  assert.equal(first.receipt.approved_total,2);
  assert.equal(first.receipt.approved_levels.A1,2);
  const again = await run(root,'promote',id);
  assert.equal(again.replay,true);
  assert.deepEqual(again.receipt,first.receipt);
  const status = await run(root,'status',id);
  assert.equal(status.approved.count,2);
  assert.equal(status.items[0].state,'committed');
  assert.equal(status.measurements.failures,1);
  console.info('P3-02 isolated attempt metrics:',JSON.stringify(status.measurements));
  assert.equal(await release(root,output),2);
  const credits = await readJson(join(output,'attributions.json'));
  assert.equal(credits.articles[0].original_title,syntheticSource.title);
  assert.equal(credits.articles[0].provenance,undefined);
  const published = await readJson(join(output,'articles','adapted-two.1.json'));
  assert.equal(published.rights.evidence_ref,undefined);
  assert.equal(published.reading_summary_zh,example.reading_summary_zh);
  assert.equal((await readJson(join(output,'manifest.json'))).articles.some(entry => 'reading_summary_zh' in entry),false);
  const provenance = (await readJson(join(root,'content','approved','00000001','reviews','adapted-two.1.json'))).provenance;
  assert.equal(provenance.original_sha256,sha256('Mia observes a tall ship.'));
  const summaryEvidence=(await readJson(join(root,'content','approved','00000001','reviews','adapted-two.1.json'))).reading_summary_review;
  assert.equal(summaryEvidence.article_id,two.id);
  assert.equal(summaryEvidence.reviewed_full_source,true);
  assert.equal(summaryEvidence.report.decision,'pass');
  await writeFile(join(path,'adapted-two.1.source.txt'),'changed after approval');
  await assert.rejects(run(root,'promote',id),/captured source changed/);
  assert.equal((await readCatalog(root)).receipts.size,1);
});

test('legacy articles receive a complete summary-only revision in one atomic validated migration',async t=>{
  const root=await fixtureRoot(t),id='summary-legacy',entry=item(id),batchId='summary-migration-fixture';
  const path=await batch(root,batchId,[entry]);
  const draftPath=await stageOne(root,batchId,path,entry,'Mia opens the window.');
  await review(root,batchId,entry,draftPath);
  await run(root,'promote',batchId);
  const oldCatalog=await readCatalog(root),oldEntry=oldCatalog.active.get(id);
  const article=await readJson(oldEntry.file);
  delete article.reading_summary_zh;
  const articleBytes=Buffer.from(encode(article));
  const evidencePath=join(oldEntry.reviews,`${id}.1.json`);
  const evidence=await readJson(evidencePath);
  delete evidence.reading_summary_review;
  delete evidence.independent.reading_summary_review;
  evidence.sha256=sha256(articleBytes);
  await writeFile(oldEntry.file,articleBytes);
  await json(evidencePath,evidence);
  const receiptPath=join(root,'content','approved','00000001','receipt.json');
  const receipt=await readJson(receiptPath);
  receipt.items[0].sha256=evidence.sha256;
  receipt.items[0].evidence_sha256=sha256(encode(evidence));
  await json(receiptPath,receipt);

  const summary='米娅打开窗户，开始了平常的一天。';
  const revisedCatalog=await readCatalog(root),source=revisedCatalog.active.get(id);
  const report={id,revision:1,source_sha256:source.sha256,summary_sha256:sha256(summary),
    decision:'pass',reviewed_full_source:true,findings:[],coverage_assessment:'Synthetic test coverage.',zh_quality:'Synthetic test quality.'};
  const ready=join(root,'summary-ready.json');
  await json(ready,{task_id:'GOALREADINGSUMMARY',articles:[{id,source_revision:1,source_sha256:source.sha256,
    reading_summary_zh:summary,summary_sha256:sha256(summary),producer_id:'summary-producer',
    independent_reviewer_id:'summary-reviewer',decision:'pass',reviewed_full_source:true,report}]});
  assert.equal((await migrateReadingSummaries(root,ready)).state,'validated');
  const committed=await migrateReadingSummaries(root,ready,{commit:true});
  assert.equal(committed.state,'committed');
  assert.equal(committed.total,1);
  const finalCatalog=await readCatalog(root),finalEntry=finalCatalog.active.get(id);
  const finalArticle=await readJson(finalEntry.file);
  assert.equal(finalArticle.revision,2);
  assert.equal(finalArticle.admitted_at,article.admitted_at);
  assert.equal(finalArticle.reading_summary_zh,summary);
  assert.equal(finalCatalog.receipts.size,2);
  assert.equal((await migrateReadingSummaries(root,ready,{commit:true})).replay,true);
  assert.equal(await release(root,join(root,'summary-dist')),1);
});

test('missing translations, bad token order, stale hashes, biased reviewer and subthreshold scores fail',async t => {
  const root = await fixtureRoot(t), id='negative-batch', one=item('negative-item');
  const path = await batch(root,id,[one]);
  const file = await stageOne(root,id,path,one,'Mia opens the window.');
  const candidate=await readJson(file('candidate'));
  await json(file('review'),{candidate_sha256:sha256(encode(candidate)),reviewer_id:'fixture-independent',
    decision:'pass',reason:'Synthetic missing-summary-proof rejection.',scores:scores(4),similarity_checked:candidate.similarity});
  await assert.rejects(run(root,'review',id,one.id),/reading summary is missing an independent full-source review/);
  const valid = await readJson(file('annotations'));
  const missing = structuredClone(valid);
  delete missing.sentences[0].translation_zh;
  await saveAnnotations(file,missing);
  await assert.rejects(run(root,'stage',id,one.id),/missing translation/);
  const wrong = structuredClone(valid);
  wrong.sentences[0].tokens[0].surface='Wrong';
  await saveAnnotations(file,wrong);
  await assert.rejects(run(root,'stage',id,one.id),/token order/);
  await saveAnnotations(file,valid,3);
  await assert.rejects(run(root,'stage',id,one.id),/below-threshold/);
  await saveAnnotations(file,valid);
  await run(root,'stage',id,one.id);
  await assert.rejects(review(root,id,one,file,'pass',4,'fixture-producer'),/role/);
  await assert.rejects(review(root,id,one,file,'pass',3),/below-threshold/);
  const refused = await review(root,id,one,file,'reject',3);
  assert.equal(refused.state,'rejected');
  await assert.rejects(run(root,'promote',id),/independent review rejected/);
  await review(root,id,one,file);
  await json(file('annotations'),{...valid,changed:true});
  await assert.rejects(run(root,'promote',id),/staged inputs changed/);
  assert.equal((await readCatalog(root)).active.size,0);
});

test('concurrent publishers cannot duplicate an ID; revisions, withdrawals and stale references stay consistent',async t => {
  const root = await fixtureRoot(t);
  const first = item('race-story');
  for (const id of ['race-alpha','race-beta']) {
    const path = await batch(root,id,[first]);
    await review(root,id,first,await stageOne(root,id,path,first,'Mia opens the window.'));
  }
  const pair = await Promise.allSettled(['race-alpha','race-beta'].map(id => run(root,'promote',id)));
  assert.equal(pair.filter(entry => entry.status === 'fulfilled').length,1);
  assert.match(pair.find(entry => entry.status === 'rejected').reason.message,/Concurrent commit|unused ID/);
  const original = await readJson((await readCatalog(root)).active.get(first.id).file);
  const revised = item(first.id,'ai_original','revise',2);
  const path = await batch(root,'revision-one',[revised]);
  await review(root,'revision-one',revised,await stageOne(root,'revision-one',path,revised,'Mia shuts the old window.'));
  await run(root,'promote','revision-one');
  const next = await readJson((await readCatalog(root)).active.get(first.id).file);
  assert.equal(next.revision,2);
  assert.equal(next.admitted_at,original.admitted_at);
  const withdrawn = {id:first.id,revision:2,action:'withdraw',operator:'fixture-owner',reason:'Isolated test withdrawal.'};
  await batch(root,'retire-one',[withdrawn]);
  await run(root,'promote','retire-one');
  assert.equal(await release(root,join(root,'dist')),0);
  assert.ok((await readCatalog(root)).retired.has(first.id));
  const revive = await batch(root,'revive-one',[first]);
  await review(root,'revive-one',first,await stageOne(root,'revive-one',revive,first,'Mia leaves the room.'));
  await assert.rejects(run(root,'promote','revive-one'),/cannot be reused/);
});

test('rejects protected quota overflow and exact duplicates despite title and punctuation changes',async t => {
  const root = await fixtureRoot(t), one=item('quota-one'), two=item('quota-two');
  const path = await batch(root,'quota-batch',[one,two]);
  await review(root,'quota-batch',one,await stageOne(root,'quota-batch',path,one,'Mia opens the window.'));
  const second = await stageOne(root,'quota-batch',path,two,'Mia opens the window!');
  await review(root,'quota-batch',two,second);
  await assert.rejects(run(root,'promote','quota-batch'),/duplicate body/);
  await review(root,'quota-batch',two,await stageOne(root,'quota-batch',path,two,'Ben bought a book.'));
  await json(join(root,'content','QUOTAS.json'),{...limits,levels:{...limits.levels,A1:1}});
  await assert.rejects(run(root,'promote','quota-batch'),/quota exceeded/);
  assert.equal((await readCatalog(root)).active.size,0);
});

test('licensed original retains original words; serial chapter requires registered metadata',async t => {
  const root = await fixtureRoot(t);
  const original=item('fixture-external','licensed_original');
  const path = await batch(root,'external-batch',[original]);
  await draft(path,original,'Mia alters the text.');
  await assert.rejects(run(root,'prepare','external-batch',original.id),/original text changed/);
  const file = await stageOne(root,'external-batch',path,original,'Mia observes a tall ship.');
  await review(root,'external-batch',original,file);
  await run(root,'promote','external-batch');
  const serial=item('serial-one','original_serial');
  const seriesPath = await batch(root,'series-transaction',[serial]);
  await review(root,'series-transaction',serial,await stageOne(root,'series-transaction',seriesPath,serial,'An old bell rings twice.'));
  await assert.rejects(run(root,'promote','series-transaction'),/missing series definition/);
  await json(join(root,'content','series','fixture.json'),{schema_version:2,id:'fixture-series',title:'Synthetic series',synopsis_zh:'测试。'});
  await run(root,'promote','series-transaction');
  assert.equal((await readCatalog(root)).active.size,2);
  await writeFile((await readCatalog(root)).active.get(serial.id).file,'tampered');
  await assert.rejects(release(root,join(root,'dist')),/differs from committed bytes/);
});

test('10,000 synthetic entries use fingerprint indexing; near matches are review signals',() => {
  const index = duplicateIndex();
  const make = (id,text) => ({id,paragraphs:[{sentences:[{id:'s1',text,separator_after:''}]}]});
  const sample = 'Olive lifts the little red box and reads the folded note while thunder shakes every tall window.';
  for (let i=0;i<10_000;i++) {
    const marker = i.toString(36).replace(/[0-9]/g,c=>'abcdefghij'[Number(c)]);
    index.add(make('demo-'+i,'quux'+marker+' foo'+marker+' bar'+marker+' baz'+marker+'.'));
  }
  index.add(make('original',sample));
  assert.deepEqual(index.find(make('copy',sample)).exact,['original']);
  assert.deepEqual(index.find(make('change',sample.replace('folded','blue'))).similar,['original']);
  assert.equal(words(sample).length,17);
});


test('production CLI refuses fixture manifests and commits a complete ten-item batch in isolation',async t => {
  const root = await fixtureRoot(t);
  const cli = (script,...args) => promisify(execFile)(process.execPath,[resolve('tools','content',script),...args],{cwd:root});
  await batch(root,'fixture-cli',[item('fixture-cli-article')]);
  await assert.rejects(cli('produce.mjs','status','fixture-cli'),/invalid batch manifest/);
  const entries = Array.from({length:10},(_,i)=>item('cli-item-'+i));
  const path = await batch(root,'production-cli',entries,'production');
  for (const [i,entry] of entries.entries()) {
    const file = await stageOne(root,'production-cli',path,entry,`Synthetic card number ${i} was found.`);
    await review(root,'production-cli',entry,file);
  }
  const response = await cli('produce.mjs','promote','production-cli');
  assert.equal(JSON.parse(response.stdout).receipt.approved_total,10);
  const compileResult = await cli('compile.mjs','build');
  assert.match(compileResult.stdout,/release build: 10 article/);
  assert.equal((await readJson(join(root,'dist','content','manifest.json'))).articles.length,10);
});


test('planned serial batch rejects absent continuity and missing/duplicate chapters, then resumes without replacing earlier records',async t => {
  const root = await fixtureRoot(t);
  await cp('docs/series',join(root,'docs','series'),{recursive:true});
  await cp('content/series',join(root,'content','series'),{recursive:true});
  const {plans} = await loadSerialPlans(root);
  const outline = plans.get('coffee-shop');
  const one = item('coffee-shop-01','original_serial');
  const two = item('coffee-shop-02','original_serial');
  const duplicate = item('wrong-series-id','original_serial');
  const others = Array.from({length:9},(_,i)=>item('serial-test-other-'+i));
  const id = 'serial-real-contract';
  const path = await batch(root,id,[two,...others],'production');
  const evidence = n => {
    const ctx = chapterContext(outline,n);
    return {story_day:ctx.chapter.story_day,prior_reviewed:ctx.prior,facts_added:['Synthetic only.'],
      character_changes:[],revealed:ctx.revealed,open_threads:ctx.open_threads,
      timeline_note:'Synthetic time.',terms_note:'Synthetic terminology.',language_note:'Synthetic grade.',
      age_note:'Synthetic age check.',length_exception:'Short pipeline-only fixture.',
      thread_evidence:Object.fromEntries(Object.entries(ctx.steps).map(([key,step])=>[key,{step,note:'Synthetic evidence.',sentence_ids:['s1']}]))};
  };

  const file2 = await stageOne(root,id,path,two,'Ben bought a small lamp.',{id:'coffee-shop',chapter:2});
  await assert.rejects(review(root,id,two,file2),/missing timeline/);
  const polluted = {...evidence(2),revealed:['blank-card']};
  await assert.rejects(review(root,id,two,file2,'pass',4,'fixture-independent',polluted),/incorrect clue reveal/);
  await review(root,id,two,file2,'pass',4,'fixture-independent',evidence(2));
  const preserved = await readJson(file2('review'));
  for (const [i,entry] of others.entries()) {
    await review(root,id,entry,await stageOne(root,id,path,entry,`Unique training card number ${i} turned up.`));
  }
  await assert.rejects(run(root,'promote',id),/missing or duplicate chapter/);
  assert.equal((await readCatalog(root)).active.size,0);
  await batch(root,id,[two,duplicate,...others.slice(0,8)],'production');
  const wrong = await stageOne(root,id,path,duplicate,'A mouse hid near a box.',{id:'coffee-shop',chapter:2});
  await assert.rejects(review(root,id,duplicate,wrong,'pass',4,'fixture-independent',evidence(2)),/planned chapter ID/);
  await batch(root,id,[two,one,...others.slice(0,8)],'production');
  const file1 = await stageOne(root,id,path,one,'A chair waits under the stairs.',{id:'coffee-shop',chapter:1});
  await review(root,id,one,file1,'pass',4,'fixture-independent',evidence(1));
  assert.deepEqual(await readJson(file2('review')),preserved);
  await run(root,'promote',id);
  const catalog = await readCatalog(root);
  const output = join(root,'dist');
  await compile({mode:'release',...compilerInputs(catalog.active),serialRoot:root,output,
    seriesFiles:[join(root,'content','series','coffee-shop.json')]});
  const publicSeries = await readJson(join(output,'series.json'));
  assert.deepEqual(publicSeries.series[0].chapters,[{id:one.id,chapter:1},{id:two.id,chapter:2}]);
  assert.equal(publicSeries.series[0].threads,undefined);
  const packet = await serialPacket(root,'coffee-shop',3);
  assert.deepEqual(packet.relevant_prior.map(p=>p.continuity.story_day),[1,2]);
  assert.equal((await run(root,'promote',id)).replay,true);
});

test('single promotion in a five-item production batch requires approval and is atomic and idempotent',async t => {
  const root = await fixtureRoot(t);
  const entries = Array.from({length:5},(_,i)=>item('single-item-'+i));
  const path = await batch(root,'production-five',entries,'production');
  const [entry,unfinished] = entries;
  const file = await stageOne(root,'production-five',path,entry,'Readers found a hidden door in the library.');
  const runProduction = (command,id) => runBatch(root,command,'production-five',id);
  await assert.rejects(runProduction('promote',entry.id),{code:'ENOENT'});
  assert.equal((await runProduction('status')).approved.count,0);
  await review(root,'production-five',entry,file);
  const first = await runProduction('promote',entry.id);
  assert.equal(first.receipt.approved_total,1);
  assert.equal(first.receipt.items.length,1);
  assert.equal((await runProduction('promote',entry.id)).replay,true);
  await assert.rejects(runProduction('promote',unfinished.id),{code:'ENOENT'});
  const status = await runProduction('status');
  assert.equal(status.approved.count,1);
  assert.equal(status.items[0].state,'committed');
});
