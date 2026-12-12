import type { Entry } from './core/content/types';
import { Icon } from './Icon';

export const topics: Record<string,string> = { school:'校园与青春', technology:'科技与未来', mystery:'悬疑与推理', adventure:'科幻与冒险', history:'历史与文化', daily_life:'日常生活', psychology_science:'心理与科学', literature:'童话与文学' };
export const sources: Record<string,string> = {licensed_original:'授权原版', licensed_adaptation:'授权改编', ai_original:'原创', original_serial:'原创连载'};

export function ArticleCard({item,home=false}:{item:Entry;home?:boolean}) {
  const Heading=home?'h3':'h2';
  return <article className="article-card">
    <div className="meta"><span className="tag" data-level={item.level[0]}>{item.level}</span>{topics[item.primary_topic]}
      <span className="duration"><Icon name="clock" size={15} />约 {Math.max(1,Math.ceil(item.word_count/150))} 分钟</span>
    </div>
    <Heading lang="en"><a href={`#/article/${item.id}`}>{item.title_en}</a></Heading>
    <p className="translation">{item.title_zh}</p>
    <details className="synopsis"><summary><span>{item.summary_zh}</span></summary></details>
    <small>{item.word_count} 词 · {sources[item.source_type]}
      {item.series && <a href={`#/series/${item.series.id}`}>查看连载</a>}
    </small>
  </article>;
}
