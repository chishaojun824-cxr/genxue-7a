/* 课程内容扩充层：在 finalizeCatalog() 之后运行，统一丰富内容脉络、重难点精讲、自练任务与单元任务 */
const MINOR_SUBJECT_IDS = ["morality", "history", "geography", "biology"];
function isMinorSubject(subject) {
  return MINOR_SUBJECT_IDS.indexOf(subject.id) !== -1;
}

function enrichCatalog() {
  if (catalog.__enriched) return;
  catalog.__enriched = true;

  catalog.subjects.forEach(subject => {
    subject.units.forEach(unit => {
      enrichUnitWorkshop(unit, subject);
      unit.lessons.forEach(lesson => {
        const deep = getDeepForLesson(lesson, unit, subject);
        enrichLessonStructure(lesson, unit, subject, deep);
        enrichLessonKeyPoints(lesson, unit, subject, deep);
        enrichLessonPrompts(lesson, unit, subject, deep);
      });
    });
  });
}

function getDeepForLesson(lesson, unit, subject) {
  const lessonDeep = deepContent.lessons[lesson.id] || {};
  const unitDeep = deepContent.units[unit.id] || {};
  if (subject.id === "chinese") {
    return {
      source: lessonDeep.source || null,
      study: lessonDeep.study || [],
      concepts: lessonDeep.concepts || [],
      vocabulary: lessonDeep.vocabulary || [],
      phrases: lessonDeep.phrases || [],
      grammar: lessonDeep.grammar || [],
      formulas: lessonDeep.formulas || [],
      examples: lessonDeep.examples || []
    };
  }
  return {
    source: lessonDeep.source || null,
    study: lessonDeep.study || [],
    concepts: lessonDeep.concepts || unitDeep.concepts || [],
    formulas: lessonDeep.formulas || unitDeep.formulas || [],
    examples: lessonDeep.examples || unitDeep.examples || [],
    vocabulary: lessonDeep.vocabulary || unitDeep.vocabulary || [],
    phrases: lessonDeep.phrases || unitDeep.phrases || [],
    grammar: lessonDeep.grammar || unitDeep.grammar || [],
    confusions: lessonDeep.confusions || unitDeep.confusions || [],
    tables: lessonDeep.tables || unitDeep.tables || [],
    template: lessonDeep.template || unitDeep.template || []
  };
}

function uniquePush(list, entry) {
  if (!list) return;
  const keyOf = item => typeof item === "string" ? item : (item && item.label ? item.label : JSON.stringify(item));
  const key = keyOf(entry);
  if (!list.some(item => keyOf(item) === key)) list.push(entry);
}

