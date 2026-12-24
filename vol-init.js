/* 多年级数据扩展机制：保持七年级上册原有数据完全兼容 */
const pendingGrades = [];

function registerGrade(grade) {
  pendingGrades.push(grade);
}

/* 紧凑构造函数，供各年级数据文件使用 */
function U(id, title, intro, goals, lessons, workshop) {
  return { id, title, intro, goals, lessons, workshop };
}
function L(id, number, title, meta, summary, steps, points, prompts, kps, extra) {
  return {
    id, number, title, meta, summary,
    structure: steps.map(([label, focus]) => ({ label, focus })),
    keyPoints: points.map(([t, level, content, tip]) => point(t, level, content, tip)),
    prompts, knowledgeIds: kps, extra
  };
}
function W(title, steps, checklist) {
  return workshop(title, steps, checklist);
}
function KP(id, subjectId, label) {
  return { id, subjectId, label };
}

/* 英语单元快捷构造：自动生成一个单元的三节课与单元级词汇/短语/语法内容 */
function engUnit(unitId, title, theme, questionA, questionB, vocab, phrases, grammar, kps) {
  const kpList = kps || ["en-kp-vocabulary", "en-kp-question"];
  const lessons = [
    L(`${unitId}-a`, "A", `Section A · ${questionA}`, "听说与词汇 · 30分钟",
      `围绕问题“${questionA}”学习主题词汇与基本句型，能够进行简单的问答交流。`,
      [["问题导入", "借助图片与听力理解单元主题"], ["词汇句型", "掌握核心单词与问答结构"], ["同伴对话", "替换关键词进行口语输出"]],
      [["主题词汇", "核心", `本课集中学习与 ${title} 相关的核心词汇和表达。`, "按主题归类记忆，并配例句朗读。"],
       ["核心问答", "重点", `能运用本课句型回答：${questionA}`, "先判断疑问词，再套用完整答句。"]],
      [`用 2–3 句话回答：${questionA}`, "听读 Section A，圈出本课核心词汇。"],
      kpList),
    L(`${unitId}-b`, "B", `Section B · ${questionB}`, "阅读与写作 · 35分钟",
      `通过阅读语篇深化对“${title}”主题的理解，并完成相关书面表达。`,
      [["读前预测", "根据标题与图片预测内容"], ["语篇阅读", "获取主旨与细节信息"], ["迁移写作", "仿写一篇短文表达观点"]],
      [["阅读策略", "核心", "先抓主旨句，再定位细节信息，最后体会作者态度。", "答题时先审题，再回原文找依据。"],
       ["主题表达", "重点", `围绕“${questionB}”组织连贯表达。`, "写作时先列提纲，再使用本单元短语。"]],
      [`概括阅读语篇的主旨并找出 2 个细节。`, `围绕“${questionB}”写 3–5 句话。`],
      kpList),
    L(`${unitId}-p`, "P", "Project · 综合实践与反思", "项目输出 · 20分钟",
      "综合运用本单元词汇、语法与表达完成项目任务，并进行自我评价。",
      [["任务规划", "明确项目要求与分工"], ["合作完成", "运用目标语言整理成果"], ["展示评价", "对照标准自查并互评"]],
      [["综合运用", "核心", "把本单元的词、句、语法放进真实情境中输出。", "先写草稿，再检查时态与拼写。"]],
      ["列出本单元最需要巩固的 5 个单词或短语。", "用一段话介绍本项目的成果。"],
      kpList)
  ];
  return {
    unit: U(unitId, title, theme,
      ["掌握本单元核心词汇与常用短语", "理解并运用本单元重点语法", "围绕主题进行听说读写综合表达"],
      lessons,
      W(`单元项目 · ${title}`, ["梳理核心单词与短语", "用重点语法各造 2 句", "完成项目任务并展示"], ["词汇拼写正确", "语法使用准确", "表达完整连贯"])),
    deep: engContent(vocab, phrases, grammar)
  };
}

