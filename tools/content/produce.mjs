import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { admissionTime } from '../../src/core/content/metadata.ts';
import { words } from '../../src/core/content/words.ts';
import { sentenceSpans } from './sentence_boundaries.mjs';
import { compile, inspectArticle } from './compile.mjs';
import { loadSources } from './sources.mjs';
import { loadSerialPlans, validateSerialRecord } from './serial.mjs';
import { articleText, duplicateIndex } from './fingerprints.mjs';
import { atomicJson, commitDirectory, compilerInputs, contentId, digestPattern, encode, jsonFiles,
  readCatalog, readJson, sha256, verifyCommitFiles } from './catalog.mjs';

const dimensions = ['engagement','naturalness','distinctiveness','value'];
const sourceTypes = ['licensed_original','licensed_adaptation','ai_original','original_serial'];
const topics = ['school','technology','mystery','adventure','history','daily_life','psychology_science','literature'];
const checks = ['rights','level','translation','glosses','facts','age','continuity','originality','summary'];
const summaryChecks = ['main_idea','key_information','logic_and_qualification','supported_claims','viewpoint_attribution','chinese_quality','article_binding'];
const nonblank = value => typeof value === 'string' && value.trim().length > 0;
const external = item => item.source_type.startsWith('licensed_');
const selectionHash = (context,item) => sha256(encode([context.manifest.batch_id,item]));
const transactionId = (batchId,item) => item ? 'tx-'+sha256(encode([batchId,item.id,item.revision])) : batchId;
const keyOf = item => item.id + '.' + item.revision;
const itemFile = (context,item,suffix) => join(context.dir,keyOf(item)+'.'+suffix+'.json');
async function* articles(active) {
  for (const entry of active.values()) yield JSON.parse(await verifyCommitFiles(entry));
}