function enrichLessonStructure(lesson, unit, subject, deep) {
  const steps = lesson.structure || (lesson.structure = []);
  const firstKp = lesson.keyPoints && lesson.keyPoints[0] ? lesson.keyPoints[0].title : lesson.title;

  if (subject.id === "chinese") {
    uniquePush(steps, { label: "定位与朗读", focus: `读准字音与节奏，圈出体现《${lesson.title}》核心情感的词句` });
    uniquePush(steps, { label: "写法聚焦", focus: `围绕“${firstKp}”梳理文本依据，完成一处批注` });
    uniquePush(steps, { label: "迁移表达", focus: `对照「${unit.workshop.title}」完成一次片段练笔并自改` });
    uniquePush(steps, { label: "复盘自测", focus: "用小标题复述全文脉络，核对自练任务与背诵条目" });
  } else if (subject.id === "math") {
    const c = deep.concepts[0];
    const f = deep.formulas[0];
    uniquePush(steps, { label: "概念定位", focus: c ? `理解“${c.term}”的定义、符号与适用条件` : `明确“${lesson.title}”要解决的核心问题` });
    uniquePush(steps, { label: "公式与原理", focus: f ? `掌握“${f.name}”的正用、逆用与变形：${f.expression}` : `梳理“${firstKp}”的判定方法与依据` });
    uniquePush(steps, { label: "例题示范", focus: "按“已知—转化—求解—检验”逐步完成一道典型题" });
    uniquePush(steps, { label: "变式巩固", focus: "完成本课同步训练，归纳同类题的通用解题步骤与易错点" });
  } else if (isMinorSubject(subject)) {
    const c = deep.concepts[0];
    const table = (deep.tables || [])[0];
    const tpl = (deep.template || [])[0];
    uniquePush(steps, { label: "知识定位", focus: c ? `读懂“${c.term}”的准确表述与适用条件` : `明确“${lesson.title}”对应的核心考点` });
    uniquePush(steps, { label: "清单梳理", focus: `按单元知识清单逐条核对，用关键词默写自测${table ? `，并对照「${table.title}」` : ""}` });
    uniquePush(steps, { label: "易混辨析", focus: (deep.confusions || []).length ? `重点区分“${deep.confusions[0].pair}”，能举例说明差异` : "梳理易混概念并各举一例区分" });
    uniquePush(steps, { label: "规范表达", focus: tpl ? `按「${tpl.title}」分点作答，完成本课自练并核对术语` : "按专题对照表完成自练，分点作答、术语准确" });
  } else {
    const v = deep.vocabulary.slice(0, 3).map(item => item.word).join("、");
    const g = deep.grammar[0];
    uniquePush(steps, { label: "词句输入", focus: v ? `认读并听写 ${v} 等核心词，结合例句理解词义` : `认读本单元核心词汇与功能句` });
    uniquePush(steps, { label: "语法建构", focus: g ? `归纳“${g.title}”的结构、变化规则与常见句式` : `梳理“${firstKp}”的问答结构` });
    uniquePush(steps, { label: "语篇操练", focus: `围绕“${unit.title}”完成听说与阅读任务，提取关键信息` });
    uniquePush(steps, { label: "输出与自评", focus: `运用目标词句完成 5–8 句表达，自查拼写、时态与标点` });
  }
}

