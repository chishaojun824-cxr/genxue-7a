/* 小四门（道德与法治 / 历史 / 地理 / 生物）紧凑数据构造层
 * 构造函数把紧凑数据展开为与 catalog.subjects 完全一致的课程结构，
 * 网页端与小程序端共用同一份源数据，避免两端内容不一致。 */
const MINOR_THEME = {
  morality: { id: "morality", name: "道德与法治", short: "法", edition: "统编版", themeColor: "#e86a5c", softColor: "#fff0ee", tip: "按单元梳理核心观点与易混概念，用“观点 + 材料 + 做法”模板作答，背诵清单建议配合隐藏功能默写自测。" },
  history: { id: "history", name: "历史", short: "史", edition: "统编版", themeColor: "#c98a3c", softColor: "#fdf3e5", tip: "按时间轴串联背景、经过、结果与影响，重点记忆朝代顺序、重大事件年代与历史意义；材料题先读设问再找依据。" },
  geography: { id: "geography", name: "地理", short: "地", edition: "人教版", themeColor: "#2aa88a", softColor: "#e6f7f1", tip: "把位置、地形、气候、水文、农业与人口串成因果链，结合地图对照表记忆分界线与区域差异；答题先定位再分析。" },
  biology: { id: "biology", name: "生物", short: "生", edition: "人教版", themeColor: "#6cb84a", softColor: "#eff9e8", tip: "按“结构 → 功能 → 过程 → 实验变量”梳理概念，重点区分相似生理过程与实验对照组；用结构功能表默写自测。" }
};

/* 紧凑构造函数：生成标准 unit 对象
 * lessons: [[id, title, summary, kps:[[title, level, content, tip]], prompts:[str]], ...]
 * opts: { list:[[term, definition]], confuse:[[pair, difference]], table:[title, headers, rows], qs:[...] } */
function MCSubjectUnit(subjectId, volumeId, id, title, intro, lessons, opts) {
  const o = opts || {};
  const pointOf = (t, level, content, tip) => ({ title: t, level, content, tip });
  const builtLessons = lessons.map((item, idx) => {
    const [lid, ltitle, summary, kps, prompts] = item;
    return {
      id: lid,
      number: String(idx + 1).padStart(2, "0"),
      title: ltitle,
      meta: `${MINOR_THEME[subjectId].name} · 考点精讲 · 20分钟`,
      summary,
      structure: [
        { label: "知识定位", focus: `明确“${ltitle}”对应的教材位置与核心概念` },
        { label: "清单记忆", focus: `按知识清单逐条核对，标出易混与高频考点` },
        { label: "规范表达", focus: `对照专题模板完成自练，做到术语准确、要点齐全` }
      ],
      keyPoints: (kps || []).map(([t, level, content, tip]) => pointOf(t, level, content, tip)),
      prompts: prompts || [],
      knowledgeIds: [],
      extra: null,
      subjectId,
      unitId: id,
      volumeId
    };
  });
  const goals = [
    `掌握「${title}」的核心知识清单`,
    "辨析易混概念，形成规范答题表达",
    "完成自练与背诵打卡，及时订正错题"
  ];
  const workshop = {
    title: `${title} · 单元任务`,
    steps: [
      `对照「${title}」知识清单逐条默写，标出未掌握的条目`,
      "用易混辨析表自测，说清相似概念的区别与适用条件",
      "对照专题表或答题模板完成 1 道综合题，按要点自评",
      "把错题归入错题本并完成背诵打卡"
    ],
    checklist: ["知识清单能默写关键术语", "易混概念能举例区分", "主观题分点作答、术语规范", "单元自测已订正并复讲"],
    deliverable: "知识清单默写卡 + 易混对照表 + 综合题解答",
    duration: "建议 2 课时完成",
    rubric: "知识准确 40% · 表达规范 30% · 迁移运用 30%"
  };
  return { id, title, intro, goals, lessons: builtLessons, workshop, subjectId, volumeId };
}

/* 题目构造：c=选择，f=填空，s=解答
 * ['c', stem, options[], answerIdx, explanation]
 * ['f', stem, answer, explanation, accept[]]
 * ['s', stem, answer, explanation, keywords[]] */
function MCSubjectQuestions(subjectId, volumeId, unitId, lessonId, list, kpPrefix, counter) {
  const kpId = kpPrefix;
  return (list || []).map((item, idx) => {
    const id = `${counter}-q${idx + 1}`;
    const base = { subjectId, volumeId, unitId, lessonId, kp: kpId, difficulty: idx === 0 ? "基础" : idx === 1 ? "提升" : "拓展" };
    if (item[0] === "c") {
      return { ...base, id, type: "choice", stem: item[1], options: item[2], answer: item[3], explanation: item[4] };
    }
    if (item[0] === "f") {
      return { ...base, id, type: "fill", stem: item[1], options: [], answer: item[2], explanation: item[3], accept: item[4] || [] };
    }
    return { ...base, id, type: "short", stem: item[1], options: [], answer: item[2], explanation: item[3], keywords: item[4] || [] };
  });
}

const MINOR_DATA = {
  subjects: [],
  kps: [],
  questions: [],
  deep: { units: {}, lessons: {} }
};

function MCRegisterSubject(id) {
  const theme = MINOR_THEME[id];
  MINOR_DATA.subjects.push({
    id: theme.id, name: theme.name, short: theme.short, edition: theme.edition,
    themeColor: theme.themeColor, softColor: theme.softColor, volumes: []
  });
}

/* 注册一个单元：同步写入 subjects/volumes、deep、kps、questions */
function MCAddUnit(subjectId, volumeId, volumeLabel, id, title, intro, lessons, opts) {
  const o = opts || {};
  const unit = MCSubjectUnit(subjectId, volumeId, id, title, intro, lessons, o);
  const subject = MINOR_DATA.subjects.find(item => item.id === subjectId);
  let volume = subject.volumes.find(v => v.volumeId === volumeId);
  if (!volume) {
    volume = { id: `${subjectId}-${volumeId}`, volumeId, label: volumeLabel, units: [] };
    subject.volumes.push(volume);
  }
  volume.units.push(unit);

  const concepts = (o.list || []).map(([term, definition]) => ({ term, definition }));
  const confusions = (o.confuse || []).map(([pair, difference]) => ({ pair, difference }));
  const tables = o.table ? [{ title: o.table[0], headers: o.table[1], rows: o.table[2] }] : [];
  const template = o.template ? [{ title: o.template[0], steps: o.template[1] }] : [];
  MINOR_DATA.deep.units[id] = { concepts, confusions, tables, template };

  const kpId = `kp-${subjectId}-${volumeId}-${id}`;
  MINOR_DATA.kps.push({ id: kpId, subjectId, label: title.split("·").pop().trim() || title });
  const qs = MCSubjectQuestions(subjectId, volumeId, id, unit.lessons[0] ? unit.lessons[0].id : "", o.qs || [], kpId, id);
  MINOR_DATA.questions.push(...qs);
}
