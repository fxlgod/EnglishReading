
import { updates } from './updates-data';

export function Updates() {

  return <main id="main" className="library-main" tabIndex={-1}>
      <section className="section"><h1>更新日志</h1>
        {updates.length === 0 ? <p>暂无发布记录。</p> : <ol className="personal-list update-list">
          {updates.map(update => <li key={`${update.version}-${update.date}-${update.title}`}>
            <article>
              <p className="tag"><time dateTime={update.date}>{update.date}</time> · {update.version} · {update.articleCount} 篇</p>
              <h2>{update.title}</h2>
              <p>{update.body}</p>
            </article>
          </li>)}
        </ol>}
      </section>
    </main>;
}