function enrichLessonKeyPoints(lesson, unit, subject, deep) {
  const points = lesson.keyPoints || (lesson.keyPoints = []);
  const tipsToAdd = [];

  if (subject.id === "chinese") {
    if (deep.source && deep.source.notes && deep.source.notes.length) {
      points.push(point("文言词句与对译", "核心",
        `重点积累：${deep.source.notes.slice(0, 3).join("；")}。先逐字对应，再补出省略成分，最后调整为通顺的现代汉语。`,
        "翻译遵循“留、删、补、换、调”五字法，专有名词和年号照留不译。"));
    }
    if (deep.study.length) {
      const s = deep.study[0];
      points.push(point("关键语句赏析", "重点",
        `聚焦【${s.title}】：${s.analysis}`,
        "答题按“手法 + 内容 + 情感/主旨”三步展开，尽量引原句作依据。"));
    }
    if (deep.concepts.length) {
      const c = deep.concepts[0];
      points.push(point(`${c.term}`, "重点", c.definition, "把文体或写法概念与课文中的具体段落一一对应。"));
    }
    const topic = unit.workshop.title.replace(/^.*?·\s*/, "");
    points.push(point("考点与写作迁移", "难点",
      `本课可迁移到“${topic}”类任务：以“${points[0] ? points[0].title : lesson.title}”为抓手，先列提纲再展开，做到观点有文本依据、表达有真实感受。`,
      "常见考法：概括行文思路、分析词句表达效果、结合文本谈启示；答启示题要联系自身经历，不能空喊口号。"));
    tipsToAdd.push("易错提醒：赏析时不要只写“生动形象”，要写清写出了什么特征、表达了什么情感。");
  } else if (subject.id === "math") {
    deep.concepts.slice(0, 2).forEach(c => {
      points.push(point(c.term, "核心", c.definition, "先确认定义中的关键词与适用条件，再判断对象是否属于该概念。"));
    });
    deep.formulas.slice(0, 2).forEach(f => {
      points.push(point(f.name, "重点", `${f.expression}。${f.note}`, "默写公式时同步标注字母含义与取值范围，注意正负号与括号。"));
    });
    if (deep.examples.length) {
      const e = deep.examples[0];
      points.push(point("解题规范与检验", "难点",
        `示范题：${e.question}。关键步骤：${e.steps.join(" → ")}。`,
        "每一步写出依据；求出结果后代回原题，检查符号、单位与实际意义。"));
    }
    points.push(point("高频易错与变式", "难点",
      `本节围绕“${lesson.title}”常考概念辨析、公式正逆用与情境应用三类题；遇到含字母或分母的条件，先讨论取值范围再运算。`,
      "建立错题归因标签：概念不清 / 符号错误 / 步骤遗漏 / 计算失误 / 审题偏差，每周复盘一次。"));
    tipsToAdd.push("考场提示：先审题圈关键条件，再列已知与所求，最后写“解、依据、答”完整过程。");
  } else if (isMinorSubject(subject)) {
    (deep.concepts || []).slice(0, 3).forEach(c => {
      points.push(point(c.term, "核心", c.definition, "先准确记忆教材术语，再用自己的话复述一遍，避免口语化表达。"));
    });
    (deep.confusions || []).slice(0, 2).forEach(c => {
      points.push(point(`易混辨析：${c.pair}`, "重点", c.difference, "把两个概念放在同一情境中对比，各举一个正例说明区别。"));
    });
    const table = (deep.tables || [])[0];
    const tpl = (deep.template || [])[0];
    if (table) {
      points.push(point(`专题对照：${table.title}`, "重点",
        `按「${table.headers.join(" / ")}」梳理：${table.rows.slice(0, 3).map(row => row.join("—")).join("；")}。`,
        "对照表格横向比较、纵向串联，答题时先定位再分析。"));
    }
    if (tpl) {
      points.push(point(`规范作答：${tpl.title}`, "难点", tpl.steps.join(" "), "主观题分点作答，先摆教材观点，再结合材料分析，最后落到做法。"));
    } else {
      points.push(point("综合迁移与规范表达", "难点",
        `围绕「${lesson.title}」把知识清单与材料情境对应，按“观点 + 依据 + 做法/结论”分点作答。`,
        "答题先审设问限定词，再回扣教材术语，避免只写大白话。"));
    }
    tipsToAdd.push("背诵提示：本单元知识清单、易混辨析与专题模板已收录在「背诵清单」，建议配合隐藏功能默写自测。");
  } else {
    deep.grammar.slice(0, 2).forEach(g => {
      points.push(point(g.title, "核心", g.rule, `例句：${g.example}。先判断主语、时态或句型，再选正确形式。`));
    });
    deep.phrases.slice(0, 2).forEach(p => {
      points.push(point(`高频搭配 ${p.phrase}`, "重点", `含义：${p.meaning}。把短语放进完整句中记忆，注意介词和固定搭配不可随意替换。`, "用短语各造 1 个与本人生活相关的句子，印象更深。"));
    });
    if (deep.vocabulary.length) {
      const words = deep.vocabulary.slice(0, 4).map(item => `${item.word}（${item.meaning}）`).join("、");
      points.push(point("核心词汇与词形", "重点", `重点词：${words}。结合例句掌握词性、搭配与常见变形。`, "按“音—形—义—句”四步记忆，听写后立刻用句子输出。"));
    }
    const role = lesson.id.endsWith("-a") ? "听说与词汇过关"
      : lesson.id.endsWith("-b") ? "阅读与写作迁移"
      : "项目输出与综合自评";
    const roleFocus = lesson.id.endsWith("-a")
      ? `本课听说任务围绕“${unit.title}”展开，先听懂核心问句，再用本单元词汇替换关键词完成问答。`
      : lesson.id.endsWith("-b")
      ? `围绕“${unit.title}”完成语篇阅读与仿写，要点齐全、时态一致，至少使用 3 个本单元短语。`
      : `综合运用本单元词汇、短语与语法完成项目展示，先用清单自查，再根据同伴反馈修改。`;
    points.push(point(role, "难点", roleFocus,
      "写完后按“拼写 → 时态/主谓一致 → 标点 → 要点是否漏写”四步自查；口语先录音再回听。"));
    tipsToAdd.push("易错提醒：中文直译容易漏冠词、错介词，答题时先想完整英文句式再落笔。");
  }

  points.forEach(item => {
    if (item.tip && tipsToAdd.length && item.tip.indexOf(tipsToAdd[0]) === -1) {
      item.tip = item.tip + " " + tipsToAdd[0];
    }
  });
}

