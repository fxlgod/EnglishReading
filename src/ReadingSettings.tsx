import { Icon } from './Icon';
import { themes, useSettings } from './theme';
import type { Preferences, Theme } from './theme';

function Fields({withTheme}: {withTheme:boolean}) {
  const {values,ready,update}=useSettings();
  return <div className="settings-fields">
      <label>字号 <select aria-label="字号" disabled={!ready} value={values.fontSize} onChange={e => update('fontSize',Number(e.target.value))}>{![16,20,24,30].includes(values.fontSize) && <option value={values.fontSize}>{values.fontSize}px</option>}<option value="16">小</option><option value="20">标准</option><option value="24">大</option><option value="30">特大</option></select></label>
      <label>行距 <select aria-label="行距" disabled={!ready} value={values.lineHeight} onChange={e => update('lineHeight',Number(e.target.value))}>{![1.5,1.95,2.3].includes(values.lineHeight) && <option value={values.lineHeight}>{values.lineHeight}</option>}<option value="1.5">紧凑</option><option value="1.95">标准</option><option value="2.3">宽松</option></select></label>
      <label>阅读宽度 <select aria-label="阅读宽度" disabled={!ready} value={values.readingWidth} onChange={e => update('readingWidth',Number(e.target.value))}>{![48,68,80].includes(values.readingWidth) && <option value={values.readingWidth}>{values.readingWidth}</option>}<option value="48">窄</option><option value="68">标准</option><option value="80">宽</option></select></label>
      {withTheme && <label>主题<select aria-label="阅读主题" disabled={!ready} value={values.theme} onChange={e=>update('theme',e.target.value as Preferences['theme'])}>
        {Object.entries(themes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>}
    </div>;
}

export function ReadingSettings() {
  return <details className="reading-settings"><summary><Icon name="settings" size={17} />阅读设置</summary><Fields withTheme /></details>;
}

export function Settings() {
  const {values,ready,update}=useSettings();
  const theme=values.theme;
  return <main tabIndex={-1} className="section settings-page">
    <h1>设置</h1>
    <h2>界面主题</h2>
    <div className="swatches">{(Object.keys(themes) as Theme[]).map(key=>
      <button key={key} data-theme={key} disabled={!ready} aria-pressed={theme===key} onClick={()=>update('theme',key)}>
        <span aria-hidden="true">Aa</span>{themes[key]}{theme===key && <Icon name="check" size={17} />}
      </button>)}</div>
    <h2>阅读排版</h2>
    <Fields withTheme={false} />
    <p className="sample" lang="en" style={{fontSize:values.fontSize,lineHeight:values.lineHeight,maxWidth:values.readingWidth+'ch'}}>The first light of morning fell across the open book. Outside, a small bird was singing.</p>
    <label className="focus-pref"><input type="checkbox" disabled={!ready} checked={values.focus} onChange={e=>update('focus',e.target.checked)} />专注阅读模式</label>
    <p className="note">阅读文章和小说时隐藏导航和辅助信息。偏好自动保存在当前浏览器中。</p>
    <h2>本机数据</h2>
    <div className="local-links"><a href="#/privacy">数据与隐私设置 <Icon name="arrow" /></a><a href="#/offline">离线阅读 <Icon name="arrow" /></a></div>
  </main>;
}
