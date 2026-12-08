type Update = {
  version: string;
  date: string;
  title: string;
  body: string;
  articleCount: number;
};

// Add entries after verifying a public deployment, newest first.
export const updates: readonly Update[] = [{
  version: 'v0.5.0 Beta',
  date: '2026-12-08',
  title: '网络小说书库扩充至3部',
  body: '网络小说书库由1部扩充至3部，新增两部完整英语小说：《The Thirteenth Bell》（A2–B1，悬疑冒险，10章）讲述一段围绕电车铃声展开的查证之旅；《The Message Beyond Tomorrow》（B1–B2，科幻悬疑，12章）带读者追查一则来自档案的时间谜题。两部作品均已完成语言质量、中文译注与跨章节连续性审核，并通过必要工程验证。阅读时可使用点词释义、句子及全文翻译、朗读和章节进度保存与恢复。原有100篇分级阅读、30篇高考综合填空（共300题）继续保留。',
  articleCount: 100,
}, {
  version: 'v0.4.0 Beta',
  date: '2026-12-04',
  title: '高考综合填空扩充至30篇',
  body: '高考综合填空由5篇扩充至30篇，新增25篇、250道题，累计300道。新增题目覆盖谓语时态语态与主谓一致、非谓语、词形变化、形容词副词与比较、代词和冠词、介词搭配及定语从句、名词性从句、状语从句等；难度分为基础5篇、标准15篇、进阶5篇。题目提供自动判分、答案与解析，并配有全文翻译和词汇译注。新增题目均通过独立盲解、答案歧义、翻译译注及工程审核。分级阅读继续收录100篇。',
  articleCount: 100,
}, {
  version: 'v0.3.0 Beta',
  date: '2026-12-03',
  title: '100篇里程碑版本上线',
  body: '正式阅读文章现已达到100篇，覆盖A1至C1等级（A1 14篇、A2 20篇、B1 40篇、B2 24篇、C1 2篇）。每篇都提供逐词语境释义和逐句中文翻译；浏览器原生朗读、阅读记录、生词本、收藏、数据导入导出及离线阅读功能继续可用。',
  articleCount: 100,
}, {
  version: 'v0.2.0 Beta',
  date: '2026-11-25',
  title: '语法填空和小说专区上线',
  body: '现在可以练习首批5套高中英语语法填空（共50空），也可以阅读科幻小说《The Relay》第一章的3个连续阅读单元。分级书库现有42篇文章。小说继续提供点词、译文、朗读和续读功能，语法填空交卷后可查看成绩与解析。',
  articleCount: 42,
}, {
  version: 'v0.1.0 Beta',
  date: '2026-11-22',
  title: 'EnglishReading 初始公测版上线！',
  body: 'EnglishReading 正式开启公开测试啦！目前网站已经收录42篇经过审核的英语分级阅读文章，覆盖A1至B2难度。你可以使用点词翻译、句子翻译、朗读、生词本和阅读进度等功能。接下来会持续增加文章、修复问题并优化阅读体验。感谢体验，祝阅读愉快！',
  articleCount: 42,
}];