function enrichLessonPrompts(lesson, unit, subject, deep) {
  const prompts = lesson.prompts || (lesson.prompts = []);
  const firstKp = lesson.keyPoints && lesson.keyPoints[0] ? lesson.keyPoints[0].title : lesson.title;

  if (subject.id === "chinese") {
    uniquePush(prompts, `【基础·脉络】用 3–5 个小标题梳理《${lesson.title}》的行文顺序，并标出关键过渡句。`);
    uniquePush(prompts, `【提升·精读】围绕“${firstKp}”找出一处文本依据，按“手法 + 内容 + 情感”写 80 字批注。`);
    uniquePush(prompts, `【应用·迁移】对照「${unit.workshop.title}」完成一个 100 字左右的片段，至少使用一种本课学到的写法。`);
    uniquePush(prompts, "【自评·核对】能复述脉络□ 能举例分析写法□ 能完成迁移片段□ 重点字词已积累□");
  } else if (subject.id === "math") {
    const c = deep.concepts[0];
    const f = deep.formulas[0];
    const e = deep.examples[0];
    uniquePush(prompts, `【基础·概念】用自己的话写出“${c ? c.term : firstKp}”的定义与适用条件，并各举 1 个正例和反例。`);
    uniquePush(prompts, `【提升·公式】不看书默写“${f ? f.name : "本课核心法则"}”，再用它独立完成 2 道基础题并写出依据。`);
    uniquePush(prompts, `【应用·变式】${e ? `把例题「${e.question.slice(0, 28)}${e.question.length > 28 ? "…" : ""}」的一个条件改变后重新求解，` : "独立完成 1 道本课综合题，"}并说明解法变化的原因。`);
    uniquePush(prompts, "【自评·归因】订正练习错题并标注错因（概念/符号/步骤/计算/审题），写出 1 条防错提醒。");
  } else if (isMinorSubject(subject)) {
    const c = deep.concepts[0];
    const conf = (deep.confusions || [])[0];
    const tpl = (deep.template || [])[0];
    uniquePush(prompts, `【基础·清单】默写本单元知识清单中“${c ? c.term : firstKp}”等核心条目，并用关键词写出准确表述。`);
    uniquePush(prompts, `【提升·辨析】${conf ? `对比“${conf.pair}”，各举 1 例说明区别。` : "找出本单元两组易混概念，各举 1 例说明区别。"}`);
    uniquePush(prompts, `【应用·表达】${tpl ? `按「${tpl.title}」` : "按专题对照表"}独立完成本课自练题，分点作答并核对是否漏掉教材术语。`);
    uniquePush(prompts, "【自评·打卡】对照背诵清单勾选已掌握条目，把错题归入错题本并口述订正理由。");
  } else {
    const g = deep.grammar[0];
    const p = deep.phrases[0];
    uniquePush(prompts, "【基础·词汇】默写本单元 10 个核心单词与 5 个常用短语，任选 3 个各造 1 句。");
    uniquePush(prompts, `【提升·语法】用“${g ? g.title : firstKp}”独立写 3 个肯定句、2 个否定句和 2 个疑问句，并互相批改。`);
    uniquePush(prompts, `【应用·表达】围绕“${unit.title}”写 5–8 句话，至少用 3 个本单元短语${p ? `（含 ${p.phrase}）` : ""}和 1 个重点句型。`);
    uniquePush(prompts, "【自评·朗读】跟读本单元对话或短文 2 遍，自查发音、重音、时态与标点。");
  }
}

