finalizeCatalog();
registerMinorData();
enrichCatalog();

let currentAccount = null;
let STORAGE_KEY = Auth.stateKey("offline");
let cloudSyncEnabled = false;
let classOverview = null;
let classOverviewError = "";

const SYNC_PREF_KEY = "genxue-sync-enabled";
function getSyncPreference() {
  return localStorage.getItem(SYNC_PREF_KEY) !== "0";
}
function setSyncPreference(enabled) {
  localStorage.setItem(SYNC_PREF_KEY, enabled ? "1" : "0");
}

let state = JSON.parse(JSON.stringify(seedState));
let ui = {
  page: "dashboard",
  previousPage: "dashboard",
  subjectId: "chinese",
  volumeId: "7a",
  unitId: null,
  lessonId: null,
  courseTab: "structure",
  quiz: null,
  search: "",
  taskFilter: "pending",
  reciteSubject: "chinese",
  reciteVolume: "all",
  reciteHidden: {},
  specialCat: "word",
  specialGroup: "",
  specialHidden: {},
  specialSearch: ""
};

function initUIFromState() {
  const initialSubject = getSubject(ui.subjectId);
  ui.unitId = initialSubject.units[0].id;
  ui.lessonId = initialSubject.units[0].lessons[0].id;
}

function loadState() {
  try {
    let saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      // 迁移旧版本机或游客进度，避免切换离线模式后丢失记录
      const legacyKeys = currentAccount
        ? ["genxue-seven-grade-state-v3"]
        : ["genxue-cloud-state-v1:guest", "genxue-seven-grade-state-v3"];
      for (const key of legacyKeys) {
        const legacy = localStorage.getItem(key);
        if (legacy) {
          saved = legacy;
          localStorage.setItem(STORAGE_KEY, legacy);
          if (key !== "genxue-cloud-state-v1:guest") localStorage.removeItem(key);
          break;
        }
      }
    }
    if (!saved) return JSON.parse(JSON.stringify(seedState));
    const parsed = JSON.parse(saved);
    const merged = {
      ...JSON.parse(JSON.stringify(seedState)),
      ...parsed,
      taskStatuses: { ...seedState.taskStatuses, ...(parsed.taskStatuses || {}) },
      recited: Array.isArray(parsed.recited) ? parsed.recited : []
    };
    if (!merged.studentsCleared) {
      merged.students = [];
      merged.studentsCleared = true;
    }
    return merged;
  } catch (error) {
    return JSON.parse(JSON.stringify(seedState));
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (currentAccount && cloudSyncEnabled) CloudStore.schedulePush(state);
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[char]));
}

function getSubject(id) {
  return catalog.subjects.find(subject => subject.id === id) || catalog.subjects[0];
}

function currentSubject() {
  return getSubject(ui.subjectId);
}

function currentVolume() {
  return catalog.volumes.find(volume => volume.id === ui.volumeId) || catalog.volumes[0];
}

function volumeUnits(subjectId = ui.subjectId, volumeId = ui.volumeId) {
  const subject = getSubject(subjectId);
  if (volumeId === null || volumeId === "all") return subject.units;
  const volume = subject.volumes.find(item => item.volumeId === volumeId);
  return volume ? volume.units : [];
}

function currentUnits() {
  return volumeUnits(ui.subjectId, ui.volumeId);
}

function currentUnit() {
  return currentUnits().find(unit => unit.id === ui.unitId) || currentUnits()[0];
}

function currentLessons() {
  return currentUnit().lessons;
}

function currentLesson() {
  return currentLessons().find(lesson => lesson.id === ui.lessonId) || currentLessons()[0];
}

function allSubjectLessons(subjectId = ui.subjectId, volumeId = ui.volumeId) {
  return volumeUnits(subjectId, volumeId).flatMap(unit => unit.lessons);
}

function allSubjectQuestions(subjectId = ui.subjectId, volumeId = ui.volumeId) {
  return questionBank.filter(question => question.subjectId === subjectId && question.volumeId === volumeId);
}

function findLesson(lessonId) {
  for (const subject of catalog.subjects) {
    for (const unit of subject.units) {
      const lesson = unit.lessons.find(item => item.id === lessonId);
      if (lesson) return { subject, unit, lesson };
    }
  }
  return null;
}

function getLesson(id) {
  return findLesson(id)?.lesson || null;
}

function getQuestion(id) {
  return questionBank.find(question => question.id === id);
}

function getKnowledgePoint(id) {
  return catalog.knowledgePoints.find(point => point.id === id);
}

function getKnowledgeLabel(id) {
  return getKnowledgePoint(id)?.label || "综合理解";
}

function getDifficultyClass(difficulty) {
  return { "基础": "green", "提升": "blue", "拓展": "orange" }[difficulty] || "gray";
}

function getQuestionType(type) {
  return type || "choice";
}

function getQuestionTypeLabel(type) {
  return { choice: "选择题", fill: "填空题", short: "解答题" }[getQuestionType(type)] || "选择题";
}

function normalizeAnswer(value) {
  return String(value ?? "").toLowerCase().replace(/\s+/g, "").replace(/[，。！？；、：,.!?;:（）()"'“”‘’]/g, "");
}

function isAnswerCorrect(question, selected, typed) {
  const type = getQuestionType(question.type);
  if (type === "choice") return selected === question.answer;
  if (type === "fill") {
    const value = normalizeAnswer(typed);
    const answers = [question.answer, ...(question.accept || [])].map(normalizeAnswer);
    return answers.includes(value);
  }
  if (type === "short") {
    const text = normalizeAnswer(typed);
    const keywords = question.keywords || [];
    if (!keywords.length) return false;
    const hit = keywords.filter(keyword => text.includes(normalizeAnswer(keyword))).length;
    return hit >= Math.ceil(keywords.length * 0.6);
  }
  return false;
}

function renderAnswerArea(question, quiz) {
  const type = getQuestionType(question.type);
  if (type === "choice") {
    const letters = ["A", "B", "C", "D"];
    return `<div class="options">${question.options.map((option, index) => {
      let className = "option";
      if (quiz.selected === index) className += " selected";
      if (quiz.submitted && index === question.answer) className += " correct";
      if (quiz.submitted && quiz.selected === index && index !== question.answer) className += " wrong";
      return `<button class="${className}" data-option="${index}" ${quiz.submitted ? "disabled" : ""}><span class="option-key">${letters[index]}</span><span>${escapeHTML(option)}</span></button>`;
    }).join("")}</div>`;
  }
  if (type === "fill") {
    return `<input class="answer-input" data-answer-input type="text" value="${escapeHTML(quiz.typed || "")}" placeholder="在这里输入答案" ${quiz.submitted ? "disabled" : ""}>`;
  }
  return `<textarea class="answer-textarea" data-answer-input rows="5" placeholder="请结合知识点作答，尽量写清理由" ${quiz.submitted ? "disabled" : ""}>${escapeHTML(quiz.typed || "")}</textarea>`;
}

function learnedInSubject(subjectId = ui.subjectId) {
  const ids = new Set(allSubjectLessons(subjectId).map(lesson => lesson.id));
  return state.learnedLessons.filter(id => ids.has(id));
}

function progressPercent(subjectId = ui.subjectId) {
  const lessons = allSubjectLessons(subjectId);
  const lessonRatio = lessons.length ? learnedInSubject(subjectId).length / lessons.length : 0;
  const quizCount = state.quizHistory.filter(item => item.subjectId === subjectId).length;
  const quizRatio = Math.min(quizCount, 3) / 3;
  return Math.min(100, Math.round(lessonRatio * 70 + quizRatio * 30));
}

function averageAccuracy(subjectId = ui.subjectId) {
  const history = state.quizHistory.filter(item => item.subjectId === subjectId);
  if (!history.length) return null;
  return Math.round(history.reduce((sum, item) => sum + item.accuracy, 0) / history.length);
}

function pendingTasks(subjectId = ui.subjectId) {
  return state.assignedTasks.filter(task => task.subjectId === subjectId && state.taskStatuses[task.id] !== "completed");
}

function weakKnowledgePoints(subjectId = ui.subjectId) {
  const counts = {};
  state.wrongBook.filter(item => !item.mastered).forEach(item => {
    const question = getQuestion(item.questionId);
    if (!question || question.subjectId !== subjectId) return;
    counts[question.kp] = (counts[question.kp] || 0) + item.wrongCount;
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, count }));
}

function getPageMeta(page) {
  const subject = currentSubject();
  const map = {
    dashboard: ["学习首页", "七科同步 · 六册自由切换"],
    course: ["同步课程", `${subject.edition} · ${currentUnit().title}`],
    training: ["同步训练", `${subject.name}分层练习 · 自动批改`],
    tasks: ["班级任务", `${subject.name} · 老师布置的学习任务`],
    wrong: ["错题复习", `${subject.name} · 按知识点归集`],
    recite: ["背诵清单", "七科重难点 · 知识清单与答题模板"],
    special: ["专项积累", "九类专项 · 随查随背 · 隐藏自测"],
    teacher: ["班级学情", `${subject.name}教研组 · 任务与薄弱点`],
    curriculum: ["教材架构", "七至九年级全六册 · 七科同步"],
    deploy: ["远程访问", "从本机预览到多人在线的部署路径"],
    search: ["搜索结果", "七科课文、知识点与练习"]
  };
  return map[page] || map.dashboard;
}

function toast(message) {
  const root = document.getElementById("toastRoot");
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  root.appendChild(node);
  setTimeout(() => node.remove(), 2600);
}

function navigate(page) {
  if (!Auth.canAccessPage(page)) {
    toast("当前为学生账号，无权访问教师端信息");
    return;
  }
  ui.page = page;
  ui.previousPage = page === "search" ? ui.previousPage : page;
  ui.quiz = null;
  ui.search = "";
  const input = document.getElementById("globalSearch");
  if (input) input.value = "";
  closeSidebar();
  render();
  if (page === "teacher" && Auth.isTeacher()) refreshClassOverview();
}

function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.querySelector(".overlay")?.remove();
}

function switchSubject(subjectId) {
  const subject = getSubject(subjectId);
  const units = volumeUnits(subject.id, ui.volumeId);
  ui.subjectId = subject.id;
  state.subjectId = subject.id;
  ui.unitId = units[0].id;
  ui.lessonId = units[0].lessons[0].id;
  ui.courseTab = "structure";
  ui.quiz = null;
  ui.search = "";
  const input = document.getElementById("globalSearch");
  if (input) input.value = "";
  saveState();
  render();
  toast(`已切换到${subject.name}`);
}

function switchVolume(volumeId) {
  if (!catalog.volumes.some(volume => volume.id === volumeId)) return;
  ui.volumeId = volumeId;
  state.volumeId = volumeId;
  const units = volumeUnits(ui.subjectId, volumeId);
  ui.unitId = units[0].id;
  ui.lessonId = units[0].lessons[0].id;
  ui.courseTab = "structure";
  ui.quiz = null;
  ui.search = "";
  const input = document.getElementById("globalSearch");
  if (input) input.value = "";
  saveState();
  render();
  toast(`已切换到${currentVolume().label}`);
}

function focusLesson(lessonId) {
  const found = findLesson(lessonId);
  if (!found) return;
  ui.subjectId = found.subject.id;
  state.subjectId = found.subject.id;
  ui.volumeId = found.unit.volumeId;
  state.volumeId = found.unit.volumeId;
  ui.unitId = found.unit.id;
  ui.lessonId = found.lesson.id;
  ui.courseTab = "structure";
  ui.search = "";
  ui.quiz = null;
  const input = document.getElementById("globalSearch");
  if (input) input.value = "";
  saveState();
  if (ui.page !== "course") ui.page = "course";
  render();
}