/* 数学章节快捷构造：把概念、公式、例题放在单元级，供本章所有课共享 */
function mathChapter(unitId, title, intro, lessons, concepts, formulas, examples, kps) {
  return {
    unit: U(unitId, title, intro,
      ["理解本章核心概念与定理", "掌握公式法则与运算步骤", "能解决相应实际与几何问题"],
      lessons,
      W(`数学活动 · ${title}`, ["整理本章概念与公式", "独立完成基础与提升题", "归纳易错点并订正"], ["概念准确", "步骤规范", "结果检验"])),
    deep: mathContent(concepts, formulas, examples)
  };
}

function finalizeCatalog() {
  catalog.volumes = [
    { id: "7a", grade: "七年级", term: "上册", label: "七年级上册" }
  ];

  catalog.subjects.forEach(subject => {
    subject.volumes = [{ id: `${subject.id}-7a`, volumeId: "7a", label: "七年级上册", units: subject.units }];
  });

  pendingGrades.forEach(grade => {
    catalog.volumes.push({ id: grade.id, grade: grade.grade, term: grade.term, label: grade.label });
    catalog.subjects.forEach(subject => {
      const raw = grade.subjects[subject.id] || [];
      const units = raw.map(item => {
        const unit = item && item.unit ? item.unit : item;
        if (item && item.deep) deepContent.units[unit.id] = item.deep;
        return { ...unit, volumeId: grade.id };
      });
      subject.volumes.push({ id: `${subject.id}-${grade.id}`, volumeId: grade.id, label: grade.label, units });
    });
    (grade.knowledgePoints || []).forEach(kp => catalog.knowledgePoints.push(kp));
    (grade.questions || []).forEach(q => questionBank.push(q));
    if (grade.deep) {
      Object.assign(deepContent.lessons, grade.deep.lessons || {});
      Object.assign(deepContent.units, grade.deep.units || {});
    }
  });

  catalog.subjects.forEach(subject => {
    subject.units = subject.volumes.flatMap(volume => volume.units);
    subject.units.forEach(unit => {
      unit.subjectId = subject.id;
      unit.volumeId = unit.volumeId || "7a";
      if (!unit.goals) unit.goals = ["掌握基础概念", "梳理知识结构", "完成同步训练"];
      if (!unit.workshop) unit.workshop = W(`${unit.title} · 综合任务`, ["梳理本单元核心知识", "完成基础与提升练习", "整理错题并复盘"], ["概念是否清楚", "能否独立解题", "错题是否订正"]);
      unit.lessons.forEach((lesson, index) => {
        lesson.subjectId = subject.id;
        lesson.unitId = unit.id;
        lesson.volumeId = unit.volumeId;
        lesson.number = lesson.number || String(index + 1).padStart(2, "0");
        if (!lesson.keyPoints || !lesson.keyPoints.length) {
          lesson.keyPoints = [point("核心内容", "核心", lesson.summary, "结合教材与深度内容自主学习。")];
        }
        if (!lesson.structure || !lesson.structure.length) {
          lesson.structure = [{ label: "学习理解", focus: "把握本课核心概念与思路" }, { label: "巩固应用", focus: "完成同步练习并订正" }];
        }
        if (!lesson.prompts || !lesson.prompts.length) {
          lesson.prompts = ["用自己的话概括本课要点。", "完成本课同步训练并检查错题。"];
        }
        if (!lesson.knowledgeIds) lesson.knowledgeIds = [];
      });
    });
  });

  const lessonVolume = new Map();
  catalog.subjects.forEach(subject => subject.units.forEach(unit => unit.lessons.forEach(lesson => lessonVolume.set(lesson.id, unit.volumeId))));
  questionBank.forEach(question => {
    question.volumeId = lessonVolume.get(question.lessonId) || "7a";
  });

  catalog.meta.grade = "七至九年级";
  catalog.meta.volume = "全六册";
  catalog.meta.scopeNote = "七年级上下册 · 八年级上下册 · 九年级上下册 · 语文 / 数学 / 英语 / 道德与法治 / 历史 / 地理 / 生物";
  catalog.meta.editionNote = "语文、道德与法治、历史依据统编版目录；数学、英语、地理、生物依据人教版目录。九年级下册按2027春新教材目录编排。";
  catalog.meta.copyrightNote = "系统收录目录、公版古诗文原文与翻译、原创讲解、概念公式、单词短语、小四门知识清单与原创训练题；仍受版权保护的现代文与译本仅提供短句精读卡，不收录整篇原文。";
  catalog.meta.version = "v1.0";
}
