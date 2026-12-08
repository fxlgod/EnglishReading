import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { compile } from './compile.mjs';
import { commitDirectory, compilerInputs, encode, jsonFiles, readCatalog, readJson, sha256 } from './catalog.mjs';
import { loadSources } from './sources.mjs';
import { validReadingSummary } from './compile.mjs';

const levelNames = ['A1','A2','B1','B2','C1','C2'];

function summaryReviewRecord(root, item, previous, article, articleSha256, reportSha256) {
  return {
    article_id: item.id,
    revision: article.revision,
    source_revision: item.source_revision,
    source_sha256: item.source_sha256,
    article_sha256: articleSha256,
    summary_sha256: item.summary_sha256,
    producer_id: item.producer_id,
    independent_reviewer_id: item.independent_reviewer_id,
    decision: 'pass',
    reviewed_full_source: true,
    report: item.report,
    report_sha256: reportSha256,
    checks: {
      main_idea: true,
      key_information: true,
      logic_and_qualification: true,
      supported_claims: true,
      viewpoint_attribution: true,
      chinese_quality: true,
      article_binding: true,
    },
    carried_forward_article_review: {
      source_revision: previous.revision,
      source_sha256: previous.sha256,
      evidence_sha256: previous.evidence_sha256,
      evidence_path: relative(root, join(previous.reviews, `${item.id}.${previous.revision}.json`)).replaceAll('\\', '/'),
    },
  };
}

function validateReadyItem(item, previous, previousArticle) {
  assert.equal(item.id, previous.id, 'summary article ID differs from the active catalog');
  assert.equal(item.source_revision, previous.revision, `${item.id}: stale source revision`);
  assert.equal(item.source_sha256, previous.sha256, `${item.id}: source bytes changed after review`);
  assert(validReadingSummary(item.reading_summary_zh), `${item.id}: invalid reading summary text`);
  assert.equal(item.summary_sha256, sha256(item.reading_summary_zh), `${item.id}: summary hash mismatch`);
  assert(item.producer_id?.trim() && item.independent_reviewer_id?.trim() &&
    item.producer_id !== item.independent_reviewer_id, `${item.id}: summary roles are missing or not independent`);
  assert.equal(item.decision, 'pass', `${item.id}: summary review did not pass`);
  assert.equal(item.reviewed_full_source, true, `${item.id}: reviewer did not attest to reading the full source`);
  assert.equal(item.report?.id, item.id, `${item.id}: reviewer report is bound to a different article`);
  assert.equal(item.report?.revision, item.source_revision, `${item.id}: reviewer report is bound to a different source revision`);
  assert.equal(item.report?.source_sha256, previous.sha256, `${item.id}: reviewer source hash mismatch`);
  assert.equal(item.report?.summary_sha256, item.summary_sha256, `${item.id}: reviewer summary hash mismatch`);
  assert.equal(item.report?.decision, 'pass', `${item.id}: reviewer report did not pass`);
  assert.equal(item.report?.reviewed_full_source, true, `${item.id}: reviewer report lacks full-source coverage`);
  assert(Array.isArray(item.report.findings) && item.report.findings.length === 0,
    `${item.id}: unresolved summary-review findings`);
  assert(typeof item.report.coverage_assessment === 'string' && item.report.coverage_assessment.trim() &&
    typeof item.report.zh_quality === 'string' && item.report.zh_quality.trim(), `${item.id}: review rationale is incomplete`);
  assert(previousArticle.status === 'approved' && previousArticle.id === item.id &&
    previousArticle.revision === previous.revision, `${item.id}: active source article is not approved`);
}