async function optionalJson(file) {
  try { return await readJson(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function openBatch(root, batchId, allowSmall) {
  assert(typeof batchId === 'string' && contentId.test(batchId) && !/^tx-[a-f0-9]{64}$/.test(batchId),'invalid batch ID');
  const dir = join(root,'content','staging',batchId);
  const raw = await readFile(join(dir,'manifest.json'));
  const manifest = JSON.parse(raw);
  assert(manifest.format_version === 1 && manifest.batch_id === batchId &&
    (manifest.mode === 'production' || (allowSmall && manifest.mode === 'fixture')) &&
    nonblank(manifest.purpose) && Array.isArray(manifest.items) &&
    manifest.items.length > 0 && manifest.items.length <= 25, 'invalid batch manifest');
  if (!allowSmall && manifest.items.some(item => item.action === 'new')) {
    assert(manifest.items.length >= 5, 'production batches with new articles require 5 to 25 items');
  }
  const ids = new Set();
  for (const item of manifest.items) {
    assert(typeof item.id === 'string' && contentId.test(item.id) && !ids.has(item.id) &&
      Number.isSafeInteger(item.revision) && item.revision >= 1, 'invalid or duplicate reserved article ID/revision');
    assert(['new','revise','withdraw'].includes(item.action), 'invalid batch action');
    if (item.action === 'withdraw') assert(nonblank(item.reason) && nonblank(item.operator), 'withdrawal needs recorder and reason');
    else {
      assert(sourceTypes.includes(item.source_type) && /^[ABC][12]$/.test(item.level) &&
        topics.includes(item.primary_topic) && nonblank(item.brief), 'invalid selection, target level or topic');
      if (external(item)) assert(typeof item.original_work_id === 'string' &&
        contentId.test(item.original_work_id), 'external selection requires registered original work');
    }
    ids.add(item.id);
  }
  return {root,dir,manifest,manifestHash:sha256(raw)};
}

function selected(context,id) {
  const item = context.manifest.items.find(item => item.id === id);
  assert(item && item.action !== 'withdraw', 'article is not reserved for production in this batch');
  return item;
}

async function sourceProof(context,item,draft,sources) {
  if (!external(item)) return null;
  const row = sources.get(item.original_work_id);
  assert(row?.review.status === 'approved' && draft.rights?.original_work_id === item.original_work_id,
    'external article requires P3-01 approved source');
  assert(draft.capture?.version === row.version && draft.capture.source_url === row.source_url &&
    nonblank(draft.capture.verified_by) && nonblank(draft.capture.rights_note) &&
    admissionTime(draft.capture.checked_on + 'T00:00:00Z') &&
    draft.capture.checked_on >= row.review.checked_on &&
    draft.capture.checked_on <= new Date().toISOString().slice(0,10), 'missing or mismatched actual source/version verification');
  const raw = await readFile(join(context.dir,keyOf(item)+'.source.txt'));
  const text = new TextDecoder('utf-8',{fatal:true}).decode(raw);
  assert(nonblank(text), 'empty original snapshot');
  const normalize = text => text.replace(/\s+/gu,' ').trim();
  if (item.source_type === 'licensed_original') assert(normalize(text) === normalize(articleText(draft)), 'licensed original text changed');
  return {...draft.capture, original_sha256:sha256(raw), source_record_sha256:sha256(encode(row))};
}

async function draftInput(context,item) {
  const raw = await readFile(itemFile(context,item,'draft'));
  const draft = JSON.parse(raw);
  assert(draft.id === item.id && draft.revision === item.revision && draft.source_type === item.source_type &&
    draft.level === item.level && draft.primary_topic === item.primary_topic, 'draft differs from batch selection');
  assert(!Object.hasOwn(draft,'status') && !Object.hasOwn(draft,'review') && !Object.hasOwn(draft,'admitted_at'),
    'draft cannot supply protected publication metadata');
  const ids = new Set();
  const sentences = draft.paragraphs.flatMap(paragraph => {
    assert(Array.isArray(paragraph.sentences) && paragraph.sentences.length > 0, 'empty paragraph');
    return paragraph.sentences.map(sentence => {
      assert(nonblank(sentence.id) && !ids.has(sentence.id) && nonblank(sentence.text) &&
        ['', ' '].includes(sentence.separator_after), 'invalid sentence text, ID or separator');
      assert(sentenceSpans(sentence.text).length === 1, `multiple English sentences in ${sentence.id}`);
      ids.add(sentence.id);
      const tokens = words(sentence.text);
      assert(tokens.length > 0, 'sentence has no annotatable English words');
      return {id:sentence.id, tokens};
    });
  });
  assert(sentences.length > 0, 'empty body');
  return {draft, draftHash:sha256(raw), sentences};
}

export function validateRubric(rubric,ids,passing) {
  assert(rubric && Object.keys(rubric).length === dimensions.length, 'four scores required');
  return Object.fromEntries(dimensions.map(name => {
    const item = rubric[name];
    assert(Number.isInteger(item?.score) && item.score >= (passing ? 4 : 1) && item.score <= 5 &&
      nonblank(item.reason) && Array.isArray(item.sentence_ids) && item.sentence_ids.length &&
      item.sentence_ids.every(id => ids.has(id)), `invalid or below-threshold score: ${name}`);
    return [name,{score:item.score,reason:item.reason}];
  }));
}

function performanceFields(record) {
  for (const name of ['elapsed_ms','input_tokens','output_tokens','cost']) {
    if (record[name] !== undefined) assert(Number.isFinite(record[name]) && record[name] >= 0,`invalid measured ${name}`);
  }
  if (record.cost !== undefined) assert(nonblank(record.currency), 'measured cost needs currency');
}

function annotatedBody(draft, prepared, annotations) {
  assert(annotations.draft_sha256 === prepared.draftHash &&
    Array.isArray(annotations.sentences) && annotations.sentences.length === prepared.sentences.length, 'annotation count or draft hash mismatch');
  let index = 0;
  return draft.paragraphs.map(paragraph => ({sentences:paragraph.sentences.map(sentence => {
    const ordinal = index++;
    const spans = prepared.sentences[ordinal].tokens;
    const row = annotations.sentences[ordinal];
    assert(row.id === sentence.id && Array.isArray(row.tokens) && row.tokens.length === spans.length &&
      Array.isArray(row.phrases), `invalid annotations for ${sentence.id}`);
    const tokens = spans.map((span,i) => {
      const {surface, lemma,pos,gloss_zh,ipa} = row.tokens[i];
      assert(surface === span.surface, `token order/surface mismatch in ${sentence.id}`);
      return {...span,lemma,pos,gloss_zh,...(ipa !== undefined && {ipa})};
    });
    const phrases = row.phrases.map(({first_token,last_token,surface,gloss_zh}) => {
      assert(Number.isInteger(first_token) && Number.isInteger(last_token) &&
        first_token >= 0 && last_token > first_token && last_token < spans.length, 'invalid phrase token range');
      const {start} = spans[first_token], {end} = spans[last_token];
      assert(sentence.text.slice(start,end) === surface, 'invalid phrase surface');
      return {start,end,surface,gloss_zh};
    });
    assert(nonblank(row.translation_zh), `missing translation for ${sentence.id}`);
    return {...sentence,translation_zh:row.translation_zh,tokens,phrases};
  })}));
}

async function stage(context,item,sources) {
  const prepared = await draftInput(context,item);
  const {draft,draftHash} = prepared;
  const tokenArtifact = await readJson(itemFile(context,item,'tokens'));
  assert(tokenArtifact.draft_sha256 === draftHash && tokenArtifact.selection_sha256 === selectionHash(context,item),
    'draft or manifest changed; rerun prepare and refresh annotations');
  const annotations = await readJson(itemFile(context,item,'annotations'));
  const producer = await readJson(itemFile(context,item,'producer'));
  assert(producer.draft_sha256 === draftHash && producer.annotations_sha256 === sha256(encode(annotations)) &&
    nonblank(producer.producer_id) && producer.producer_id === producer.producer_id.trim() && ['vocabulary','syntax','comprehension'].every(field => nonblank(producer.level?.[field])) &&
    nonblank(producer.featured_reason), 'missing producer decision, CEFR rationale, or current annotation hash');
  performanceFields(producer);
  const scores = validateRubric(producer.scores,new Set(prepared.sentences.map(item => item.id)),true);
  const proof = await sourceProof(context,item,draft,sources);
  const {capture, ...fields} = draft;
  const candidate = {...fields,status:'staging',paragraphs:annotatedBody(draft,prepared,annotations),
    review:{producer_id:producer.producer_id,result:'pending',level_reason:Object.values(producer.level).join(' / '),producer_scores:scores}};
  // Capture metadata lives only in private review evidence.
  assert(external(item) || capture === undefined, 'original must not masquerade as a captured external source');
  await inspectArticle(encode(candidate),'staging',undefined,sources);
  const catalog = await readCatalog(context.root);
  const index = duplicateIndex();
  for await (const article of articles(catalog.active)) index.add(article);
  const findings = index.find(candidate);
  assert(findings.exact.length === 0, `duplicate body: ${findings.exact.join(', ')}`);
  const candidatePath = itemFile(context,item,'candidate');
  let previousEnvelope = null;
  try {
    const raw = await readFile(candidatePath, 'utf8');
    previousEnvelope = JSON.parse(raw);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  const envelope = {selection_sha256:selectionHash(context,item), draft_sha256:draftHash,
    candidate, producer, proof, similarity:findings.similar};

  const newCandidateHash = sha256(encode(envelope));

  if (previousEnvelope) {
    const previousCandidateHash = sha256(encode(previousEnvelope));
    if (previousCandidateHash !== newCandidateHash) {
      const historyDir = join(context.dir, 'history', `${keyOf(item)}-${previousCandidateHash.slice(0,8)}`);
      await mkdir(historyDir, { recursive: true });
      for (const kind of ['candidate', 'annotations', 'decisions', 'producer', 'checkpoint', 'review']) {
        const src = itemFile(context, item, kind);
        const dst = join(historyDir, `${keyOf(item)}.${kind}.json`);
        try {
          await copyFile(src, dst);
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
      }
      const { diffMarkdown } = diffCandidates(previousEnvelope, envelope);
      const diffPath = join(context.dir, `${keyOf(item)}.repair.diff.md`);
      await writeFile(diffPath, diffMarkdown, 'utf8');
    }
  }

  await atomicJson(candidatePath, envelope);
  return {state:'staged', candidate_sha256:newCandidateHash, similarity:findings.similar};
}

async function reviewed(context,item) {
  const candidate = await readJson(itemFile(context,item,'candidate'));
  assert(candidate.selection_sha256 === selectionHash(context,item),'manifest changed since staging');
  const [draftRaw,annotations,producer,review] = await Promise.all([
    readFile(itemFile(context,item,'draft')),readJson(itemFile(context,item,'annotations')),
    readJson(itemFile(context,item,'producer')),readJson(itemFile(context,item,'review'))]);
  assert(sha256(draftRaw) === candidate.draft_sha256 &&
    sha256(encode(annotations)) === candidate.producer.annotations_sha256 &&
    encode(producer) === encode(candidate.producer), 'staged inputs changed; restage and obtain a new review');
  if (external(item)) assert(candidate.proof && sha256(await readFile(join(context.dir,keyOf(item)+'.source.txt'))) ===
    candidate.proof.original_sha256, 'captured source changed; restage and obtain a new review');
  assert(review.candidate_sha256 === sha256(encode(candidate)) && review.reviewer_id !== candidate.producer.producer_id.trim() &&
    nonblank(review.reviewer_id) && review.reviewer_id === review.reviewer_id.trim() &&
    ['pass','reject'].includes(review.decision) && nonblank(review.reason),
    'review hash, role or decision invalid');
  const summaryReview = review.reading_summary_review;
  const summaryReport = summaryReview?.report;
  assert(summaryReview?.candidate_sha256 === sha256(encode(candidate)) && summaryReview.article_id === item.id &&
    summaryReview.revision === item.revision && summaryReview.summary_sha256 === sha256(candidate.candidate.reading_summary_zh) &&
    summaryReview.producer_id === candidate.producer.producer_id.trim() &&
    summaryReview.independent_reviewer_id === review.reviewer_id && summaryReview.decision === review.decision &&
    summaryReview.reviewed_full_source === true && summaryReport?.id === item.id &&
    summaryReport.revision === item.revision && summaryReport.summary_sha256 === summaryReview.summary_sha256 &&
    summaryReport.source_sha256 === sha256(articleText(candidate.candidate)) &&
    summaryReport.decision === review.decision && summaryReport.reviewed_full_source === true &&
    summaryReview.report_sha256 === sha256(encode(summaryReport)) &&
    (review.decision !== 'pass' || (summaryChecks.every(name => summaryReview.checks?.[name] === true) &&
      Array.isArray(summaryReport.findings) && summaryReport.findings.length === 0)),
    'reading summary is missing an independent full-source review bound to this candidate');
  performanceFields(review);
  const scores = validateRubric(review.scores,new Set(candidate.candidate.paragraphs.flatMap(
    paragraph => paragraph.sentences.map(sentence => sentence.id))),review.decision === 'pass');
  if (review.decision === 'pass') assert(checks.every(check => review.checks?.[check] === true) &&
    Array.isArray(review.similarity_checked) && candidate.similarity.every(id => review.similarity_checked.includes(id)),
    'independent checks or similarity decisions incomplete');
  if (review.decision === 'pass' && candidate.candidate.series && context.manifest.mode === 'production') {
    const {plans} = await loadSerialPlans(context.root);
    const count = candidate.candidate.paragraphs.flatMap(p=>p.sentences).reduce((sum,s)=>sum+s.tokens.length,0);
    validateSerialRecord(candidate.candidate,count,review.serial,plans);
  }
  return {candidate, review, scores};
}

function retainSentenceIds(previous,next) {
  function byText(article) {
    const sentences = new Map();
    for (const {text,id} of article.paragraphs.flatMap(paragraph => paragraph.sentences)) {
      if (!sentences.has(text)) sentences.set(text,[]);
      sentences.get(text).push(id);
    }
    return sentences;
  }
  const after = byText(next);
  for (const [text,[id,...duplicates]] of byText(previous)) {
    if (duplicates.length === 0 && after.get(text)?.length === 1) {
      assert(after.get(text)[0] === id, `unchanged sentence must retain ID: ${id}`);
    }
  }
}

export function diffCandidates(previousEnvelope, nextEnvelope) {
  const previous = previousEnvelope.candidate;
  const next = nextEnvelope.candidate;
  const bodyChanged = articleText(next) !== articleText(previous);

  const oldSentences = previous.paragraphs.flatMap(p => p.sentences);
  const newSentences = next.paragraphs.flatMap(p => p.sentences);

  const changed = { translations: 0, tokens: 0, lemmas: 0, pos: 0, glosses: 0, addedPhrases: 0, modifiedPhrases: 0, bodyChanged, bodySentences: 0 };
  const lines = [];

  if (newSentences.length !== oldSentences.length) {
    lines.push(`- 英文正文结构变更：旧正文 "${articleText(previous)}" → 新正文 "${articleText(next)}"（句数：${oldSentences.length} → ${newSentences.length}）`);
  } else {
    for (let sIdx = 0; sIdx < newSentences.length; sIdx++) {
      const oldS = oldSentences[sIdx];
      const newS = newSentences[sIdx];
      assert.equal(newS.id, oldS.id);

      const changes = [];
      const textChanged = newS.text !== oldS.text;
      if (textChanged) {
        changed.bodySentences++;
        changes.push(`正文：${oldS.text} → ${newS.text}`);
      }

      if (newS.translation_zh !== oldS.translation_zh) {
        changed.translations++;
        changes.push(`句译：${oldS.translation_zh} → ${newS.translation_zh}`);
      }

      if (textChanged) {
        changed.tokens += newS.tokens.length;
        changes.push(`词注重构（${oldS.tokens.length}词 → ${newS.tokens.length}词）：${newS.tokens.map((t, idx) => `${idx + 1}:${t.surface}[${t.lemma}, ${t.pos}, ${t.gloss_zh}]`).join('、')}`);
      } else {
        const tokenChanges = [];
        assert.equal(newS.tokens.length, oldS.tokens.length, `Token count mismatch in ${newS.id}`);
        for (let tIdx = 0; tIdx < newS.tokens.length; tIdx++) {
          const oldT = oldS.tokens[tIdx];
          const newT = newS.tokens[tIdx];
          assert.equal(newT.start, oldT.start);
          assert.equal(newT.end, oldT.end);
          assert.equal(newT.surface, oldT.surface);

          const diffs = [];
          if (newT.lemma !== oldT.lemma) { changed.lemmas++; diffs.push(`词元(${oldT.lemma}→${newT.lemma})`); }
          if (newT.pos !== oldT.pos) { changed.pos++; diffs.push(`词性(${oldT.pos}→${newT.pos})`); }
          if (newT.gloss_zh !== oldT.gloss_zh) { changed.glosses++; diffs.push(`释义(${oldT.gloss_zh}→${newT.gloss_zh})`); }
          if (diffs.length) {
            changed.tokens++;
            tokenChanges.push(`${tIdx + 1}:${newT.surface}[${diffs.join(', ')}]`);
          }
        }
        if (tokenChanges.length) {
          changes.push(`词注：${tokenChanges.join('、')}`);
        }
      }

      const oldPhraseMap = new Map((oldS.phrases || []).map(p => [`${p.start}:${p.end}:${p.surface}`, p.gloss_zh]));
      const newPhraseMap = new Map((newS.phrases || []).map(p => [`${p.start}:${p.end}:${p.surface}`, p.gloss_zh]));
      const phraseChanges = [];
      for (const [key, gloss] of newPhraseMap.entries()) {
        const parts = key.split(':');
        const surface = parts.slice(2).join(':');
        if (!oldPhraseMap.has(key)) {
          changed.addedPhrases++;
          phraseChanges.push(`新增短语 ${surface}（${gloss}）`);
        } else if (oldPhraseMap.get(key) !== gloss) {
          changed.modifiedPhrases++;
          phraseChanges.push(`短语释义 ${surface}（${oldPhraseMap.get(key)} → ${gloss}）`);
        }
      }
      for (const [key, gloss] of oldPhraseMap.entries()) {
        if (!newPhraseMap.has(key)) {
          const parts = key.split(':');
          const surface = parts.slice(2).join(':');
          phraseChanges.push(`移除旧短语 ${surface}（${gloss}）`);
        }
      }
      if (phraseChanges.length) {
        changes.push(phraseChanges.join('；'));
      }

      if (changes.length) {
        lines.push(`- ${newS.id}：${changes.join('；')}`);
      }
    }
  }

  const prevHash = sha256(encode(previousEnvelope));
  const nextHash = sha256(encode(nextEnvelope));

  const diffMarkdown = [
    `# 候选修订差异：${next.title || keyOf(previousEnvelope.candidate)}`,
    '',
    `- 旧候选 \`${prevHash}\``,
    `- 新候选 \`${nextHash}\``,
    `- 修改统计：${changed.bodySentences ? `${changed.bodySentences} 句正文修改，` : ''}${changed.translations} 句译文，${changed.tokens} 个词位（词元 ${changed.lemmas}、词性 ${changed.pos}、释义 ${changed.glosses}），新增短语 ${changed.addedPhrases} 条，修改短语 ${changed.modifiedPhrases} 条`,
    `- 英文正文一致性：${bodyChanged ? `仅 ${changed.bodySentences || 1} 句发生正文修订（其余 ${newSentences.length - (changed.bodySentences || 1)} 句完全一致）` : '完全一致'}。`,
    '',
    '## 逐句修改明细',
    '',
    ...(lines.length ? lines : ['（无字段变更）']),
    ''
  ].join('\n');

  return { prevHash, nextHash, changed, diffMarkdown };
}

async function promote(context,sources,selection) {
  const batchId = transactionId(context.manifest.batch_id,selection);
  const catalog = await readCatalog(context.root);
  const planned = [];
  for (const item of selection ? [selection] : context.manifest.items) {
    const input = item.action === 'withdraw' ? null : await reviewed(context,item);
    assert(input === null || input.review.decision === 'pass', `${item.id}: independent review rejected`);
    planned.push({item,input});
  }
  const inputHash = sha256(encode({version:1, manifest:selection ? selectionHash(context,selection) : context.manifestHash, planned}));
  const existing = catalog.receipts.get(batchId);
  if (existing) {
    assert(existing.input_sha256 === inputHash,'committed batch ID has different input');
    return {state:'committed', replay:true, receipt:existing};
  }

  const selectedIds = new Set(planned.map(({item}) => item.id));
  const byId = new Map();
  const next = new Map(catalog.active);
  const index = duplicateIndex();
  for await (const article of articles(catalog.active)) {
    if (selectedIds.has(article.id)) byId.set(article.id,article);
    else index.add(article);
  }
  for (const {input} of planned) if (input) index.add(input.candidate.candidate);
  const generation = catalog.receipts.size + 1;
  const now = new Date().toISOString().replace(/\.\d{3}Z$/,'Z');
  const temporary = await mkdtemp(join(context.dir,'.promotion-'));
  try {
    const items = [];
    await mkdir(join(temporary,'articles'));
    await mkdir(join(temporary,'reviews'));
    for (const {item,input} of planned) {
      const previous = byId.get(item.id);
      assert(!catalog.retired.has(item.id), `${item.id}: withdrawn ID cannot be reused`);
      if (!input) {
        assert(previous?.revision === item.revision, `${item.id}: stale withdrawal`);
        next.delete(item.id);
        items.push({id:item.id, revision:item.revision, action:item.action, reason:item.reason, operator:item.operator});
        continue;
      }
      const {candidate,review,scores} = input;
      const article = candidate.candidate;
      const summaryReview = review.reading_summary_review;
      const summaryReport = summaryReview.report;
      if (item.action === 'new') assert(!previous && item.revision === 1,'new article needs unused ID and revision 1');
      else assert(previous && item.revision === previous.revision+1 &&
        article.rights.original_work_id === previous.rights.original_work_id &&
        article.source_type === previous.source_type &&
        (article.series?.id === previous.series?.id && article.series?.chapter === previous.series?.chapter),
        'revision must retain article identity and increase revision by one');
      if (item.action === 'revise') retainSentenceIds(previous,article);
      if (external(item)) {
        const source = sources.get(item.original_work_id);
        assert(source?.review.status === 'approved' && candidate.proof &&
          digestPattern.test(candidate.proof.original_sha256) &&
          candidate.proof.source_record_sha256 === sha256(encode(source)), 'external proof changed; restage and review');
      }
      const findings = index.find(article);
      assert(findings.exact.length === 0, `duplicate body: ${findings.exact.join(', ')}`);
      assert(findings.similar.every(id => review.similarity_checked.includes(id)),
        `${item.id}: unreviewed similar articles: ${findings.similar.join(', ')}`);
      const evidenceName = keyOf(item)+'.json';
      const approved = {...article,status:'approved',admitted_at:previous?.admitted_at ?? now,
        review:{...article.review,result:'pass',independent_reviewer_id:review.reviewer_id,
          independent_scores:scores,evidence_ref:'content/rights/'+evidenceName}};
      const raw = encode(approved);
      const evidence = {id:item.id,revision:item.revision,sha256:sha256(raw),admitted_at:approved.admitted_at,
        featured:approved.featured,producer_id:article.review.producer_id,independent_reviewer_id:review.reviewer_id,
        input_sha256:inputHash,candidate_sha256:review.candidate_sha256,producer:candidate.producer,independent:review,
        reading_summary_review:{...summaryReview,revision:item.revision,source_revision:summaryReport.revision,
          source_sha256:summaryReport.source_sha256,article_sha256:sha256(raw),
          summary_sha256:sha256(article.reading_summary_zh),report_sha256:sha256(encode(summaryReport))},
        provenance:candidate.proof};
      const evidenceBytes = encode(evidence);
      const entry = {id:item.id,revision:item.revision,action:item.action,sha256:evidence.sha256,evidence_sha256:sha256(evidenceBytes)};
      const file = join(temporary,'articles',item.id+'.json');
      await writeFile(file,raw);
      await writeFile(join(temporary,'reviews',evidenceName),evidenceBytes);
      next.set(item.id,{...entry,file,reviews:join(temporary,'reviews'),input_sha256:inputHash});
      items.push(entry);
    }
    const validated = await compile({mode:'release', ...compilerInputs(next),sources,
      serialRoot:context.manifest.mode === 'production' ? context.root : undefined,
      seriesFiles:await jsonFiles(join(context.root,'content','series'))});
    const counts = await quotaStatus(context.root,next);
    for (const [level, remaining] of Object.entries(counts.levels_remaining)) {
      assert(remaining >= 0,`approved quota exceeded: ${level}`);
    }
    const receipt = {format_version:1,batch_id:batchId,generation,input_sha256:inputHash,
      committed_at:now,items,approved_total:validated,approved_levels:counts.levels};
    await writeFile(join(temporary,'receipt.json'),encode(receipt));
    await commitDirectory(temporary,catalog,generation);
    return {state:'committed',replay:false,receipt};
  } finally {
    await rm(temporary,{recursive:true,force:true});
  }
}

async function quotaStatus(root,active) {
  const plan = await readJson(join(root,'content','QUOTAS.json'));
  const buckets = [
    ['levels','level',plan.levels],
    ['sources','source_type',plan.source_targets],
    ['topics','primary_topic',plan.topics],
  ];
  const stats = {count:active.size};
  for (const [name,,limits] of buckets) {
    stats[name] = Object.fromEntries(Object.keys(limits).map(value => [value,0]));
  }
  for await (const article of articles(active)) {
    for (const [name,field] of buckets) stats[name][article[field]]++;
  }
  for (const [name,,limits] of buckets) {
    stats[name+'_remaining'] = Object.fromEntries(Object.entries(limits).map(([value,max]) => [value,max-stats[name][value]]));
  }
  return stats;
}

async function status(context) {
  const catalog = await readCatalog(context.root);
  const receipt = catalog.receipts.get(context.manifest.batch_id);
  const items = [];
  for (const item of context.manifest.items) {
    const checkpoint = await optionalJson(itemFile(context,item,'checkpoint'));
    const itemReceipt = catalog.receipts.get(transactionId(context.manifest.batch_id,item));
    const committed = (receipt ?? itemReceipt)?.items.find(entry => entry.id === item.id);
    items.push({id:item.id,revision:item.revision,state:committed ? (committed.action === 'withdraw' ? 'withdrawn' : 'committed') :
      checkpoint?.state ?? 'planned', checkpoint});
  }
  const events = (await readdir(context.dir)).filter(name => name.endsWith('.event.json'));
  let failures = 0, localElapsed = 0;
  for (const name of events) {
    const event = await readJson(join(context.dir,name));
    if (event.failed) failures++;
    localElapsed += event.elapsed_ms;
  }
  const approved = await quotaStatus(context.root,catalog.active);
  const checkpoint = await optionalJson(join(context.dir,'checkpoint.json'));
  return {state:receipt ? 'committed' : checkpoint?.state === 'failed' ? 'failed' : 'staging', checkpoint, receipt, items,
    measurements:{attempts:events.length,failures,local_elapsed_ms:localElapsed,failure_rate:events.length ? failures/events.length : null},
    approved};
}

export async function runBatch(root,command,batchId,id,{allowSmall = false} = {}) {
  const context = await openBatch(root,batchId,allowSmall);
  if (command === 'status') return status(context);
  assert(['prepare','stage','review','promote'].includes(command), 'invalid batch command');
  const item = command === 'promote' && !id ? null : selected(context,id);
  const start = performance.now();
  let outcome, failure;
  try {
    const sources = await loadSources(join(root,'content','rights','sources.json'));
    if (command === 'prepare') {
      const prepared = await draftInput(context,item);
      await sourceProof(context,item,prepared.draft,sources);
      await atomicJson(itemFile(context,item,'tokens'),{selection_sha256:selectionHash(context,item),draft_sha256:prepared.draftHash,sentences:prepared.sentences});
      outcome = {state:'prepared',draft_sha256:prepared.draftHash};
    } else if (command === 'stage') outcome = await stage(context,item,sources);
    else if (command === 'review') {
      const result = await reviewed(context,item);
      outcome = {state:result.review.decision === 'pass' ? 'reviewed' : 'rejected',reason:result.review.reason,
        candidate_sha256:result.review.candidate_sha256};
    } else outcome = await promote(context,sources,item);
  } catch (error) {
    failure = error;
    outcome = {state:'failed',reason:error.message};
  }
  const checkpoint = {command,article_id:id ?? null,at:new Date().toISOString(),elapsed_ms:Math.round(performance.now()-start),
    ...outcome,failed:Boolean(failure) || outcome.state === 'rejected'};
  if (item) await atomicJson(itemFile(context,item,'checkpoint'),checkpoint);
  else await atomicJson(join(context.dir,'checkpoint.json'),checkpoint);
  await atomicJson(join(context.dir,randomUUID()+'.event.json'),checkpoint);
  if (failure) throw failure;
  return outcome;
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const [, , command,batchId,id,...extra] = process.argv;
  assert(extra.length === 0 && (command === 'status' ? !id : command === 'promote' || !!id),
    'usage: produce.mjs <prepare|stage|review> <batch> <article> or promote <batch> [article] or status <batch>');
  const root = process.cwd();
  await mkdir(join(root,'content','staging'),{recursive:true});
  console.log(JSON.stringify(await runBatch(root,command,batchId,id),null,2));
}