function render() {
  const subject = currentSubject();
  const [title, subtitle] = getPageMeta(ui.page);
  document.getElementById("pageTitle").textContent = title;
  document.getElementById("pageSubtitle").textContent = subtitle;

  document.getElementById("brandMark").textContent = "宝";
  document.getElementById("brandMark").removeAttribute("style");
  document.getElementById("brandName").textContent = "伴学宝盒";
  document.getElementById("brandScope").textContent = `${currentVolume().label} · ${subject.edition}`;

  const volumeSelect = document.getElementById("volumeSelect");
  if (volumeSelect) {
    volumeSelect.innerHTML = catalog.volumes.map(volume => `
      <option value="${volume.id}" ${volume.id === ui.volumeId ? "selected" : ""}>${escapeHTML(volume.label)}</option>
    `).join("");
  }

  const switcher = document.getElementById("subjectSwitch");
  switcher.style.setProperty("--subject-color", subject.themeColor);
  switcher.innerHTML = catalog.subjects.map(item => `
    <button data-subject="${item.id}" class="${item.id === ui.subjectId ? "active" : ""}">
      <span class="subject-badge" style="background:${item.themeColor}">${escapeHTML(item.short)}</span>${escapeHTML(item.name)}
    </button>
  `).join("");

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === ui.page);
  });
  document.querySelectorAll("[data-role]").forEach(button => {
    button.classList.toggle("active", button.dataset.role === state.role);
  });
  document.querySelectorAll("[data-teacher-only]").forEach(element => {
    element.style.display = Auth.isTeacher() ? "" : "none";
  });
  const roleLabel = document.getElementById("accountRoleLabel");
  const offlineProfile = Auth.getOfflineProfile();
  const displayName = (currentAccount && currentAccount.displayName) || offlineProfile.displayName || "离线体验";
  const displayClass = (currentAccount && currentAccount.className) || offlineProfile.className || "";
  const classText = displayClass || "未设置班级";
  if (roleLabel) {
    roleLabel.textContent = Auth.isTeacher()
      ? `教师账号 · ${subject.name}教研组`
      : currentAccount
        ? `云端学生 · ${classText}`
        : "离线体验";
  }

  const avatar = document.querySelector(".user-avatar");
  const metaName = document.querySelector(".user-meta strong");
  const metaClass = document.querySelector(".user-meta span");
  if (avatar) avatar.textContent = currentAccount ? displayName.slice(0, 1) : "宝";
  if (metaName) metaName.textContent = displayName;
  if (metaClass) {
    metaClass.textContent = Auth.isTeacher() ? `${subject.name}教研组` : classText;
    metaClass.style.display = currentAccount || Auth.isTeacher() ? "" : "none";
  }

  const accountBtn = document.getElementById("accountBtn");
  if (accountBtn) {
    accountBtn.textContent = currentAccount ? `${displayName} · 已登录` : "离线体验 · 登录";
    accountBtn.classList.toggle("connected", Boolean(currentAccount));
  }
  const footerLoginBtn = document.getElementById("footerLoginBtn");
  const footerLogoutBtn = document.getElementById("footerLogoutBtn");
  if (footerLoginBtn) footerLoginBtn.style.display = currentAccount ? "none" : "";
  if (footerLogoutBtn) footerLogoutBtn.style.display = currentAccount ? "" : "none";

  const content = document.getElementById("content");
  const renderers = {
    dashboard: renderDashboard,
    course: renderCourse,
    training: renderTraining,
    tasks: renderTasks,
    wrong: renderWrong,
    recite: renderRecite,
    special: renderSpecial,
    teacher: renderTeacher,
    curriculum: renderCurriculum,
    deploy: renderDeploy,
    search: renderSearch
  };
  content.innerHTML = (renderers[ui.page] || renderDashboard)();
  content.focus({ preventScroll: true });
}

function subjectProgressCard(subject) {
  return `
    <button class="card stat-card" data-subject="${subject.id}" style="width:100%;text-align:left">
      <div class="stat-icon" style="background:${subject.softColor};color:${subject.themeColor}">${escapeHTML(subject.short)}</div>
      <div class="stat-copy"><span>${escapeHTML(subject.name)}</span><strong>${progressPercent(subject.id)}%</strong><small>${volumeUnits(subject.id).length} 个单元 · ${allSubjectLessons(subject.id).length} 课</small></div>
    </button>
  `;
}

function renderDashboard() {
  const subject = currentSubject();
  const percent = progressPercent();
  const accuracy = averageAccuracy();
  const tasks = pendingTasks();
  const activeWeak = weakKnowledgePoints();
  const reviewKp = activeWeak.length ? activeWeak[0].id : catalog.knowledgePoints.find(point => point.subjectId === ui.subjectId)?.id;
  const lessons = allSubjectLessons();
  const nextLesson = lessons.find(lesson => !state.learnedLessons.includes(lesson.id)) || lessons[0];
  const recentHistory = state.quizHistory.filter(item => item.subjectId === ui.subjectId).slice(-3).reverse();

  return `
    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">${escapeHTML(currentVolume().label)} · ${escapeHTML(subject.name)} · ${escapeHTML(subject.edition)}</div>
        <h1>把课堂进度，变成看得见的成长</h1>
        <p>按${escapeHTML(subject.name)}教材顺序学习，围绕重难点精讲，再用分层训练检验理解。每一次练习都会进入学情记录，帮助老师精准讲评。</p>
        <div class="hero-badges">
          <span class="hero-badge">📖 同步课程脉络</span>
          <span class="hero-badge">🔍 重难点精讲</span>
          <span class="hero-badge">✅ 自动批改与错题归集</span>
        </div>
        <div class="hero-actions">
          <button class="btn" data-lesson="${nextLesson.id}">继续学习 ${escapeHTML(nextLesson.title)}</button>
          <button class="btn secondary" data-review-kp="${reviewKp}">生成个性化复习</button>
        </div>
      </div>
      <div class="hero-mascot" aria-hidden="true">📚<i>⭐</i></div>
      <div class="hero-progress">
        <div class="progress-ring" style="--p:${percent}%">
          <div class="progress-ring-inner"><div><strong>${percent}%</strong><span>本科进度</span></div></div>
        </div>
        <p>已学 ${learnedInSubject().length} / ${lessons.length} 课</p>
      </div>
    </section>

    <section class="grid grid-4 section">
      <div class="card stat-card"><div class="stat-icon"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/></svg></div><div class="stat-copy"><span>已学内容</span><strong>${learnedInSubject().length} 课</strong><small>共 ${lessons.length} 课</small></div></div>
      <div class="card stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg></div><div class="stat-copy"><span>平均正确率</span><strong>${accuracy === null ? "—" : accuracy + "%"}</strong><small>${state.quizHistory.some(item => item.subjectId === ui.subjectId) ? "基于最近练习" : "完成练习后显示"}</small></div></div>
      <div class="card stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div><div class="stat-copy"><span>待完成任务</span><strong>${tasks.length} 项</strong><small>最近截止 ${tasks.length ? escapeHTML(tasks[0].due) : "无"}</small></div></div>
      <div class="card stat-card"><div class="stat-icon red"><svg viewBox="0 0 24 24"><path d="M4 4h16v13l-4 3H4z"/></svg></div><div class="stat-copy"><span>待复习错题</span><strong>${state.wrongBook.filter(item => !item.mastered && getQuestion(item.questionId)?.subjectId === ui.subjectId).length} 题</strong><small>按知识点自动归集</small></div></div>
    </section>

    <section class="section">
      <div class="section-title"><h2>七科学习进度</h2><span>点击卡片切换学科</span></div>
      <div class="grid grid-4">${catalog.subjects.map(subjectProgressCard).join("")}</div>
    </section>

    <section class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>我的任务</h3><p>${escapeHTML(subject.name)}老师布置的同步学习与训练</p></div><button class="link-button" data-page="tasks">查看全部</button></div>
        ${tasks.length ? tasks.slice(0, 4).map(taskRow).join("") : `<div class="empty">暂时没有待完成任务</div>`}
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>今日学习路径</h3><p>建议用 20–30 分钟完成一个闭环</p></div><span class="badge green">STEP BY STEP</span></div>
        <div class="flow arrow-flow">
          <div class="flow-step"><strong>01 📖 学</strong><span>阅读单元脉络与重难点精讲</span></div>
          <div class="flow-step"><strong>02 ✏️ 练</strong><span>完成对应内容的分层训练</span></div>
          <div class="flow-step"><strong>03 🔁 改</strong><span>查看解析，把错题加入复习任务</span></div>
        </div>
        <div class="note-box" style="margin-top:16px">${escapeHTML(catalog.meta.copyrightNote)}</div>
      </div>
    </section>

    <section class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>个性化复习建议</h3><p>根据错题与薄弱知识点生成</p></div><span class="badge orange">智能推荐</span></div>
        <p style="margin:0 0 14px;color:var(--ink-2)">当前建议优先复习：<strong>${escapeHTML(getKnowledgeLabel(reviewKp))}</strong>。系统会抽取 5 道相关题目，答对后自动降低该知识点的复习优先级。</p>
        <button class="btn primary" data-review-kp="${reviewKp}">开始 5 题复习</button>
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>最近练习</h3><p>保留本科目最近三次成绩</p></div></div>
        ${recentHistory.length ? recentHistory.map(item => `
          <div class="task-row"><div class="task-check done"><svg viewBox="0 0 24 24" style="width:15px;height:15px"><path d="m5 12 4 4L19 6"/></svg></div><div class="task-main"><strong>${escapeHTML(item.title)}</strong><span>${escapeHTML(item.date)} · 答对 ${item.correct}/${item.total}</span></div><span class="badge ${item.accuracy >= 80 ? "green" : item.accuracy >= 60 ? "blue" : "red"}">${item.accuracy}%</span></div>
        `).join("") : `<div class="empty">还没有本科目练习记录，先完成一组同步训练吧</div>`}
      </div>
    </section>
  `;
}

function taskRow(task) {
  const done = state.taskStatuses[task.id] === "completed";
  const lesson = getLesson(task.lessonId);
  return `
    <div class="task-row">
      <div class="task-check ${done ? "done" : ""}">${done ? `<svg viewBox="0 0 24 24" style="width:15px;height:15px"><path d="m5 12 4 4L19 6"/></svg>` : ""}</div>
      <div class="task-main"><strong>${escapeHTML(task.title)}</strong><span>${escapeHTML(getSubject(task.subjectId).name)} · ${escapeHTML(lesson?.title || "同步内容")} · ${escapeHTML(task.difficulty)}</span></div>
      ${done ? `<span class="badge green">已完成</span>` : `<button class="btn sm" data-task-start="${task.id}">去完成</button>`}
    </div>
  `;
}

function renderCourse() {
  const subject = currentSubject();
  const unit = currentUnit();
  const lesson = currentLesson();
  return `
    <div class="page-head">
      <div><h1>${escapeHTML(unit.title)}</h1><p>${escapeHTML(unit.intro)}</p></div>
      <div class="page-actions">
        <button class="btn" data-page="training">进入同步训练</button>
        <button class="btn primary" data-lesson-quiz="${lesson.id}">练一练本课</button>
      </div>
    </div>

    <div class="note-box">${escapeHTML(catalog.meta.copyrightNote)} ${escapeHTML(catalog.meta.editionNote)}</div>

    <div class="card panel section course-switch-panel">
      <div class="switch-row">
        <strong class="small">册别切换</strong>
        ${catalog.volumes.map(volume => `<button class="badge ${volume.id === ui.volumeId ? "green" : "gray"}" data-volume="${volume.id}" style="border:0">${escapeHTML(volume.label)}</button>`).join("")}
      </div>
      <div class="switch-row">
        <strong class="small">单元切换</strong>
        ${currentUnits().map(item => `<button class="badge ${item.id === unit.id ? "green" : "gray"}" data-unit="${item.id}" style="border:0">${escapeHTML(item.title)}</button>`).join("")}
      </div>
      <div class="switch-row">
        ${unit.goals.map(goal => `<span class="badge blue">${escapeHTML(goal)}</span>`).join("")}
      </div>
    </div>

    <div class="grid course-layout section">
      <div class="card panel">
        <div class="panel-head"><div><h3>内容目录</h3><p>共 ${currentUnits().length} 个单元 · 本科 ${allSubjectLessons().length} 课</p></div></div>
        <div class="lesson-list">
          ${currentLessons().map(item => `
            <button class="lesson-item ${item.id === lesson.id ? "active" : ""}" data-lesson="${item.id}">
              <div class="lesson-number">${escapeHTML(item.number)}</div>
              <div class="lesson-main"><strong>${escapeHTML(item.title)}</strong><span>${escapeHTML(item.meta)}</span></div>
              <div class="lesson-end">${state.learnedLessons.includes(item.id) ? `<span class="lesson-status">已学</span>` : `<span class="muted tiny">未学</span>`}</div>
            </button>
          `).join("")}
        </div>
      </div>

      <div>
        <div class="card detail-hero">
          <div><span class="badge green">${escapeHTML(subject.name)}</span><h2>${escapeHTML(lesson.number)} ${escapeHTML(lesson.title)}</h2><p>${escapeHTML(lesson.summary)}</p></div>
          <div class="detail-hero-actions">
            <button class="btn primary" data-lesson-done="${lesson.id}">${state.learnedLessons.includes(lesson.id) ? "重新标记学习" : "标记已学习"}</button>
            <button class="btn" data-lesson-quiz="${lesson.id}">同步训练</button>
          </div>
        </div>

        <div class="card panel section" style="margin-top:18px">
          <div class="tabs">
            <button class="tab ${ui.courseTab === "structure" ? "active" : ""}" data-course-tab="structure">内容脉络</button>
            <button class="tab ${ui.courseTab === "keypoints" ? "active" : ""}" data-course-tab="keypoints">重难点精讲</button>
            <button class="tab ${ui.courseTab === "deep" ? "active" : ""}" data-course-tab="deep">${subject.id === "chinese" ? "原文与精读" : subject.id === "math" ? "概念与公式" : "词汇与语法"}</button>
            <button class="tab ${ui.courseTab === "prompts" ? "active" : ""}" data-course-tab="prompts">自练任务</button>
            <button class="tab ${ui.courseTab === "extra" ? "active" : ""}" data-course-tab="extra">${subject.id === "chinese" ? "文体速览" : subject.id === "math" ? "方法速览" : "语言速览"}</button>
            <button class="tab ${ui.courseTab === "workshop" ? "active" : ""}" data-course-tab="workshop">单元任务</button>
          </div>
          ${renderCourseTab(lesson)}
        </div>
      </div>
    </div>
  `;
}

