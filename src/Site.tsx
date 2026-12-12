import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { all, isTemporary, put } from './storage';
import { initial, isTheme, SettingsContext, useSettings } from './theme';
import type { Preferences } from './theme';
import { Icon } from './Icon';
import { updates } from './updates-data';
import './style.css';

const links = [
  ['#/', '首页'], ['#/library', '文章书库'], ['#/novels', '网络小说'],
  ['#/grammar', '综合填空'], ['#/vocab', '生词本'], ['#/personal', '我的阅读'],
];

function Header({page, dark}: {page:string; dark:boolean}) {
  const {ready, update} = useSettings();
  const toggle = dark ? '切换到浅色模式' : '切换到深色模式';
  return <header className="header"><div className="mast">
    <a className="brand" href="#/">
      <svg aria-hidden="true" viewBox="0 0 44 40" width="42" height="38" fill="currentColor">
        <circle cx="22" cy="9" r="6" fill="var(--sun)" />
        <path d="M5 8Q15 9 21 18V34Q15 27 5 26ZM39 8Q29 9 23 18V34Q29 27 39 26Z"/>
        <path d="M1 13h2v15q10 1 17 8-10-5-19-4ZM43 13h-2v15q-10 1-17 8 10-5 19-4Z"/>
      </svg>English Reading
    </a>
    <nav aria-label="页面导航">{links.map(([href,label]) =>
      <a key={href} href={href} aria-current={href===page?'page':undefined}>{label}</a>)}</nav>
    <div className="tools">
      <button className="theme" disabled={!ready} aria-label={toggle} title={toggle} onClick={()=>update('theme',dark?'light':'dark')}><Icon name={dark?'sun':'moon'} /></button>
      <a aria-label="设置" title="设置" href="#/settings" aria-current={page==='#/settings'?'page':undefined}><Icon name="settings" /></a>
    </div>
  </div></header>;
}

export function Site({hash,children}:{hash:string;children:ReactNode}) {
  const [values,setValues] = useState(initial);
  const [ready,setReady] = useState(false);
  const [temporary,setTemporary] = useState(isTemporary);
  const anchor = useRef<{element:HTMLElement;top:number} | null>(null);
  useEffect(()=>{
    async function load() {
      const next = {...initial};
      for (const {id,value} of await all('settings')) {
        if (id==='fontSize' && typeof value==='number' && value>=12 && value<=48) next.fontSize=value;
        if (id==='lineHeight' && typeof value==='number' && value>=1 && value<=3) next.lineHeight=value;
        if (id==='readingWidth' && typeof value==='number' && value>=40 && value<=90) next.readingWidth=value;
        if (id==='theme' && isTheme(value)) next.theme=value==='system'?'light':value;
        if (id==='focus' && typeof value==='boolean') next.focus=value;
      }
      setValues(next);
      setReady(true);
    }
    function status() { setTemporary(isTemporary()); }
    window.addEventListener('reading-storage-change',status);
    window.addEventListener('reading-settings-restored',load);
    void load();
    return ()=>{
      window.removeEventListener('reading-storage-change',status);
      window.removeEventListener('reading-settings-restored',load);
    };
  },[]);
  async function update<K extends keyof Preferences>(id:K,value:Preferences[K]) {
    // Only reflect a preference once its IndexedDB transaction (or temporary write) completes.
    await put('settings',{id,value,updatedAt:new Date().toISOString()});
    const element = [...document.querySelectorAll<HTMLElement>('[data-sentence-id]')].find(el=>el.getBoundingClientRect().bottom>100);
    if (element && element.getBoundingClientRect().top<innerHeight && window.scrollY>0) anchor.current={element,top:element.getBoundingClientRect().top};
    setValues(previous=>({...previous,[id]:value}));
  }
  useLayoutEffect(()=>{
    if (anchor.current) {
      const {element,top}=anchor.current;
      window.scrollBy({top:element.getBoundingClientRect().top-top,behavior:'instant'});
      anchor.current=null;
    }
  },[values]);
  useLayoutEffect(()=>{
    if (hash.startsWith('#/') || !hash) window.scrollTo({top:0,behavior:'instant'});
  },[hash]);
  const route = hash.split(/[/?]/)[1];
  const page = !route ? '#/' : ['article','series'].includes(route) ? '#/library' : route==='novel' ? '#/novels' : '#/'+route;
  const theme=values.theme;
  return <SettingsContext.Provider value={{values,ready,update}}>
    <div className="app" data-theme={theme} style={{'--column':values.readingWidth+'ch'} as CSSProperties}>
      <a className="skip" href="#main" onClick={event=>{event.preventDefault();document.querySelector('main')?.focus();}}>跳到主要内容</a>
      <Header page={page} dark={theme==='dark'} />
      {temporary && <div className="storage-warning" role="status">存储不可用，界面偏好只在当前页面有效。</div>}
      {children}
      <footer className="site-footer"><span>English Reading</span><a href="#/updates">更新日志{updates[0] && ` · ${updates[0].version}`}</a><a href="#/licenses">来源与许可</a></footer>
    </div>
  </SettingsContext.Provider>;
}
