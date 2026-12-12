import { updates } from './updates-data';
import { Landscape } from './Landscape';
import { ArticleCard, topics } from './ArticleCard';
import { Icon } from './Icon';
import { useEffect, useMemo, useState } from 'react';
import { all, isTemporary } from './storage';
import type { Progress } from './storage';
import { createContentLoader } from './core/content/load';
import type { Entry, SeriesSummary } from './core/content/types';

const levels = ['全部', 'A2/B1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const explorePageSize = 24;

export function Home() {
  const [recent, setRecent] = useState<Progress[]>([]);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => { const refresh = () => { setTemporary(isTemporary()); void all('progress').then(items => setRecent(items.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)))); }; refresh(); window.addEventListener('reading-storage-change', refresh); return () => window.removeEventListener('reading-storage-change', refresh); }, []);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('全部');
  const [topic, setTopic] = useState('全部');
  const [visibleLimit, setVisibleLimit] = useState(explorePageSize);

  useEffect(() => {
    let active = true;
    const base = new URL(import.meta.env.BASE_URL + 'content/', document.baseURI);
    createContentLoader(base).loadManifest().then(result => {
      if (active) { setEntries(result.articles); setSeries(result.series); setError(false); }
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [attempt]);

  const matches = useMemo(() => {
    if (!entries) return [];
    const needle = query.trim().toLocaleLowerCase();
    return entries.filter(item => (level === '全部' || (level === 'A2/B1' ? ['A2', 'B1'].includes(item.level) : item.level === level)) &&
      (topic === '全部' || item.primary_topic === topic) &&
      (!needle || [item.title_en, item.title_zh, ...item.tags].some(text => text.toLocaleLowerCase().includes(needle))));
  }, [entries, query, level, topic]);
  const visible = matches.slice(0, visibleLimit);
  const latest = recent.map(item => entries?.find(entry => entry.id === item.articleId)).find(Boolean);
  const featured = entries?.filter(item => item.featured).slice(0, 6);

  return <main id="main" tabIndex={-1}>
    <section className="hero" id="top">
      <Landscape />
      <div className="hero-copy">
        <h1>阅读不必赶路。<br />故事会等你。</h1>
        <p>从一篇感兴趣的英文故事开始。</p>
        {latest ? <a className="primary" href={`#/article/${latest.id}`}><Icon name="bookmark" size={17} />继续阅读<span>{latest.title_en}</span></a> :
          <a className="primary" href="#/library"><Icon name="book" size={18} />探索书库<Icon name="arrow" size={17} /></a>}
      </div>
    </section>
    {temporary && <p role="alert">本机存储不可用，当前仅为临时记录，关闭后可能丢失。</p>}
    <section className="section" id="explore">
      <div className="section-heading"><div className="explore-title"><h2>探索文章</h2>
          {updates[0]?.notice && <a href="#/updates">{updates[0].notice}<Icon name="arrow" size={15} /></a>}
        </div>
        {!!featured?.length && <a className="secondary" href="#featured">编辑精选</a>}
        {series.length>0 && <a className="secondary" href="#series">连载故事</a>}
        <label className="search-box"><Icon name="search" /><input aria-label="搜索文章" id="search" className="search" type="search" value={query} onChange={event=>{setQuery(event.target.value);setVisibleLimit(explorePageSize);}} placeholder="搜索中英文标题或标签" /></label>
      </div>
      <div className="filter-group" role="group" aria-label="选择难度"><span>难度</span>{levels.map(item => <button key={item} className={level === item ? 'filter active' : 'filter'} aria-pressed={level === item} onClick={() => { setLevel(item); setVisibleLimit(explorePageSize); }}>{item === 'A2/B1' ? '推荐 A2/B1' : item}</button>)}</div>
      <div className="filter-group" role="group" aria-label="选择题材"><span>题材</span><button className={topic === '全部' ? 'filter active' : 'filter'} aria-pressed={topic === '全部'} onClick={() => { setTopic('全部'); setVisibleLimit(explorePageSize); }}>全部题材</button>{Object.entries(topics).map(([key, label]) => <button key={key} className={topic === key ? 'filter active' : 'filter'} aria-pressed={topic === key} onClick={() => { setTopic(key); setVisibleLimit(explorePageSize); }}>{label}</button>)}</div>
      {error ? <div className="empty" role="alert">文章目录暂时无法加载。 <button onClick={() => { setError(false); setAttempt(attempt + 1); }}>重试</button></div> : entries === null ? <p className="empty">正在加载文章目录…</p> : entries.length === 0 ? <p className="empty">书架正在准备中，文章通过审核后会出现在这里。</p> : matches.length === 0 ? <p className="empty">没有找到符合条件的文章。试试其他关键词或条件。</p> : <>
        <p aria-live="polite">已显示 {visible.length} / 共 {matches.length} 篇</p>
        <div className="article-grid">{visible.map(item => <ArticleCard key={item.id} item={item} home />)}</div>
        {matches.length > explorePageSize && <div className="pagination"><button className="filter" type="button" disabled={visible.length === matches.length} onClick={() => setVisibleLimit(limit => limit + explorePageSize)}>{visible.length === matches.length ? '已显示全部' : '显示更多'}</button></div>}
      </>}
    </section>{!!featured?.length && <section className="section" aria-labelledby="featured"><h2 id="featured">编辑精选</h2><div className="article-grid">{featured.map(item => <ArticleCard key={item.id} item={item} home />)}</div></section>}{series.length>0 && <section className="section" id="series"><div className="section-heading"><div><p className="kicker">故事还在继续</p><h2>连载故事</h2></div><p>跟随熟悉的角色，走进下一个章节。</p></div><div className="article-grid">{series.slice(0, 6).map(item => <article className="article-card" key={item.id}><span className="tag">连载</span><h3>{item.title}</h3><p>{item.synopsis_zh}</p><p><a className="secondary" href={`#/series/${item.id}`}>查看连载章节 →</a></p></article>)}</div></section>}
    </main>;
}