export async function migrateReadingSummaries(root, inputFile, { commit = false } = {}) {
  const inputBytes = await readFile(inputFile);
  const manifest = JSON.parse(inputBytes);
  assert(manifest.task_id === 'GOALREADINGSUMMARY' && Array.isArray(manifest.articles) && manifest.articles.length,
    'invalid summary migration manifest');
  const inputSha256 = sha256(inputBytes);
  const batchId = 'goal-summary-' + inputSha256.slice(0,24);
  const catalog = await readCatalog(root);
  const existing = catalog.receipts.get(batchId);
  if (existing) {
    assert.equal(existing.input_sha256, inputSha256, 'summary migration batch ID was reused with different input');
    return { state:'committed', replay:true, generation:existing.generation, total:existing.approved_total };
  }

  assert.equal(manifest.articles.length, catalog.active.size,
    'summary migration must cover every active formal article in one complete atomic transaction');
  const itemById = new Map();
  for (const item of manifest.articles) {
    assert(!itemById.has(item.id), `duplicate summary migration ID: ${item.id}`);
    itemById.set(item.id,item);
  }
  assert.deepEqual([...itemById.keys()].sort(), [...catalog.active.keys()].sort(),
    'summary migration IDs do not equal the active formal catalog');

  const generation = catalog.receipts.size + 1;
  const committedAt = new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
  const temp = await mkdtemp(join(root,'content','staging','.summary-migration-'));
  const next = new Map(catalog.active);
  const receiptItems = [];
  const levelCounts = Object.fromEntries(levelNames.map(level => [level,0]));
  try {
    await mkdir(join(temp,'articles'));
    await mkdir(join(temp,'reviews'));
    const sources = await loadSources(join(root,'content','rights','sources.json'));
    for (const item of manifest.articles) {
      const previous = catalog.active.get(item.id);
      const oldRaw = await readFile(previous.file);
      assert.equal(sha256(oldRaw), previous.sha256, `${item.id}: active source bytes changed`);
      const previousArticle = JSON.parse(oldRaw);
      validateReadyItem(item,previous,previousArticle);
      assert(!Object.hasOwn(previousArticle,'reading_summary_zh'), `${item.id}: already has an active reading summary`);
      const revision = previous.revision + 1;
      const evidenceName = `${item.id}.${revision}.json`;
      const article = {
        ...previousArticle,
        revision,
        reading_summary_zh: item.reading_summary_zh,
        review: { ...previousArticle.review, evidence_ref:`content/rights/${evidenceName}` },
      };
      const articleBytes = Buffer.from(encode(article));
      const articleSha256 = sha256(articleBytes);
      const reportSha256 = sha256(encode(item.report));
      const summaryReview = summaryReviewRecord(root,item,previous,article,articleSha256,reportSha256);
      const candidateSha256 = sha256(encode(item));
      const oldEvidence = await readJson(join(previous.reviews,`${item.id}.${previous.revision}.json`));
      const evidence = {
        id:item.id,
        revision,
        sha256:articleSha256,
        admitted_at:article.admitted_at,
        featured:article.featured,
        producer_id:article.review.producer_id,
        independent_reviewer_id:article.review.independent_reviewer_id,
        input_sha256:inputSha256,
        candidate_sha256:candidateSha256,
        producer:{producer_id:item.producer_id,summary_sha256:item.summary_sha256},
        independent:{candidate_sha256:candidateSha256,reviewer_id:item.independent_reviewer_id,
          decision:'pass',reading_summary_review:summaryReview},
        reading_summary_review:summaryReview,
        ...(oldEvidence.provenance && {provenance:oldEvidence.provenance}),
      };
      const evidenceBytes = Buffer.from(encode(evidence));
      const entry = {id:item.id,revision,action:'revise',sha256:articleSha256,evidence_sha256:sha256(evidenceBytes)};
      await writeFile(join(temp,'articles',`${item.id}.json`),articleBytes);
      await writeFile(join(temp,'reviews',evidenceName),evidenceBytes);
      next.set(item.id,{...entry,file:join(temp,'articles',`${item.id}.json`),reviews:join(temp,'reviews'),input_sha256:inputSha256});
      receiptItems.push(entry);
      levelCounts[article.level]++;
    }

    const total = await compile({mode:'release',...compilerInputs(next),
      sources,seriesFiles:await jsonFiles(join(root,'content','series')),serialRoot:root});
    assert.equal(total,catalog.active.size,'summary migration changed the formal article count');
    const receipt = {format_version:1,batch_id:batchId,generation,input_sha256:inputSha256,
      committed_at:committedAt,items:receiptItems,approved_total:total,approved_levels:levelCounts};
    if (commit) {
      await writeFile(join(temp,'receipt.json'),encode(receipt));
      await commitDirectory(temp,catalog,generation);
      return {state:'committed',replay:false,generation,total,levels:levelCounts,batch_id:batchId};
    }
    return {state:'validated',generation,total,levels:levelCounts,batch_id:batchId};
  } finally {
    await rm(temp,{recursive:true,force:true});
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const [, , action, inputFile] = process.argv;
  assert(['validate','commit'].includes(action) && inputFile, 'usage: node tools/content/summary-migration.mjs validate|commit <ready-manifest.json>');
  console.log(JSON.stringify(await migrateReadingSummaries(process.cwd(),inputFile,{commit:action === 'commit'}),null,2));
}
