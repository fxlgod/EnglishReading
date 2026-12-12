import { Icon } from './Icon';
import { extensionPersonalStore as store } from './core/extensions/personal-store';
import type { ExtensionWord } from './core/extensions/personal-contract';
import { personalKey } from './core/extensions/personal-contract';
import { useEffect, useState } from 'react';
import { all, isTemporary, remove } from './storage';
import type { Progress, Vocab, Favorite } from './storage';
import { createContentLoader } from './core/content/load';
import type { Entry } from './core/content/types';

export function Personal({wordsOnly=false}:{wordsOnly?:boolean}) {
  const [more,setMore]=useState<ExtensionWord[]>([]);
  const [warning,setWarning]=useState('');
  useEffect(()=>{
    let active=true;
    void store.snapshot().then(({records,status})=>{
      if (!active) return;
      setMore(records.vocab);
      if (status.mode==='temporary') setWarning(status.warning);
    },error=>{if (active) setWarning(String(error));});
    return ()=>{active=false;};
  },[]);
  async function forget(item:Vocab|ExtensionWord) {
    if ('articleId' in item) return remove('vocab',item.id);
    try {
      const status=await store.remove('vocab',item);
      if (status.mode==='temporary') setWarning(status.warning);
      setMore(words=>words.filter(word=>word!==item));
    } catch (cause) {setWarning(String(cause));}
  }
  const [progress, setProgress] = useState<Progress[]>([]);
  const [vocab, setVocab] = useState<Vocab[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState(false);
  const [temporary, setTemporary] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    let active = true;
    const refresh = () => {
      setTemporary(isTemporary());
      void Promise.all([all('progress'), all('vocab'), all('favorites')]).then(([p, v, f]) => {
        if (active) { setProgress(p.sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))); setVocab(v); setFavorites(f); }
      });
    };
    refresh(); window.addEventListener('reading-storage-change', refresh);
    createContentLoader(new URL(import.meta.env.BASE_URL + 'content/', document.baseURI)).loadManifest()
      .then(manifest => { if (active) setEntries(manifest.articles); }).catch(() => { if (active) setError(true); });
    return () => { active = false; window.removeEventListener('reading-storage-change', refresh); };
  }, []);
  const title = (id: string) => entries?.find(entry => entry.id === id)?.title_en;
  const words = [...vocab,...more].sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const filtered = words.filter(item => [item.surface, item.lemma, item.gloss, item.sentence].some(text => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  return <main tabIndex={-1} className="library-main personal"><section className="section">
      <h1>{wordsOnly?'生词本':'我的阅读'}</h1>
      {!wordsOnly && <>
      <div className="local-links"><a href="#/privacy">数据与隐私设置 <Icon name="arrow" /></a><a href="#/offline">离线阅读 <Icon name="arrow" /></a></div>
      <p className="note">记录仅保存在此浏览器中。清除浏览器数据前，请先备份。</p>
      </>}
      {temporary && <p role="alert">本机存储不可用，当前仅为临时记录，关闭页面后可能丢失。请检查浏览器存储设置。</p>}
      {error && <p role="alert">文章目录暂不可用，已保留本机记录。</p>}
      {!wordsOnly && <><h2>最近阅读</h2>{progress.length === 0 ? <p className="empty">还没有阅读记录。</p> : <ul className="personal-list">{progress.map(item => <li key={item.articleId}>{title(item.articleId) ? <a href={`#/article/${item.articleId}`}>{title(item.articleId)}</a> : <span>文章已不可用（{item.articleId}）</span>} <span className="progress-state">{item.completed ? '已读' : '继续阅读'}</span></li>)}</ul>}
      <h2>收藏文章</h2>{favorites.length === 0 ? <p className="empty">还没有收藏文章。</p> : <ul className="personal-list">{favorites.map(item => <li key={item.articleId}>{title(item.articleId) ? <a href={`#/article/${item.articleId}`}>{title(item.articleId)}</a> : <span>文章已不可用（{item.articleId}）</span>} <button className="filter" onClick={() => { void remove('favorites',item.articleId); }}>取消收藏</button></li>)}</ul>}
      <h2>生词本</h2></>}
      {warning && <p role="alert">{warning}</p>}
      <div className="section-heading">
        <label className="search-box"><Icon name="search" /><input id="vocab-search" aria-label="检索生词或释义" placeholder="搜索生词、释义或例句" className="search" type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <span className="note">共 {filtered.length} 条</span>
      </div>
      {filtered.length===0 ? <div className="empty word-empty">
        <Icon name="bookmark" size={30} />
        {words.length ? <p>没有找到匹配的生词。</p> : <>
          <p>还没有收藏生词或短语。</p>
          <p>阅读时点按英文单词，选择“加入生词本”，就能连同例句一起保存。</p>
          <a className="primary" href="#/library">去书库 <Icon name="arrow" /></a>
        </>}
      </div> : <ul className="personal-list words">{filtered.map(item=>{
        return <li key={'articleId' in item?item.id:personalKey(item)}>
          <strong lang="en">{item.surface}</strong> · {item.pos} · {item.gloss}
          <p lang="en">{item.sentence}</p>
          <div>{'articleId' in item ? title(item.articleId) ? <a href={`#/article/${item.articleId}`}>{title(item.articleId)}</a> : '来源文章已不可用' :
            item.source.kind==='chapter' ? <a href={`#/novel/${item.source.workId}/${item.source.id}`}>返回小说章节</a> : <a href={`#/grammar/${item.source.id}`}>返回填空练习</a>}
            <button className="filter" onClick={()=>void forget(item)}>删除 {item.surface}</button>
          </div>
        </li>;
      })}</ul>}
    </section></main>;
}