function enrichUnitWorkshop(unit, subject) {
  const workshop = unit.workshop || (unit.workshop = { title: `${unit.title} · 综合任务`, steps: [], checklist: [] });
  const steps = workshop.steps || (workshop.steps = []);
  const checklist = workshop.checklist || (workshop.checklist = []);
  const unitFocus = (unit.goals || []).slice(0, 2).join("、") || unit.title;

  uniquePush(steps, `围绕「${unit.title}」核对目标：${unitFocus}。`);

  if (subject.id === "chinese") {
    uniquePush(steps, "通读单元课文，提炼 3 个共同写法并各配 1 个文本例子。");
    uniquePush(steps, "完成单元写作任务，至少修改两处细节描写或论证依据。");
    uniquePush(steps, "整理本单元文言实词、名句或文学常识卡片，并开展一次互测。");
    uniquePush(steps, "进行 1 分钟朗读或片段分享，说明自己的阅读感受。");
    ["单元脉络能用小标题完整复述", "写作中心明确、材料具体", "名句与重点字词无误", "能运用至少两种赏析角度", "错题与背诵清单已核对"].forEach(item => uniquePush(checklist, item));
    workshop.deliverable = "单元写作稿 + 知识卡片 + 朗读记录";
    workshop.duration = "建议 3–4 课时分段完成";
    workshop.rubric = "内容完整 40% · 语言准确 30% · 迁移运用 30%";
  } else if (subject.id === "math") {
    uniquePush(steps, "绘制本章知识结构图，串联概念、公式、定理与适用场景。");
    uniquePush(steps, "精选 3 道典型例题，按“已知—转化—求解—检验”写出规范过程。");
    uniquePush(steps, "完成单元综合训练，为每道错题标注错因并订正重做。");
    uniquePush(steps, "改编 1 道课本习题，说明改动条件后解法如何变化。");
    ["知识结构图无遗漏、层级清楚", "公式与适用条件默写准确", "解题步骤规范、依据充分", "错题已订正并能口头复讲", "能举出 1 个生活应用实例"].forEach(item => uniquePush(checklist, item));
    workshop.deliverable = "知识结构图 + 典型题解答 + 错题归因表";
    workshop.duration = "建议 3 课时完成";
    workshop.rubric = "概念准确 30% · 步骤规范 30% · 迁移与探究 40%";
  } else if (isMinorSubject(subject)) {
    const focusMap = {
      morality: { skill: "用“观点 + 材料 + 做法”模板完成 1 道材料分析题，分点作答并核对术语", deliverable: "核心观点清单 + 易混辨析卡 + 材料题规范作答", rubric: "观点准确 40% · 材料结合 30% · 做法可行 30%" },
      history: { skill: "绘制本单元时间轴，标注关键年代与事件，梳理背景—经过—结果—影响的因果链", deliverable: "时间轴 + 事件对照表 + 材料题解答", rubric: "史实准确 40% · 时序清晰 30% · 因果分析 30%" },
      geography: { skill: "对照地图与专题表，按“位置—地形—气候—水文—产业”说明区域特征与差异", deliverable: "区域定位图 + 分界线对照表 + 读图分析", rubric: "定位准确 30% · 因果清晰 40% · 表达规范 30%" },
      biology: { skill: "完成本单元结构功能表与生理过程图，辨认对照实验变量并解释现象", deliverable: "结构功能表 + 过程示意图 + 实验变量分析", rubric: "结构功能对应 40% · 过程准确 30% · 实验规范 30%" }
    };
    const f = focusMap[subject.id] || focusMap.morality;
    uniquePush(steps, "默写本单元核心知识清单，逐条核对教材术语并标记未掌握项。");
    uniquePush(steps, "用易混辨析表互相出题，说清相似概念的区别与适用条件。");
    uniquePush(steps, f.skill + "。");
    uniquePush(steps, "完成单元自测并订正错题，在背诵清单中勾选已掌握条目。");
    ["核心知识清单能准确默写", "易混概念能举例区分", "专题对照表能脱表复述", "主观题分点作答、术语规范", "单元自测已订正并完成背诵打卡"].forEach(item => uniquePush(checklist, item));
    workshop.deliverable = f.deliverable;
    workshop.duration = "建议 2 课时完成";
    workshop.rubric = f.rubric;
  } else {
    uniquePush(steps, "按主题整理本单元核心词汇与短语，完成一次听写过关。");
    uniquePush(steps, "用本单元重点语法各造 3 句，同桌互批并改正。");
    uniquePush(steps, "完成单元语篇阅读，仿写一段 5–8 句的小短文。");
    uniquePush(steps, "录制 1 分钟口语展示，或完成一份单元主题项目海报。");
    ["核心词汇拼写与发音正确", "重点语法结构使用准确", "短文要点齐全、衔接自然", "口语表达清楚、语音语调得当", "背诵清单已完成打卡"].forEach(item => uniquePush(checklist, item));
    workshop.deliverable = "词汇听写卡 + 仿写短文 + 口语/项目作品";
    workshop.duration = "建议 3 课时完成";
    workshop.rubric = "语言准确 40% · 内容完整 30% · 流利度与创意 30%";
  }
}