function renderCourseTab(lesson) {
  if (ui.courseTab === "structure") {
    const steps = lesson.structure || [];
    return `
      <div class="panel-head"><div><h3>学习脉络 · ${escapeHTML(lesson.title)}</h3><p>从整体定位到迁移复盘，前两步建立框架，后两步完成输出</p></div><span class="badge blue">${steps.length} 步闭环</span></div>
      <div class="flow">${steps.map((step, index) => `<div class="flow-step"><strong>${String(index + 1).padStart(2, "0")} ${escapeHTML(step.label)}</strong><span>${escapeHTML(step.focus)}</span></div>`).join("")}</div>
      <div class="note-box" style="margin-top:18px">脉络速记：先对照教材完成定位与梳理，再进入「重难点精讲」与「深度内容」，最后用「自练任务」检验闭环。</div>
    `;
  }
  if (ui.courseTab === "keypoints") {
    const points = lesson.keyPoints || [];
    const core = points.filter(item => item.level === "核心").length;
    const hard = points.filter(item => item.level === "难点").length;
    return `
      <div class="panel-head"><div><h3>重难点精讲 · ${escapeHTML(lesson.title)}</h3><p>核心概念、公式语法、易错辨析与考点迁移</p></div><span class="badge blue">${points.length} 项 · 核心 ${core} / 难点 ${hard}</span></div>
      ${points.map((item, index) => `
        <div class="key-point"><div class="key-point-head"><span class="badge ${item.level === "核心" ? "green" : item.level === "难点" ? "orange" : "blue"}">${escapeHTML(item.level)}</span><h4>${String(index + 1).padStart(2, "0")} ${escapeHTML(item.title)}</h4></div><p>${escapeHTML(item.content)}</p><div class="tip-box">方法提示：${escapeHTML(item.tip)}</div></div>
      `).join("")}
    `;
  }
  if (ui.courseTab === "deep") {
    return renderDeepContent(lesson);
  }
  if (ui.courseTab === "prompts") {
    const prompts = lesson.prompts || [];
    return `
      <div class="panel-head"><div><h3>自练任务 · ${escapeHTML(lesson.title)}</h3><p>按基础、提升、应用、自评分层完成，建议 20–30 分钟</p></div><span class="badge green">${prompts.length} 项</span></div>
      <div class="prompt-list enhanced">${prompts.map((prompt, index) => `<div class="prompt-item"><span class="prompt-num">${String(index + 1).padStart(2, "0")}</span><span>${escapeHTML(prompt)}</span></div>`).join("")}</div>
      <div class="note-box" style="margin-top:16px">完成自练后点击「同步训练」做对应题目，系统会自动归集错题并生成个性化复习。</div>
    `;
  }
  if (ui.courseTab === "extra") {
    const rows = lesson.extra?.rows || lesson.knowledgeIds.map(id => ({ name: getKnowledgeLabel(id), meta: "知识点", focus: "关联本课的讲解、练习与复习标签" }));
    return `
      <div class="panel-head"><div><h3>${escapeHTML(lesson.extra?.title || currentSubject().name + "学习支撑")}</h3><p>与当前内容配套的速览信息</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>项目</th><th>类别 / 作者</th><th>学习重点</th></tr></thead><tbody>
        ${rows.map(row => `<tr><td><strong>${escapeHTML(row.name)}</strong></td><td>${escapeHTML(row.meta)}</td><td>${escapeHTML(row.focus)}</td></tr>`).join("")}
      </tbody></table></div>
    `;
  }
  const workshop = currentUnit().workshop;
  return `
    <div class="panel-head"><div><h3>${escapeHTML(workshop.title)}</h3><p>单元综合任务、成果形式与自评标准</p></div>${workshop.duration ? `<span class="badge blue">${escapeHTML(workshop.duration)}</span>` : ""}</div>
    <div class="grid grid-2">
      <div><h4 style="margin:0 0 10px;font-size:14px">完成任务（${workshop.steps.length} 步）</h4><ol class="prompt-list">${workshop.steps.map(step => `<li>${escapeHTML(step)}</li>`).join("")}</ol></div>
      <div><h4 style="margin:0 0 10px;font-size:14px">自评清单（${workshop.checklist.length} 项）</h4>${workshop.checklist.map(item => `<div class="task-row"><div class="task-check"></div><div class="task-main"><strong style="font-weight:500">${escapeHTML(item)}</strong></div></div>`).join("")}</div>
    </div>
    ${workshop.deliverable || workshop.rubric ? `
      <div class="grid grid-2" style="margin-top:16px">
        ${workshop.deliverable ? `<div class="mini-card"><strong>成果形式</strong><p>${escapeHTML(workshop.deliverable)}</p></div>` : ""}
        ${workshop.rubric ? `<div class="mini-card"><strong>评价权重</strong><p>${escapeHTML(workshop.rubric)}</p></div>` : ""}
      </div>` : ""}
  `;
}

function renderDeepContent(lesson) {
  const deep = getDeepContent(lesson.id, currentUnit().id);
  const subject = currentSubject();
  const hasContent = deep.concepts.length || deep.formulas.length || deep.examples.length || deep.vocabulary.length || deep.phrases.length || deep.grammar.length || deep.source || deep.study.length || (deep.confusions || []).length || (deep.tables || []).length || (deep.template || []).length;

  if (!hasContent) {
    return `<div class="empty">本科深度内容正在整理中。当前可先看“重难点精讲”和“自练任务”。</div>`;
  }

  const conceptsHTML = deep.concepts.length ? `
    <div class="deep-section"><h4>基础概念</h4><div class="grid grid-2">
      ${deep.concepts.map(item => `<div class="mini-card"><strong>${escapeHTML(item.term)}</strong><p>${escapeHTML(item.definition)}</p></div>`).join("")}
    </div></div>` : "";

  const sourceHTML = deep.source ? `
    <div class="deep-section">
      <h4>${escapeHTML(deep.source.title)}</h4>
      <div class="note-box">${escapeHTML(deep.source.notice)}</div>
      <div class="source-box"><div class="source-label">原文</div><div class="source-text">${escapeHTML(deep.source.original)}</div></div>
      ${deep.source.translation ? `<div class="source-box translation"><div class="source-label">翻译 / 疏通</div><div class="source-text">${escapeHTML(deep.source.translation)}</div></div>` : ""}
      ${deep.source.notes?.length ? `<div class="source-box"><div class="source-label">注释</div><ul>${deep.source.notes.map(note => `<li>${escapeHTML(note)}</li>`).join("")}</ul></div>` : ""}
    </div>` : deep.notice ? `<div class="deep-section"><div class="note-box">${escapeHTML(deep.notice)}</div></div>` : "";

  const studyHTML = deep.study.length ? `
    <div class="deep-section"><h4>逐段精读卡</h4>
      ${deep.study.map(item => `<div class="study-card"><div class="study-title">${escapeHTML(item.title)}</div><div class="study-quote">${escapeHTML(item.quote)}</div><p>${escapeHTML(item.analysis)}</p></div>`).join("")}
    </div>` : "";

  const formulasHTML = deep.formulas.length ? `
    <div class="deep-section"><h4>公式与法则</h4><div class="grid grid-2">
      ${deep.formulas.map(item => `<div class="formula-card"><strong>${escapeHTML(item.name)}</strong><div class="formula-expression">${escapeHTML(item.expression)}</div><p>${escapeHTML(item.note)}</p></div>`).join("")}
    </div></div>` : "";

  const examplesHTML = deep.examples.length ? `
    <div class="deep-section"><h4>例题精讲</h4>
      ${deep.examples.map((item, index) => `<div class="example-card"><strong>例${index + 1}：${escapeHTML(item.question)}</strong><ol>${item.steps.map(step => `<li>${escapeHTML(step)}</li>`).join("")}</ol><div class="answer-line">答案：${escapeHTML(item.answer)}</div></div>`).join("")}
    </div>` : "";

  const vocabHTML = deep.vocabulary.length ? `
    <div class="deep-section"><h4>核心单词</h4><div class="vocab-grid">
      ${deep.vocabulary.map(item => `<div class="vocab-item"><strong>${escapeHTML(item.word)}</strong><span>${escapeHTML(item.meaning)}</span>${item.example ? `<small>${escapeHTML(item.example)}</small>` : ""}</div>`).join("")}
    </div></div>` : "";

  const phrasesHTML = deep.phrases.length ? `
    <div class="deep-section"><h4>常用短语</h4><div class="grid grid-2">
      ${deep.phrases.map(item => `<div class="mini-card"><strong>${escapeHTML(item.phrase)}</strong><p>${escapeHTML(item.meaning)}</p></div>`).join("")}
    </div></div>` : "";

  const grammarHTML = deep.grammar.length ? `
    <div class="deep-section"><h4>语法精讲</h4>
      ${deep.grammar.map(item => `<div class="grammar-card"><strong>${escapeHTML(item.title)}</strong><p>${escapeHTML(item.rule)}</p><div class="answer-line">例：${escapeHTML(item.example)}</div></div>`).join("")}
    </div>` : "";

  const minorHTML = [
    (deep.confusions || []).length ? `
      <div class="deep-section"><h4>易混概念辨析</h4><div class="grid grid-2">
        ${deep.confusions.map(item => `<div class="mini-card"><strong>${escapeHTML(item.pair)}</strong><p>${escapeHTML(item.difference)}</p></div>`).join("")}
      </div></div>` : "",
    (deep.tables || []).length ? `
      <div class="deep-section"><h4>专题对照表</h4>
        ${deep.tables.map(item => `<div class="mini-card"><strong>${escapeHTML(item.title)}</strong><div class="table-wrap"><table><thead><tr>${item.headers.map(h => `<th>${escapeHTML(h)}</th>`).join("")}</tr></thead><tbody>${item.rows.map(row => `<tr>${row.map(cell => `<td>${escapeHTML(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`).join("")}
      </div>` : "",
    (deep.template || []).length ? `
      <div class="deep-section"><h4>答题模板</h4>
        ${deep.template.map(item => `<div class="grammar-card"><strong>${escapeHTML(item.title)}</strong><ol>${item.steps.map(step => `<li>${escapeHTML(step)}</li>`).join("")}</ol></div>`).join("")}
      </div>` : ""
  ].join("");

  return `
    <div class="panel-head"><div><h3>深度内容 · ${escapeHTML(lesson.title)}</h3><p>${escapeHTML(subject.name)} · 可对照教材直接学习</p></div></div>
    ${subject.id === "chinese" ? sourceHTML + studyHTML + conceptsHTML : ""}
    ${subject.id === "math" ? conceptsHTML + formulasHTML + examplesHTML : ""}
    ${subject.id === "english" ? vocabHTML + phrasesHTML + grammarHTML + conceptsHTML : ""}
    ${MINOR_SUBJECT_IDS.includes(subject.id) ? conceptsHTML + minorHTML : ""}
  `;
}

function renderTraining() {
  if (ui.quiz) return ui.quiz.finished ? renderQuizResult() : renderQuiz();
  const subject = currentSubject();
  const weak = weakKnowledgePoints();
  const recommended = weak.length ? weak[0] : { id: catalog.knowledgePoints.find(point => point.subjectId === ui.subjectId)?.id, count: 0 };
  return `
    <div class="page-head">
      <div><h1>同步训练</h1><p>支持选择题、填空题和解答题；提交后显示解析、参考答案或评分依据。</p></div>
      <div class="page-actions"><button class="btn" data-page="wrong">查看错题复习</button></div>
    </div>
    <div class="grid grid-2">
      <div class="card panel">
        <div class="panel-head"><div><h3>选择训练范围</h3><p>一套训练建议 5–8 题</p></div></div>
        <div class="quiz-toolbar" style="padding:0">
          <div class="field"><label for="quizLesson">内容</label><select id="quizLesson">
            ${currentUnits().map(unit => `<optgroup label="${escapeHTML(unit.title)}">${unit.lessons.map(lesson => `<option value="${lesson.id}">${escapeHTML(lesson.number)} ${escapeHTML(lesson.title)}</option>`).join("")}</optgroup>`).join("")}
          </select></div>
          <div class="field"><label for="quizDifficulty">难度</label><select id="quizDifficulty"><option>全部</option><option>基础</option><option>提升</option><option>拓展</option></select></div>
          <div class="field"><label for="quizType">题型</label><select id="quizType"><option value="all">全部</option><option value="choice">选择题</option><option value="fill">填空题</option><option value="short">解答题</option></select></div>
          <button class="btn primary" data-start-lesson-quiz>开始练习</button>
        </div>
        <div class="note-box" style="margin-top:16px">填空题按标准答案匹配，解答题按关键词覆盖度评分并显示参考答案；写作与口语任务可在后续版本接入教师评语。</div>
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>为你推荐</h3><p>依据错题和知识点掌握情况</p></div><span class="badge orange">个性化</span></div>
        <p style="margin:0 0 14px;color:var(--ink-2)">优先复习：<strong>${escapeHTML(getKnowledgeLabel(recommended.id))}</strong>${recommended.count ? `，累计错 ${recommended.count} 次` : "，当前暂无明显薄弱点"}</p>
        <button class="btn" data-review-kp="${recommended.id}">生成 5 题复习</button>
        <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap">
          ${catalog.knowledgePoints.filter(point => point.subjectId === ui.subjectId).map(point => `<button class="badge gray" data-review-kp="${point.id}" style="border:0">${escapeHTML(point.label)}</button>`).join("")}
        </div>
      </div>
    </div>
    <div class="card panel section">
      <div class="panel-head"><div><h3>题库概览</h3><p>本科已配置 ${allSubjectQuestions().length} 道样题</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>单元 / 章节</th><th>选择</th><th>填空</th><th>解答</th><th>合计</th></tr></thead><tbody>
        ${currentUnits().map(unit => {
          const lessonIds = new Set(unit.lessons.map(lesson => lesson.id));
          const items = allSubjectQuestions().filter(question => lessonIds.has(question.lessonId));
          return `<tr><td><strong>${escapeHTML(unit.title)}</strong></td><td>${items.filter(q => getQuestionType(q.type) === "choice").length}</td><td>${items.filter(q => getQuestionType(q.type) === "fill").length}</td><td>${items.filter(q => getQuestionType(q.type) === "short").length}</td><td>${items.length}</td></tr>`;
        }).join("")}
      </tbody></table></div>
    </div>
  `;
}

function startQuiz(ids, title, mode = "lesson", taskId = null) {
  const uniqueIds = [...new Set(ids)].filter(id => getQuestion(id));
  if (!uniqueIds.length) {
    toast("没有可用的题目，请换一个范围");
    return;
  }
  ui.quiz = { subjectId: ui.subjectId, taskId, mode, title, ids: uniqueIds, index: 0, selected: null, typed: "", submitted: false, answers: [], finished: false };
  render();
}

function renderQuiz() {
  const quiz = ui.quiz;
  const question = getQuestion(quiz.ids[quiz.index]);
  const type = getQuestionType(question.type);
  const correct = quiz.submitted ? isAnswerCorrect(question, quiz.selected, quiz.typed) : false;
  const percent = Math.round((quiz.index / quiz.ids.length) * 100);
  const hasAnswer = type === "choice" ? quiz.selected !== null : Boolean((quiz.typed || "").trim());
  const answerText = type === "choice" ? "" : `<div class="reference-answer">参考答案：${escapeHTML(question.answer)}</div>`;
  return `
    <div class="page-head"><div><h1>${escapeHTML(quiz.title)}</h1><p>第 ${quiz.index + 1} / ${quiz.ids.length} 题 · ${escapeHTML(getQuestionTypeLabel(type))} · ${escapeHTML(question.difficulty)} · ${escapeHTML(getKnowledgeLabel(question.kp))}</p></div><button class="btn" data-quiz-exit>退出练习</button></div>
    <div class="quiz-progress"><span style="width:${percent}%"></span></div>
    <div class="card quiz-card">
      <div class="quiz-top"><span class="badge ${getDifficultyClass(question.difficulty)}">${escapeHTML(question.difficulty)}</span><span class="badge blue">${escapeHTML(getQuestionTypeLabel(type))}</span><span class="muted small">${escapeHTML(getKnowledgeLabel(question.kp))}</span></div>
      <div class="question-stem">${escapeHTML(question.stem)}</div>
      ${renderAnswerArea(question, quiz)}
      ${quiz.submitted ? `<div class="explanation"><strong>${correct ? "回答正确。" : "回答有误。"}</strong> ${escapeHTML(question.explanation)}${answerText}</div>` : ""}
      <div class="quiz-footer">
        <span class="muted small">${quiz.submitted ? "已提交，查看解析后进入下一题" : type === "choice" ? "选择答案后提交" : "输入答案后提交"}</span>
        ${quiz.submitted ? `<button class="btn primary" data-next-question>${quiz.index === quiz.ids.length - 1 ? "查看结果" : "下一题"}</button>` : `<button class="btn primary" data-submit-answer ${hasAnswer ? "" : "disabled"}>提交答案</button>`}
      </div>
    </div>
  `;
}

function submitAnswer() {
  const quiz = ui.quiz;
  if (!quiz || quiz.submitted) return;
  const question = getQuestion(quiz.ids[quiz.index]);
  const type = getQuestionType(question.type);
  const hasAnswer = type === "choice" ? quiz.selected !== null : Boolean((quiz.typed || "").trim());
  if (!hasAnswer) return;
  quiz.submitted = true;
  quiz.answers.push({ questionId: question.id, selected: quiz.selected, typed: quiz.typed || "", correct: isAnswerCorrect(question, quiz.selected, quiz.typed) });
  render();
}

function nextQuestion() {
  const quiz = ui.quiz;
  if (!quiz) return;
  if (quiz.index < quiz.ids.length - 1) {
    quiz.index += 1;
    quiz.selected = null;
    quiz.typed = "";
    quiz.submitted = false;
    render();
    return;
  }
  finishQuiz();
}

function finishQuiz() {
  const quiz = ui.quiz;
  const correct = quiz.answers.filter(item => item.correct).length;
  const accuracy = Math.round((correct / quiz.ids.length) * 100);
  const date = new Date().toLocaleString("zh-CN", { hour12: false }).replace(/\//g, "-");

  state.quizHistory.push({ subjectId: quiz.subjectId, title: quiz.title, total: quiz.ids.length, correct, accuracy, date });

  quiz.answers.filter(item => !item.correct).forEach(item => {
    const question = getQuestion(item.questionId);
    const existing = state.wrongBook.find(wrong => wrong.questionId === item.questionId);
    if (existing) {
      existing.wrongCount += 1;
      existing.mastered = false;
      existing.lastWrongAt = date;
    } else {
      state.wrongBook.push({ questionId: item.questionId, subjectId: question.subjectId, wrongCount: 1, mastered: false, lastWrongAt: date });
    }
  });

  quiz.answers.filter(item => item.correct).forEach(item => {
    const existing = state.wrongBook.find(wrong => wrong.questionId === item.questionId);
    if (existing && existing.wrongCount > 0) existing.wrongCount = Math.max(0, existing.wrongCount - 1);
    if (existing && existing.wrongCount === 0) existing.mastered = true;
  });

  if (quiz.mode === "task" && quiz.taskId && accuracy >= 60) state.taskStatuses[quiz.taskId] = "completed";

  quiz.correct = correct;
  quiz.accuracy = accuracy;
  quiz.finished = true;
  saveState();
  render();
}

function renderQuizResult() {
  const quiz = ui.quiz;
  const wrongCount = quiz.ids.length - quiz.correct;
  const level = quiz.accuracy >= 85 ? "掌握扎实" : quiz.accuracy >= 60 ? "基本掌握" : "需要加强";
  return `
    <div class="page-head"><div><h1>练习结果</h1><p>${escapeHTML(quiz.title)}</p></div></div>
    <div class="card result-card">
      <div class="result-score">${quiz.accuracy}%</div>
      <p class="muted">${level} · ${escapeHTML(new Date().toLocaleDateString("zh-CN"))}</p>
      <div class="result-grid"><div><strong>${quiz.ids.length}</strong><span>练习题目</span></div><div><strong>${quiz.correct}</strong><span>答对题数</span></div><div><strong>${wrongCount}</strong><span>进入错题复习</span></div></div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        ${wrongCount ? `<button class="btn primary" data-retry-wrong>立即重做错题</button>` : `<button class="btn primary" data-page="training">再做一组</button>`}
        <button class="btn" data-page="dashboard">返回首页</button>
        <button class="btn ghost" data-quiz-exit>退出练习</button>
      </div>
    </div>
  `;
}

function renderTasks() {
  const tasks = state.assignedTasks.filter(task => task.subjectId === ui.subjectId && (ui.taskFilter === "all" || (state.taskStatuses[task.id] === "completed") === (ui.taskFilter === "completed")));
  return `
    <div class="page-head">
      <div><h1>班级任务</h1><p>当前学科：${escapeHTML(currentSubject().name)}。老师发布的任务会同步到学生端。</p></div>
      <div class="page-actions">
        <button class="btn ${ui.taskFilter === "pending" ? "primary" : ""}" data-task-filter="pending">待完成</button>
        <button class="btn ${ui.taskFilter === "completed" ? "primary" : ""}" data-task-filter="completed">已完成</button>
        <button class="btn ${ui.taskFilter === "all" ? "primary" : ""}" data-task-filter="all">全部</button>
      </div>
    </div>
    <div class="card panel">
      <div class="panel-head"><div><h3>任务列表</h3><p>本科目共 ${state.assignedTasks.filter(task => task.subjectId === ui.subjectId).length} 项任务</p></div></div>
      ${tasks.length ? tasks.map(task => {
        const done = state.taskStatuses[task.id] === "completed";
        return `<div class="task-row" style="padding:17px 0"><div class="task-check ${done ? "done" : ""}">${done ? `<svg viewBox="0 0 24 24" style="width:15px;height:15px"><path d="m5 12 4 4L19 6"/></svg>` : ""}</div><div class="task-main"><strong>${escapeHTML(task.title)}</strong><span>${escapeHTML(task.creator)} · ${escapeHTML(getLesson(task.lessonId)?.title || "同步内容")} · ${escapeHTML(task.difficulty)}</span></div><span class="task-due">截止 ${escapeHTML(task.due)}</span>${done ? `<span class="badge green">已完成</span>` : `<button class="btn sm primary" data-task-start="${task.id}">开始任务</button>`}</div>`;
      }).join("") : `<div class="empty">该分类下暂无任务</div>`}
    </div>
    <div class="note-box section">任务完成后会自动记录成绩；正确率达到 60% 时，任务状态会更新为“已完成”。</div>
  `;
}

function startTask(taskId) {
  const task = state.assignedTasks.find(item => item.id === taskId);
  if (!task) return;
  let questions = questionBank.filter(question => question.subjectId === task.subjectId && question.lessonId === task.lessonId && question.difficulty === task.difficulty);
  if (!questions.length) questions = questionBank.filter(question => question.subjectId === task.subjectId && question.lessonId === task.lessonId);
  ui.subjectId = task.subjectId;
  state.subjectId = task.subjectId;
  saveState();
  startQuiz(questions.map(question => question.id), task.title, "task", task.id);
}

function renderWrong() {
  const active = state.wrongBook.filter(item => !item.mastered && getQuestion(item.questionId)?.subjectId === ui.subjectId);
  const mastered = state.wrongBook.filter(item => item.mastered && getQuestion(item.questionId)?.subjectId === ui.subjectId);
  const weak = weakKnowledgePoints();
  return `
    <div class="page-head">
      <div><h1>错题复习</h1><p>当前学科：${escapeHTML(currentSubject().name)}。错题按知识点归集，重做答对后自动移出待复习列表。</p></div>
      <div class="page-actions"><button class="btn primary" data-retry-wrong ${active.length ? "" : "disabled"}>错题重练</button><button class="btn" data-review-kp="${weak[0]?.id || catalog.knowledgePoints.find(point => point.subjectId === ui.subjectId)?.id}">个性化复习</button></div>
    </div>
    <div class="grid grid-3">
      <div class="card stat-card"><div class="stat-icon red"><svg viewBox="0 0 24 24"><path d="M4 4h16v13l-4 3H4z"/></svg></div><div class="stat-copy"><span>待复习</span><strong>${active.length}</strong><small>道题目</small></div></div>
      <div class="card stat-card"><div class="stat-icon"><svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg></div><div class="stat-copy"><span>已掌握</span><strong>${mastered.length}</strong><small>道题目</small></div></div>
      <div class="card stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div><div class="stat-copy"><span>薄弱知识点</span><strong>${weak.length}</strong><small>个知识点</small></div></div>
    </div>
    <div class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>待复习题目</h3><p>按最近错误时间排列</p></div></div>
        ${active.length ? [...active].reverse().map(item => {
          const question = getQuestion(item.questionId);
          return `<div class="wrong-item"><div class="wrong-stem">${escapeHTML(question.stem)}</div><div class="wrong-meta"><span class="badge ${getDifficultyClass(question.difficulty)}">${escapeHTML(question.difficulty)}</span><span class="badge gray">${escapeHTML(getKnowledgeLabel(question.kp))}</span><span class="muted tiny">错 ${item.wrongCount} 次 · ${escapeHTML(item.lastWrongAt)}</span><button class="link-button" data-mark-mastered="${item.questionId}">标记为已掌握</button></div></div>`;
        }).join("") : `<div class="empty">暂无错题，继续保持</div>`}
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>知识点掌握分布</h3><p>错误次数越多，复习优先级越高</p></div></div>
        ${weak.length ? weak.map(item => `<div class="task-row"><div class="task-main"><strong>${escapeHTML(getKnowledgeLabel(item.id))}</strong><span>累计错误 ${item.count} 次</span></div><span class="badge orange">优先复习</span><button class="btn sm" data-review-kp="${item.id}">练 5 题</button></div>`).join("") : `<div class="empty">完成练习后，这里会显示薄弱知识点</div>`}
      </div>
    </div>
  `;
}

function buildReciteItems(subjectId, volumeId = ui.reciteVolume || "all") {
  const items = [];
  const inVolume = (id) => volumeId === "all" || id === volumeId;

  if (subjectId === "chinese") {
    const subject = getSubject("chinese");
    subject.units.forEach(unit => {
      if (!inVolume(unit.volumeId)) return;
      unit.lessons.forEach(lesson => {
        const deep = deepContent.lessons[lesson.id];
        if (deep?.source) {
          items.push({
            id: `recite-${lesson.id}`,
            subjectId: "chinese",
            title: deep.source.title,
            kind: lesson.id === "zh-1-1" || lesson.id === "zh-1-2" ? "现代文全文" : "古诗文全文",
            content: deep.source.original,
            translation: deep.source.translation || "",
            note: deep.source.notice || "",
            lessonId: lesson.id,
            unitTitle: unit.title
          });
        } else if (deep?.study?.length) {
          items.push({
            id: `recite-${lesson.id}-study`,
            subjectId: "chinese",
            title: `《${lesson.title}》重点语句`,
            kind: "重点语句",
            content: deep.study.map(item => `【${item.title}】${item.quote}\n${item.analysis}`).join("\n\n"),
            translation: "",
            note: "现代文版权作品仅保留短句赏析和精读卡，请对照课本背诵指定段落。",
            lessonId: lesson.id,
            unitTitle: unit.title
          });
        }
      });
    });
  }

  if (subjectId === "math") {
    const subject = getSubject("math");
    subject.units.forEach(unit => {
      if (!inVolume(unit.volumeId)) return;
      const unitDeep = deepContent.units[unit.id] || {};
      const concepts = [...(unitDeep.concepts || [])];
      const formulas = [...(unitDeep.formulas || [])];
      unit.lessons.forEach(lesson => {
        const lessonDeep = deepContent.lessons[lesson.id] || {};
        (lessonDeep.concepts || []).forEach(item => {
          if (!concepts.some(c => c.term === item.term)) concepts.push(item);
        });
        (lessonDeep.formulas || []).forEach(item => {
          if (!formulas.some(f => f.name === item.name)) formulas.push(item);
        });
      });
      if (!concepts.length && !formulas.length) return;
      const cText = concepts.map(item => `【${item.term}】${item.definition}`).join("\n");
      const fText = formulas.map(item => `【${item.name}】${item.expression}${item.note ? `  — ${item.note}` : ""}`).join("\n");
      items.push({
        id: `recite-ma-${unit.id}`,
        subjectId: "math",
        title: `${unit.title} · 公式与原理`,
        kind: "公式与原理",
        content: `${cText ? "定义与原理\n" + cText : ""}${cText && fText ? "\n\n" : ""}${fText ? "公式与法则\n" + fText : ""}`,
        translation: "",
        note: "背诵顺序：定义 → 符号含义 → 适用条件 → 公式变形；默写后对照教材核对，并用 1 道题验证。",
        lessonId: unit.lessons[0]?.id,
        unitTitle: unit.title
      });
    });
  }

  if (subjectId === "english") {
    const subject = getSubject("english");
    Object.entries(deepContent.units).filter(([id]) => id.startsWith("en-")).forEach(([id, data]) => {
      const unit = subject.units.find(item => item.id === id);
      if (!unit || !inVolume(unit.volumeId)) return;
      const vocabulary = data.vocabulary.map(item => `${item.word}  ${item.meaning}${item.example ? `  / ${item.example}` : ""}`).join("\n");
      const phrases = data.phrases.map(item => `${item.phrase}  ${item.meaning}`).join("\n");
      const grammar = data.grammar.map(item => `【${item.title}】${item.rule}\n例：${item.example}`).join("\n\n");
      items.push({
        id: `recite-${id}`,
        subjectId: "english",
        title: `${unit?.title || id} · 单词短语`,
        kind: "单词短语",
        content: `核心单词\n${vocabulary}\n\n常用短语\n${phrases}\n\n语法要点\n${grammar}`,
        translation: "",
        note: "按单元背诵：先背单词，再背短语，最后用语法要点造句。",
        lessonId: unit?.lessons[0]?.id,
        unitTitle: unit?.title || id
      });
    });
  }

  if (["morality", "history", "geography", "biology"].includes(subjectId)) {
    const subject = getSubject(subjectId);
    const theme = typeof MINOR_THEME !== "undefined" ? MINOR_THEME[subjectId] : null;
    subject.units.forEach(unit => {
      if (!inVolume(unit.volumeId)) return;
      const deep = deepContent.units[unit.id] || {};
      const list = (deep.concepts || []).map((c, i) => `${i + 1}. 【${c.term}】${c.definition}`).join("\n");
      const confuse = (deep.confusions || []).map(c => `【${c.pair}】${c.difference}`).join("\n");
      const tables = (deep.tables || []).map(t => `【${t.title}】\n${[t.headers.join(" | ")].concat(t.rows.map(r => r.join(" | "))).join("\n")}`).join("\n\n");
      const templates = (deep.template || []).map(t => `【${t.title}】\n${t.steps.join("\n")}`).join("\n\n");
      const content = [
        list ? "核心知识清单\n" + list : "",
        confuse ? "易混概念辨析\n" + confuse : "",
        tables ? "专题对照\n" + tables : "",
        templates ? "答题模板\n" + templates : ""
      ].filter(Boolean).join("\n\n");
      if (!content) return;
      items.push({
        id: `recite-${unit.id}`,
        subjectId,
        title: `${unit.title} · 考点清单`,
        kind: theme ? `${theme.name}考点` : "知识清单",
        content,
        translation: "",
        note: theme ? theme.tip : "对照知识清单默写自测，再用隐藏功能检查易混概念。",
        lessonId: unit.lessons[0]?.id,
        unitTitle: unit.title
      });
    });
  }

  return items;
}

function renderRecite() {
  const items = buildReciteItems(ui.reciteSubject);
  const recited = state.recited || [];
  const done = items.filter(item => recited.includes(item.id)).length;
  const percent = items.length ? Math.round((done / items.length) * 100) : 0;
  const subjectName = getSubject(ui.reciteSubject).name;

  return `
    <div class="page-head">
      <div><h1>重难点背诵清单</h1><p>七科重难点与知识清单、易混辨析、专题对照和答题模板，集中背诵与打卡。</p></div>
      <div class="page-actions">
        <button class="btn" data-recite-mark-all>全部标记已背</button>
        <button class="btn" data-recite-reset>重置本科进度</button>
      </div>
    </div>

    <div class="card panel">
      <div class="panel-head">
        <div><h3>背诵进度</h3><p>当前学科：${escapeHTML(subjectName)} · 已背 ${done} / ${items.length} 项</p></div>
        <span class="badge green">${percent}%</span>
      </div>
      <div class="quiz-progress"><span style="width:${percent}%"></span></div>
      <div class="switch-row" style="margin-top:16px">
        ${catalog.subjects.map(item => `<button class="badge ${ui.reciteSubject === item.id ? "green" : "gray"}" data-recite-subject="${item.id}" style="border:0;display:inline-flex;align-items:center;gap:6px"><span class="subject-badge" style="background:${item.themeColor}">${escapeHTML(item.short)}</span>${escapeHTML(item.name)}</button>`).join("")}
      </div>
      <div class="switch-row">
        <strong class="small">册别筛选</strong>
        <button class="badge ${ui.reciteVolume === "all" ? "green" : "gray"}" data-recite-volume="all" style="border:0">全部六册</button>
        ${catalog.volumes.map(volume => `<button class="badge ${ui.reciteVolume === volume.id ? "green" : "gray"}" data-recite-volume="${volume.id}" style="border:0">${escapeHTML(volume.label)}</button>`).join("")}
      </div>
    </div>

    <div class="note-box section">${ui.reciteSubject === "chinese" ? "古诗文、文言文保留完整原文和翻译；现代文仅保留重点短句与精读卡，请对照课本背诵教师指定段落。" : ui.reciteSubject === "math" ? "按章节整理必须记忆的定义、原理、公式与法则，含符号含义和适用条件；建议默写后使用隐藏功能自测。" : ui.reciteSubject === "english" ? "英语按单元集中保留核心单词、常用短语和语法要点；建议在背诵时使用隐藏功能自测。" : (typeof MINOR_THEME !== "undefined" && MINOR_THEME[ui.reciteSubject] ? MINOR_THEME[ui.reciteSubject].tip : "按单元整理核心知识清单、易混辨析与专题模板，建议配合隐藏功能默写自测。")}</div>

    <div class="grid grid-2 section">
      ${items.map(item => {
        const isDone = recited.includes(item.id);
        const hidden = ui.reciteHidden[item.id];
        return `
          <div class="card recite-card ${isDone ? "done" : ""}">
            <div class="panel-head">
              <div><h3>${escapeHTML(item.title)}</h3><p>${escapeHTML(item.unitTitle)} · ${escapeHTML(item.kind)}</p></div>
              <span class="badge ${isDone ? "green" : "gray"}">${isDone ? "已背" : "待背"}</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
              <button class="btn sm" data-recite-hide="${item.id}">${hidden ? "显示内容" : "隐藏内容"}</button>
              <button class="btn sm ${isDone ? "" : "primary"}" data-recite-toggle="${item.id}">${isDone ? "取消已背" : "标记已背"}</button>
              ${item.lessonId ? `<button class="btn sm ghost" data-lesson="${item.lessonId}">查看课程</button>` : ""}
            </div>
            <div class="recite-content ${hidden ? "hidden" : ""}">${escapeHTML(item.content)}</div>
            ${item.translation ? `<div class="source-box translation" style="margin-top:12px"><div class="source-label">翻译 / 疏通</div><div class="source-text">${escapeHTML(item.translation)}</div></div>` : ""}
            ${item.note ? `<div class="note-box" style="margin-top:12px">${escapeHTML(item.note)}</div>` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderSpecial() {
  const data = (typeof SPECIAL_DATA !== "undefined" && SPECIAL_DATA) || { categories: [], items: [] };
  const cats = data.categories || [];
  const cat = cats.find(item => item.id === ui.specialCat) || cats[0] || { name: "专项积累", tip: "", icon: "⭐" };
  const groups = cat.groups || [];
  const groupId = groups.length ? (groups.some(g => g.id === ui.specialGroup) ? ui.specialGroup : groups[0].id) : "";
  const all = (data.items || []).filter(item => item.cat === cat.id && (!groupId || item.group === groupId));
  const keyword = String(ui.specialSearch || "").trim().toLowerCase();
  const items = keyword
    ? all.filter(item => [item.term, item.detail, item.example, item.tag].join(" ").toLowerCase().includes(keyword))
    : all;
  const checked = state.specialChecked || [];
  const done = all.filter(item => checked.includes(item.id)).length;
  const percent = all.length ? Math.round(done / all.length * 100) : 0;

  return `
    <div class="page-head">
      <div><h1>九类专项积累</h1><p>初高中单词、语法、作文、文言文、阅读、诗词、名句、成语与公式，随查随背，配合隐藏功能默写自测。</p></div>
      <div class="page-actions">
        <button class="btn" data-special-mark-all>全部标记已背</button>
        <button class="btn" data-special-reset>重置本类进度</button>
      </div>
    </div>

    <div class="card panel">
      <div class="panel-head">
        <div><h3>${escapeHTML(cat.icon)} ${escapeHTML(cat.name)}${groupId ? ` · ${escapeHTML((groups.find(g => g.id === groupId) || {}).name || "")}` : ""}进度</h3><p>共 ${all.length} 条 · 已背 ${done} 条${keyword ? ` · 筛选出 ${items.length} 条` : ""}</p></div>
        <span class="badge green">${percent}%</span>
      </div>
      <div class="quiz-progress"><span style="width:${percent}%"></span></div>
      <div class="switch-row" style="margin-top:16px">
        ${cats.map(item => `<button class="badge ${cat.id === item.id ? "green" : "gray"}" data-special-cat="${item.id}" style="border:0;display:inline-flex;align-items:center;gap:5px">${escapeHTML(item.icon)} ${escapeHTML(item.name)}</button>`).join("")}
      </div>
      ${groups.length ? `<div class="switch-row" style="margin-top:12px">
        <strong class="small">子分类</strong>
        ${groups.map(g => `<button class="badge ${groupId === g.id ? "orange" : "gray"}" data-special-group="${g.id}" style="border:0">${escapeHTML(g.name)}</button>`).join("")}
      </div>` : ""}
      <div class="switch-row">
        <strong class="small">快速查找</strong>
        <input id="specialSearch" class="special-search" type="search" placeholder="输入关键词筛选本类条目" value="${escapeHTML(ui.specialSearch)}" data-special-search>
      </div>
    </div>

    <div class="note-box section">${escapeHTML(cat.tip || "按条目逐条默写，勾选已背后可在小程序端继续复习。")}</div>

    <div class="grid grid-2 section">
      ${items.length ? items.map(item => {
        const isDone = checked.includes(item.id);
        const hidden = ui.specialHidden[item.id];
        const body = `${item.detail}${item.example ? `\n${item.example}` : ""}`;
        return `
          <div class="card recite-card ${isDone ? "done" : ""}">
            <div class="panel-head">
              <div><h3>${escapeHTML(item.term)}</h3><p>${escapeHTML(cat.name)} · ${escapeHTML(item.tag || "专项")}</p></div>
              <span class="badge ${isDone ? "green" : "gray"}">${isDone ? "已背" : "待背"}</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
              <button class="btn sm" data-special-hide="${item.id}">${hidden ? "显示内容" : "隐藏内容"}</button>
              <button class="btn sm ${isDone ? "" : "primary"}" data-special-toggle="${item.id}">${isDone ? "取消已背" : "标记已背"}</button>
            </div>
            <div class="recite-content ${hidden ? "hidden" : ""}">${escapeHTML(body)}</div>
          </div>
        `;
      }).join("") : `<div class="empty">没有匹配的条目，换个关键词试试</div>`}
    </div>
  `;
}

async function refreshClassOverview() {
  if (!CloudStore.isCloud() || !Auth.isTeacher()) return;
  const result = await CloudStore.fetchClassOverview();
  if (result.error) classOverviewError = result.error.message;
  else { classOverview = result.data; classOverviewError = ""; }
  if (ui.page === "teacher") render();
}

function renderTeacher() {
  const subject = currentSubject();
  const tasks = state.assignedTasks.filter(task => task.subjectId === ui.subjectId);
  const pending = tasks.filter(task => state.taskStatuses[task.id] !== "completed").length;
  const overview = classOverview;
  const className = (currentAccount && currentAccount.className) || "";
  const studentCount = overview ? overview.studentCount : 0;
  return `
    <div class="page-head"><div><h1>${escapeHTML(subject.name)}班级学情总览</h1><p>${escapeHTML(className)} · 学员首次登录并完善资料后，学习进度自动汇总到这里（只读）。</p></div><div class="page-actions"><button class="btn" data-refresh-class>刷新学情</button><button class="btn primary" data-open-assign>布置新任务</button></div></div>
    <div class="grid grid-4">
      <div class="card stat-card"><div class="stat-icon"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg></div><div class="stat-copy"><span>学生人数</span><strong>${overview ? studentCount : "—"}</strong><small>${escapeHTML(className)}</small></div></div>
      <div class="card stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg></div><div class="stat-copy"><span>平均完成率</span><strong>${overview && studentCount ? overview.avgLessonPercent + "%" : "—"}</strong><small>全册课程进度</small></div></div>
      <div class="card stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg></div><div class="stat-copy"><span>平均正确率</span><strong>${overview && studentCount ? overview.avgAccuracy + "%" : "—"}</strong><small>同步训练统计</small></div></div>
      <div class="card stat-card"><div class="stat-icon red"><svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/></svg></div><div class="stat-copy"><span>待跟进任务</span><strong>${pending}</strong><small>本科目未闭合</small></div></div>
    </div>
    <div class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>学生进度</h3><p>云端只读数据，按班级与账号自动隔离</p></div><span class="badge ${overview ? "green" : "gray"}">${overview ? "已同步" : "加载中"}</span></div>
        ${classOverviewError ? `<div class="auth-error">${escapeHTML(classOverviewError)}</div>` : ""}
        ${!overview ? `<div class="empty">正在加载云端班级学情…</div>` : studentCount ? `<div class="table-wrap"><table><thead><tr><th>学生</th><th>班级</th><th>课程进度</th><th>正确率</th><th>待复习错题</th><th>更新时间</th></tr></thead><tbody>${overview.students.map(student => `<tr><td><strong>${escapeHTML(student.name)}</strong></td><td>${escapeHTML(student.className)}</td><td><span class="mini-bar"><span style="width:${student.lessonPercent}%"></span></span>${student.lessonPercent}%</td><td>${student.accuracy}%</td><td><span class="badge ${student.wrongCount ? "orange" : "green"}">${student.wrongCount}</span></td><td>${escapeHTML(student.updatedAt || "—")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">${escapeHTML(className)} 暂无已登录学生，学生登录并完善资料后会出现在这里</div>`}
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>任务完成情况</h3><p>任务发布后自动同步学生端</p></div></div>
        ${tasks.length ? tasks.map(task => {
          const done = state.taskStatuses[task.id] === "completed";
          return `<div class="task-row"><div class="task-check ${done ? "done" : ""}">${done ? `<svg viewBox="0 0 24 24" style="width:15px;height:15px"><path d="m5 12 4 4L19 6"/></svg>` : ""}</div><div class="task-main"><strong>${escapeHTML(task.title)}</strong><span>${escapeHTML(getLesson(task.lessonId)?.title || "同步内容")} · 截止 ${escapeHTML(task.due)}</span></div><span class="badge ${done ? "green" : "orange"}">${done ? "已结束" : "进行中"}</span></div>`;
        }).join("") : `<div class="empty">本科目暂无任务</div>`}
      </div>
    </div>
    <div class="card panel section">
      <div class="panel-head"><div><h3>讲评建议</h3><p>根据学科特点自动生成</p></div></div>
      <div class="grid grid-3">
        <div class="note-box">${subject.id === "chinese" ? "阅读理解先抓结构和线索，再分析语言；写作训练要围绕一个中心选材。" : subject.id === "math" ? "有理数运算先定符号再算绝对值；方程应用关键是找等量关系并检验结果。" : "英语先夯实主题词汇，再用核心句型输出；语法讲解要放进真实情境。"}</div>
        <div class="note-box">对完成率低于 70% 的学生，先安排基础题过关，再进入提升训练。</div>
        <div class="note-box">优先讲评错题复习中错误次数最高的知识点，并配套 5 题个性化复习。</div>
      </div>
    </div>
  `;
}

function renderCurriculum() {
  const totalLessons = catalog.subjects.reduce((sum, subject) => sum + allSubjectLessons(subject.id).length, 0);
  return `
    <div class="page-head"><div><h1>七至九年级教材架构</h1><p>七科共用“年级 → 册次 → 单元 → 内容 → 知识点 → 题目”的数据模型，支持六册自由切换。</p></div><button class="btn primary" data-page="course">查看当前学科</button></div>
    <div class="note-box">${escapeHTML(catalog.meta.editionNote)} ${escapeHTML(catalog.meta.copyrightNote)}</div>
    <div class="grid grid-4 section">
      <div class="card stat-card"><div class="stat-icon"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/></svg></div><div class="stat-copy"><span>覆盖册次</span><strong>${catalog.volumes.length} 册</strong><small>七至九年级上下册</small></div></div>
      <div class="card stat-card"><div class="stat-icon blue"><svg viewBox="0 0 24 24"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg></div><div class="stat-copy"><span>同步课程</span><strong>${totalLessons} 课</strong><small>语文 / 数学 / 英语</small></div></div>
      <div class="card stat-card"><div class="stat-icon orange"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div><div class="stat-copy"><span>训练题库</span><strong>${questionBank.length} 题</strong><small>选择 / 填空 / 解答</small></div></div>
      <div class="card stat-card"><div class="stat-icon red"><svg viewBox="0 0 24 24"><path d="M4 4h16v13l-4 3H4z"/></svg></div><div class="stat-copy"><span>知识点</span><strong>${catalog.knowledgePoints.length} 个</strong><small>按学科分层归集</small></div></div>
    </div>
    <div class="architecture-grid section">
      ${catalog.subjects.map(subject => `
        <button class="card grade-card" data-subject="${subject.id}" style="width:100%;text-align:left;border-color:${subject.id === ui.subjectId ? subject.themeColor : "var(--line)"}">
          <div style="display:flex;align-items:center;gap:10px"><div class="stat-icon" style="background:${subject.softColor};color:${subject.themeColor}">${escapeHTML(subject.short)}</div><h3 style="margin:0">${escapeHTML(subject.name)} · ${escapeHTML(subject.edition)}</h3></div>
          ${catalog.volumes.map(volume => {
            const units = volumeUnits(subject.id, volume.id);
            const lessons = allSubjectLessons(subject.id, volume.id);
            const count = questionBank.filter(q => q.subjectId === subject.id && q.volumeId === volume.id).length;
            return `<div class="volume-row ${volume.id === ui.volumeId ? "active" : ""}"><span>${escapeHTML(volume.label)}</span><span class="muted tiny">${units.length}单元 · ${lessons.length}课 · ${count}题</span></div>`;
          }).join("")}
          <p class="small muted" style="margin:12px 0 0">全六册合计 ${subject.units.length} 个单元 · ${allSubjectLessons(subject.id, null).length} 课</p>
        </button>
      `).join("")}
    </div>
    <div class="card panel section">
      <div class="panel-head"><div><h3>当前册次 · ${escapeHTML(currentVolume().label)}</h3><p>点击课时可直接进入跟学页面</p></div></div>
      <div class="flow arrow-flow">
        <div class="flow-step"><strong>语文</strong><span>${volumeUnits("chinese").length} 单元 · ${allSubjectLessons("chinese").length} 课 · ${allSubjectQuestions("chinese").length} 题</span></div>
        <div class="flow-step"><strong>数学</strong><span>${volumeUnits("math").length} 章 · ${allSubjectLessons("math").length} 课 · ${allSubjectQuestions("math").length} 题</span></div>
        <div class="flow-step"><strong>英语</strong><span>${volumeUnits("english").length} 单元 · ${allSubjectLessons("english").length} 课 · ${allSubjectQuestions("english").length} 题</span></div>
      </div>
    </div>
  `;
}

function renderDeploy() {
  const lanCommand = "python3 -m http.server 8765 --bind 0.0.0.0 --directory output";
  const ipCommand = "ipconfig getifaddr en0";
  return `
    <div class="page-head"><div><h1>远程访问部署说明</h1><p>当前系统仍是静态网页 + 浏览器本地存储，不同设备的数据默认不互通。</p></div></div>
    <div class="note-box">重要：现在的学习进度、错题和任务保存在当前浏览器的 localStorage 中。换电脑或手机打开，需要重新做账号与后端数据库，才能真正共享学情数据。</div>

    <div class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>方案一：同一校园网 / 局域网访问</h3><p>最快，适合先给同校老师试用</p></div><span class="badge green">推荐试用</span></div>
        <p class="small muted">在本机启动服务，并允许局域网设备访问：</p>
        <div class="code-block"><code>${escapeHTML(lanCommand)}</code></div>
        <p class="small muted">查看本机内网地址：</p>
        <div class="code-block"><code>${escapeHTML(ipCommand)}</code></div>
        <p class="small">然后在同一网络的设备打开：<strong>http://你的内网IP:8765/</strong>。Windows/macOS 防火墙需要放行 8765 端口。</p>
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>方案二：静态网站托管</h3><p>适合跨地区访问，无需自己维护服务器</p></div><span class="badge blue">推荐演示</span></div>
        <p class="small">把 <strong>output</strong> 目录上传到 EdgeOne Pages、Vercel、Netlify、GitHub Pages 或 CloudStudio 沙箱，绑定域名后即可访问。</p>
        <div class="code-block"><code>${escapeHTML("index.html\nstyles.css\ndata.js\napp.js")}</code></div>
        <p class="small muted">优点：上线快、成本低。限制：仍然没有跨设备账号与共享数据库。</p>
      </div>
    </div>

    <div class="grid grid-2 section">
      <div class="card panel">
        <div class="panel-head"><div><h3>方案三：学校服务器 / 云服务器</h3><p>适合正式校内部署</p></div><span class="badge orange">正式使用</span></div>
        <p class="small">由学校信息中心提供一台服务器，使用 Nginx 托管静态文件，配置域名和 HTTPS。若需要教师端和学生端数据同步，再增加 API 服务与数据库。</p>
        <div class="code-block"><code>${escapeHTML("server {\n  listen 80;\n  root /var/www/genxue;\n  index index.html;\n}")}</code></div>
      </div>
      <div class="card panel">
        <div class="panel-head"><div><h3>方案四：完整多人系统</h3><p>账号、班级、作业、学情全部云端化</p></div><span class="badge red">下一阶段</span></div>
        <p class="small">需要补充：学生/教师账号、班级管理、服务端 API、MySQL/PostgreSQL 数据库、权限控制和定期备份。当前前端数据结构已经预留了 subjectId、lessonId、kp、taskId，可直接对接。</p>
        <div class="code-block"><code>${escapeHTML("users\nschools / classes\nsubjects / units / lessons\nquestions / knowledge_points\nquiz_attempts / wrong_book\nassigned_tasks / task_statuses")}</code></div>
      </div>
    </div>

    <div class="card panel section">
      <div class="panel-head"><div><h3>建议路线</h3><p>先试用，再上线，最后做多人系统</p></div></div>
      <div class="flow arrow-flow">
        <div class="flow-step"><strong>第一步</strong><span>局域网试用，收集师生反馈</span></div>
        <div class="flow-step"><strong>第二步</strong><span>静态托管，让老师在家也能打开</span></div>
        <div class="flow-step"><strong>第三步</strong><span>接入后端数据库，实现账号和学情同步</span></div>
      </div>
    </div>
  `;
}

function renderSearch() {
  const keyword = ui.search.trim().toLowerCase();
  const lessonHits = [];
  const questionHits = [];
  for (const subject of catalog.subjects) {
    subject.units.forEach(unit => unit.lessons.forEach(lesson => {
      const text = `${lesson.title}${lesson.meta}${lesson.summary}${lesson.prompts.join("")}`;
      if (text.toLowerCase().includes(keyword)) lessonHits.push({ subject, unit, lesson });
    }));
    questionBank.filter(question => question.subjectId === subject.id && `${question.stem}${question.options.join("")}`.toLowerCase().includes(keyword)).forEach(question => questionHits.push({ subject, question }));
  }
  const kpHits = catalog.knowledgePoints.filter(point => point.label.toLowerCase().includes(keyword));
  return `
    <div class="page-head"><div><h1>搜索结果</h1><p>关键词：${escapeHTML(ui.search)} · 命中 ${lessonHits.length + questionHits.length + kpHits.length} 条</p></div><button class="btn" data-page="${ui.previousPage}">返回</button></div>
    <div class="grid grid-2">
      <div class="card panel"><div class="panel-head"><h3>课程内容</h3></div>
        ${lessonHits.length ? lessonHits.slice(0, 12).map(hit => `<div class="task-row"><div class="task-main"><strong>${escapeHTML(hit.lesson.title)} <span class="badge gray">${escapeHTML(hit.subject.name)}</span></strong><span>${escapeHTML(hit.unit.title)} · ${escapeHTML(hit.lesson.meta)}</span></div><button class="btn sm" data-lesson="${hit.lesson.id}">查看</button></div>`).join("") : `<div class="empty">未找到相关课程内容</div>`}
      </div>
      <div class="card panel"><div class="panel-head"><h3>知识点与题目</h3></div>
        ${kpHits.map(point => `<div class="task-row"><div class="task-main"><strong>${escapeHTML(point.label)} <span class="badge gray">${escapeHTML(getSubject(point.subjectId).name)}</span></strong><span>知识点</span></div><button class="btn sm" data-review-kp="${point.id}">复习</button></div>`).join("")}
        ${questionHits.slice(0, 8).map(hit => `<div class="task-row"><div class="task-main"><strong>${escapeHTML(hit.question.stem)}</strong><span>${escapeHTML(hit.subject.name)} · ${escapeHTML(getKnowledgeLabel(hit.question.kp))}</span></div></div>`).join("")}
        ${!kpHits.length && !questionHits.length ? `<div class="empty">未找到相关知识点或题目</div>` : ""}
      </div>
    </div>
  `;
}

function openAssignModal() {
  const root = document.getElementById("modalRoot");
  const today = new Date().toLocaleDateString("sv-SE");
  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <form class="modal" id="assignForm">
        <h3>布置新任务</h3><p>任务会立即出现在对应学科的学生端。</p>
        <div class="field" style="margin-bottom:14px"><label for="taskTitle">任务名称</label><input id="taskTitle" required placeholder="如：有理数运算专项训练"></div>
        <div class="grid grid-2" style="gap:12px">
          <div class="field"><label for="taskSubject">学科</label><select id="taskSubject">${catalog.subjects.map(subject => `<option value="${subject.id}" ${subject.id === ui.subjectId ? "selected" : ""}>${escapeHTML(subject.name)}</option>`).join("")}</select></div>
          <div class="field"><label for="taskLesson">关联内容</label><select id="taskLesson">${allSubjectLessons().map(lesson => `<option value="${lesson.id}">${escapeHTML(lesson.title)}</option>`).join("")}</select></div>
        </div>
        <div class="grid grid-2" style="gap:12px;margin-top:14px">
          <div class="field"><label for="taskDifficulty">难度</label><select id="taskDifficulty"><option>基础</option><option selected>提升</option><option>拓展</option></select></div>
          <div class="field"><label for="taskDue">截止日期</label><input id="taskDue" type="date" value="${today}" required></div>
        </div>
        <div class="modal-actions"><button type="button" class="btn" data-close-modal>取消</button><button type="submit" class="btn primary">发布任务</button></div>
      </form>
    </div>
  `;
}

function closeModal() {
  document.getElementById("modalRoot").innerHTML = "";
}

function handleAssignSubmit(event) {
  event.preventDefault();
  const title = document.getElementById("taskTitle").value.trim();
  const subjectId = document.getElementById("taskSubject").value;
  const lessonId = document.getElementById("taskLesson").value;
  const difficulty = document.getElementById("taskDifficulty").value;
  const due = document.getElementById("taskDue").value;
  if (!title || !due) return;
  const task = { id: "task-" + Date.now(), title, subjectId, lessonId, difficulty, due: `${due} 20:00`, creator: `${getSubject(subjectId).name}教研组` };
  state.assignedTasks.unshift(task);
  state.taskStatuses[task.id] = "pending";
  saveState();
  closeModal();
  toast("任务已发布到学生端");
  render();
}

function reviewQuestions(kpId) {
  const kp = getKnowledgePoint(kpId);
  if (!kp) return;
  if (kp.subjectId !== ui.subjectId) {
    const subject = getSubject(kp.subjectId);
    ui.subjectId = subject.id;
    state.subjectId = subject.id;
    ui.unitId = subject.units[0].id;
    ui.lessonId = subject.units[0].lessons[0].id;
    saveState();
  }
  const related = questionBank.filter(question => question.subjectId === kp.subjectId && question.kp === kpId);
  const others = questionBank.filter(question => question.subjectId === kp.subjectId && question.kp !== kpId);
  const ids = [...related, ...others].slice(0, 5).map(question => question.id);
  startQuiz(ids, `个性化复习 · ${kp.label}`, "review");
}

function retryWrongQuestions() {
  const ids = state.wrongBook.filter(item => !item.mastered && getQuestion(item.questionId)?.subjectId === ui.subjectId).map(item => item.questionId);
  startQuiz(ids, `${currentSubject().name}错题重练`, "wrong");
}

document.addEventListener("click", event => {
  const target = event.target;

  if (target.closest("[data-logout]")) {
    Auth.logout();
    return;
  }

  if (target.closest("[data-refresh-class]")) {
    refreshClassOverview();
    return;
  }

  const close = target.closest("[data-close-modal]");
  if (close) {
    if (close.classList.contains("modal-backdrop") && target !== close) return;
    closeModal();
    return;
  }

  const subjectButton = target.closest("[data-subject]");
  if (subjectButton) {
    switchSubject(subjectButton.dataset.subject);
    return;
  }

  const volumeButton = target.closest("[data-volume]");
  if (volumeButton) {
    switchVolume(volumeButton.dataset.volume);
    return;
  }

  const pageButton = target.closest("[data-page]");
  if (pageButton) {
    navigate(pageButton.dataset.page);
    return;
  }

  const roleButton = target.closest("[data-role]");
  if (roleButton) {
    toast("身份由注册账号决定，如需切换请退出后登录对应账号");
    return;
  }

  const reciteSubject = target.closest("[data-recite-subject]");
  if (reciteSubject) {
    ui.reciteSubject = reciteSubject.dataset.reciteSubject;
    render();
    return;
  }

  const reciteVolume = target.closest("[data-recite-volume]");
  if (reciteVolume) {
    ui.reciteVolume = reciteVolume.dataset.reciteVolume;
    render();
    return;
  }

  const reciteToggle = target.closest("[data-recite-toggle]");
  if (reciteToggle) {
    const id = reciteToggle.dataset.reciteToggle;
    state.recited = state.recited || [];
    const index = state.recited.indexOf(id);
    if (index >= 0) state.recited.splice(index, 1);
    else state.recited.push(id);
    saveState();
    toast(index >= 0 ? "已取消背诵标记" : "已标记为背诵完成");
    render();
    return;
  }

  const reciteHide = target.closest("[data-recite-hide]");
  if (reciteHide) {
    const id = reciteHide.dataset.reciteHide;
    ui.reciteHidden[id] = !ui.reciteHidden[id];
    render();
    return;
  }

  if (target.closest("[data-recite-mark-all]")) {
    const ids = buildReciteItems(ui.reciteSubject).map(item => item.id);
    state.recited = [...new Set([...(state.recited || []), ...ids])];
    saveState();
    toast("本科背诵内容已全部标记");
    render();
    return;
  }

  if (target.closest("[data-recite-reset]")) {
    const ids = new Set(buildReciteItems(ui.reciteSubject).map(item => item.id));
    state.recited = (state.recited || []).filter(id => !ids.has(id));
    saveState();
    toast("本科背诵进度已重置");
    render();
    return;
  }

  const specialGroup = target.closest("[data-special-group]");
  if (specialGroup) {
    ui.specialGroup = specialGroup.dataset.specialGroup;
    ui.specialSearch = "";
    ui.specialHidden = {};
    render();
    return;
  }

  const specialCat = target.closest("[data-special-cat]");
  if (specialCat) {
    ui.specialCat = specialCat.dataset.specialCat;
    ui.specialGroup = "";
    ui.specialSearch = "";
    ui.specialHidden = {};
    render();
    return;
  }

  const specialToggle = target.closest("[data-special-toggle]");
  if (specialToggle) {
    const id = specialToggle.dataset.specialToggle;
    state.specialChecked = state.specialChecked || [];
    const index = state.specialChecked.indexOf(id);
    if (index >= 0) state.specialChecked.splice(index, 1);
    else state.specialChecked.push(id);
    saveState();
    toast(index >= 0 ? "已取消专项标记" : "已标记为本条已背");
    render();
    return;
  }

  const specialHide = target.closest("[data-special-hide]");
  if (specialHide) {
    const id = specialHide.dataset.specialHide;
    ui.specialHidden[id] = !ui.specialHidden[id];
    render();
    return;
  }

  if (target.closest("[data-special-mark-all]") || target.closest("[data-special-reset]")) {
    const meta = ((typeof SPECIAL_DATA !== "undefined" && SPECIAL_DATA.categories) || [])
      .find(c => c.id === ui.specialCat) || {};
    const groups = meta.groups || [];
    const groupId = groups.length ? (groups.some(g => g.id === ui.specialGroup) ? ui.specialGroup : groups[0].id) : "";
    const ids = ((typeof SPECIAL_DATA !== "undefined" && SPECIAL_DATA.items) || [])
      .filter(item => item.cat === ui.specialCat && (!groupId || item.group === groupId))
      .map(item => item.id);
    if (target.closest("[data-special-mark-all]")) {
      state.specialChecked = [...new Set([...(state.specialChecked || []), ...ids])];
      toast("本类条目已全部标记");
    } else {
      const set = new Set(ids);
      state.specialChecked = (state.specialChecked || []).filter(id => !set.has(id));
      toast("本类进度已重置");
    }
    saveState();
    render();
    return;
  }

  if (target.closest("#menuBtn")) {
    document.getElementById("sidebar").classList.add("open");
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    overlay.addEventListener("click", closeSidebar);
    document.body.appendChild(overlay);
    return;
  }

  const unitButton = target.closest("[data-unit]");
  if (unitButton) {
    ui.unitId = unitButton.dataset.unit;
    const unit = currentUnit();
    ui.lessonId = unit.lessons[0].id;
    ui.courseTab = "structure";
    render();
    return;
  }

  const lessonButton = target.closest("[data-lesson]");
  if (lessonButton) {
    focusLesson(lessonButton.dataset.lesson);
    return;
  }

  const courseTab = target.closest("[data-course-tab]");
  if (courseTab) {
    ui.courseTab = courseTab.dataset.courseTab;
    render();
    return;
  }

  const lessonDone = target.closest("[data-lesson-done]");
  if (lessonDone) {
    const id = lessonDone.dataset.lessonDone;
    if (!state.learnedLessons.includes(id)) state.learnedLessons.push(id);
    saveState();
    toast("已标记为该内容已学习");
    render();
    return;
  }

  const lessonQuiz = target.closest("[data-lesson-quiz]");
  if (lessonQuiz) {
    const lessonId = lessonQuiz.dataset.lessonQuiz;
    const ids = questionBank.filter(question => question.subjectId === ui.subjectId && question.lessonId === lessonId).map(question => question.id);
    startQuiz(ids, `${getLesson(lessonId)?.title || "同步内容"} · 同步训练`);
    return;
  }

  if (target.closest("[data-start-lesson-quiz]")) {
    const lessonId = document.getElementById("quizLesson").value;
    const difficulty = document.getElementById("quizDifficulty").value;
    const typeFilter = document.getElementById("quizType").value;
    const ids = questionBank.filter(question => question.subjectId === ui.subjectId && question.lessonId === lessonId && (difficulty === "全部" || question.difficulty === difficulty) && (typeFilter === "all" || getQuestionType(question.type) === typeFilter)).map(question => question.id);
    startQuiz(ids, `${getLesson(lessonId)?.title || "同步内容"} · ${difficulty}${typeFilter === "all" ? "" : getQuestionTypeLabel(typeFilter)}训练`);
    return;
  }

  const reviewButton = target.closest("[data-review-kp]");
  if (reviewButton) {
    reviewQuestions(reviewButton.dataset.reviewKp);
    return;
  }

  const taskStart = target.closest("[data-task-start]");
  if (taskStart) {
    startTask(taskStart.dataset.taskStart);
    return;
  }

  const taskFilter = target.closest("[data-task-filter]");
  if (taskFilter) {
    ui.taskFilter = taskFilter.dataset.taskFilter;
    render();
    return;
  }

  const option = target.closest("[data-option]");
  if (option && ui.quiz && !ui.quiz.submitted) {
    ui.quiz.selected = Number(option.dataset.option);
    render();
    return;
  }

  if (target.closest("[data-submit-answer]")) {
    submitAnswer();
    return;
  }

  if (target.closest("[data-next-question]")) {
    nextQuestion();
    return;
  }

  if (target.closest("[data-retry-wrong]")) {
    retryWrongQuestions();
    return;
  }

  if (target.closest("[data-quiz-exit]")) {
    ui.quiz = null;
    navigate("training");
    return;
  }

  const mastered = target.closest("[data-mark-mastered]");
  if (mastered) {
    const item = state.wrongBook.find(wrong => wrong.questionId === mastered.dataset.markMastered);
    if (item) item.mastered = true;
    saveState();
    toast("已标记为掌握");
    render();
    return;
  }

  if (target.closest("[data-open-assign]")) {
    if (!Auth.isTeacher()) { toast("仅教师账号可布置任务"); return; }
    openAssignModal();
    return;
  }
});

document.addEventListener("change", event => {
  if (event.target.id === "volumeSelect") {
    switchVolume(event.target.value);
    return;
  }
  if (event.target.id !== "taskSubject") return;
  const select = document.getElementById("taskLesson");
  if (select) select.innerHTML = allSubjectLessons(event.target.value).map(lesson => `<option value="${lesson.id}">${escapeHTML(lesson.title)}</option>`).join("");
});

document.addEventListener("input", event => {
  if (event.target.matches("[data-answer-input]")) {
    if (ui.quiz && !ui.quiz.submitted) {
      ui.quiz.typed = event.target.value;
      const submitButton = document.querySelector("[data-submit-answer]");
      if (submitButton) submitButton.disabled = !event.target.value.trim();
    }
    return;
  }
  if (event.target.matches("[data-special-search]")) {
    const value = event.target.value;
    ui.specialSearch = value;
    render();
    const input = document.getElementById("specialSearch");
    if (input) {
      input.focus();
      try { input.setSelectionRange(value.length, value.length); } catch (_) {}
    }
    return;
  }
  if (event.target.id !== "globalSearch") return;
  const value = event.target.value.trim();
  if (value) {
    if (ui.page !== "search") ui.previousPage = ui.page;
    ui.page = "search";
    ui.search = value;
    render();
    const input = document.getElementById("globalSearch");
    input.focus();
    input.value = value;
  } else {
    ui.page = ui.previousPage;
    ui.search = "";
    render();
  }
});

document.addEventListener("submit", event => {
  if (event.target.id === "assignForm") handleAssignSubmit(event);
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeModal();
    closeSidebar();
  }
});

function legacyLocalState() {
  try {
    const raw = localStorage.getItem("genxue-accounts-v1");
    const accounts = raw ? JSON.parse(raw) : [];
    const demo = (Array.isArray(accounts) ? accounts : [])[0] || null;
    if (!demo) return null;
    const saved = localStorage.getItem(Auth.stateKey(demo.id));
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    return null;
  }
}

function startOfflineMode() {
  currentAccount = null;
  Auth.setActiveAccount(null);
  CloudStore.setActiveProfile(null);
  cloudSyncEnabled = false;
  STORAGE_KEY = Auth.stateKey("offline");
  state = loadState();
  state.role = "student";
  ui.subjectId = state.subjectId || "chinese";
  ui.volumeId = state.volumeId || "7a";
  initUIFromState();
  render();
}

let wechatCallbackFlag = false;

async function activateCloudAccount(userId, profileOverride, fromWechat = false) {
  let profileResult = profileOverride
    ? { data: profileOverride, error: null }
    : await CloudStore.readProfile();
  if (profileResult.error) return { error: profileResult.error };
  let profile = profileResult.data;
  if (!profile || !profile.displayName) {
    startOfflineMode();
    Auth.openModal({ needProfile: true });
    return { error: null, needProfile: true };
  }
  if ((fromWechat || wechatCallbackFlag) && !profile.wechatBound) {
    await CloudStore.markWechatBound();
    profileResult = await CloudStore.readProfile();
    if (!profileResult.error && profileResult.data) profile = profileResult.data;
  }

  currentAccount = { ...profile, id: userId || profile.id };
  Auth.setActiveAccount(currentAccount);
  CloudStore.setActiveProfile(profile);
  STORAGE_KEY = Auth.stateKey(currentAccount.id);

  const local = loadState();
  const remoteResult = await CloudStore.readProgress();
  if (remoteResult.error) {
    state = local;
    cloudSyncEnabled = false;
    toast(`云端进度读取失败：${remoteResult.error.message}（当前显示本机记录）`);
  } else {
    let base = local;
    if (!remoteResult.data || !remoteResult.data.state) {
      const legacy = legacyLocalState();
      if (legacy) base = CloudStore.mergeState(base, { state: legacy });
    }
    state = CloudStore.mergeState(base, remoteResult.data);
    cloudSyncEnabled = getSyncPreference();
    // 绑定手机号后，把本端与小程序端的共享进度合并（微信快捷登录也能跨端同步）
    const shared = await CloudStore.syncShared(state);
    if (shared.data) state = shared.data;
    if (shared.error) toast(`跨端同步未完成：${shared.error.message}（本机记录已保留）`);
  }

  state.role = profile.role;
  ui.subjectId = state.subjectId || "chinese";
  ui.volumeId = state.volumeId || "7a";
  initUIFromState();
  saveState();
  render();
  return { data: profile, error: null };
}

Auth.configure({
  getSyncEnabled: () => cloudSyncEnabled,
  getLastSync: () => CloudStore.getLastSync(),
  getProfile: () => currentAccount,
  onProfileUpdated: async profile => {
    if (!currentAccount) return;
    currentAccount = { ...currentAccount, ...(profile || {}) };
    Auth.setActiveAccount(currentAccount);
    CloudStore.setActiveProfile(currentAccount);
    // 绑定手机号后立即与小程序共享同一份进度
    if (CloudStore.sharedPhone()) {
      const shared = await CloudStore.syncShared(state);
      if (shared.data) { state = shared.data; saveState(); }
    }
    render();
  },
  onToggleSync: async enabled => {
    setSyncPreference(enabled);
    cloudSyncEnabled = Boolean(enabled && currentAccount && CloudStore.isCloud());
    if (cloudSyncEnabled) {
      await CloudStore.syncNow(state, currentAccount);
      toast("云端自动同步已开启");
    } else {
      toast("云端自动同步已关闭，进度保存在本机");
    }
  },
  onSyncNow: async () => {
    if (!currentAccount || !CloudStore.isCloud()) {
      return { error: new Error("当前为离线模式，请先登录或开启云同步") };
    }
    const shared = await CloudStore.syncShared(state);
    if (shared.data) { state = shared.data; saveState(); }
    return CloudStore.syncNow(state, currentAccount);
  },
  onEnterOffline: async () => {
    await CloudStore.signOut();
    startOfflineMode();
    toast("已切换为离线模式体验，进度保存在本机");
  },
  onOfflineProfileSaved: () => render(),
  onAuthenticated: async userId => {
    const result = await activateCloudAccount(userId);
    if (!result.error && !result.needProfile) {
      toast(`已登录：${currentAccount.displayName}`);
    }
    return result;
  },
  onSaveProfile: async payload => {
    const isWechat = wechatCallbackFlag;
    const result = await Auth.saveProfile({ ...payload, wechatBound: isWechat || Boolean(payload.wechatBound) });
    if (result.error) return result;
    wechatCallbackFlag = false;
    await activateCloudAccount(result.data.id, result.data);
    toast(isWechat ? `微信登录成功，欢迎 ${result.data.displayName}` : `注册完成，欢迎 ${result.data.displayName}`);
    return result;
  }
});

async function boot() {
  // 默认直接进入离线体验，不强制登录，全部课程与本机进度立即可用
  startOfflineMode();
  CloudStore.init();
  if (!CloudStore.isCloud()) return;
  wechatCallbackFlag = new URL(location.href).searchParams.get("provider") === "wechat";
  const sessionResult = await CloudStore.restoreSession();
  if (sessionResult.error || !sessionResult.data || !sessionResult.data.user) return;
  await activateCloudAccount(sessionResult.data.user.id, null, wechatCallbackFlag);
  wechatCallbackFlag = false;
}

boot();
