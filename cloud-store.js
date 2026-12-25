/* WorkBuddy 云端数据层
 * 复用小程序同一应用环境的 user_profiles / student_progress / teacher_authorizations 三张表与 RLS。
 * 身份以 cloud.auth.getSession() 为准，绝不使用本地缓存冒充登录态。
 */
const CloudStore = (() => {
  const config = window.CLOUD_PUBLIC_CONFIG || {};
  const PROFILES_TABLE = "user_profiles";
  const PROGRESS_TABLE = "student_progress";
  const SHARED_TABLE = "phone_progress";
  const TEACHER_AUTH_TABLE = "teacher_authorizations";
  const DEFAULT_CLASS_NAME = "";
  const TEACHER_INVITE_CODE = "BX1-2026";

  let cloud = null;
  let initialized = false;
  let pushTimer = null;
  let activeProfile = null;
  let lastSyncedAt = "";
  let unavailableReason = "";

  function formatError(error) {
    if (!error) return "操作失败，请稍后重试";
    const raw = error instanceof Error ? error.message : (error.message || String(error || ""));
    const message = String(raw || "");
    const code = String(error.code || "");
    if (/invalid.*(credential|password|login)|wrong password|密码错误|账号或密码/i.test(message)) {
      return "账号或密码不正确，请检查后重试";
    }
    if (/verification|验证码|code.*(invalid|expired)/i.test(message)) {
      return "验证码无效或已过期，请重新获取";
    }
    if (/already.*(exists|registered)|user.*exists|用户已存在/i.test(message)) {
      return "该账号已注册，请直接登录";
    }
    if (/weak password|password.*(short|length)|密码.*(过短|长度)/i.test(message)) {
      return "密码强度不足，请至少输入 6 位并包含字母或数字";
    }
    if (code === "42501" || code === "401" || /unauthenticated|invalid_grant|login_required|permission|rls/i.test(message)) {
      return "登录状态已失效或没有权限，请重新登录";
    }
    if (/quota|insufficient|额度/i.test(message)) return "云服务额度不足，请稍后重试";
    if (/network|timeout|fetch failed|Failed to fetch/i.test(message)) return "网络异常，请检查网络后重试";
    return message || "操作失败，请稍后重试";
  }

  function notify(message) {
    if (typeof toast === "function") toast(message);
    else console.warn("[CloudStore]", message);
  }

  // 网页与小程序共用同一个云应用；只有在 WorkBuddy 托管域名下才启用云端账号
  function isCloudHost() {
    if (typeof location === "undefined") return false;
    const host = String(location.hostname || "");
    return host === "app.workbuddy.host" || /\.app\.workbuddy\.host$/.test(host);
  }

  function init() {
    if (initialized) return Boolean(cloud);
    initialized = true;
    if (!isCloudHost()) {
      unavailableReason = "当前为 GitHub Pages 镜像站，云端账号与微信登录仅在云同步站点开放";
      return false;
    }
    if (!window.WorkBuddyCloud) {
      unavailableReason = "云服务组件加载失败，请检查网络后刷新";
      return false;
    }
    if (!config.endpoint || !config.publishableKey) {
      unavailableReason = "云端配置缺失，请刷新页面后重试";
      return false;
    }
    cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: config.endpoint,
      oauthRelayBaseUrl: config.oauthRelayBaseUrl,
      publishableKey: config.publishableKey
    });
    unavailableReason = "";
    return true;
  }

  function unavailableError() {
    if (!init()) return new Error(unavailableReason || "云服务组件加载失败，请检查网络后刷新");
    return null;
  }

  function isCloud() {
    return Boolean(cloud);
  }

  function setActiveProfile(profile) {
    activeProfile = profile || null;
  }

  function getSession() {
    const error = unavailableError();
    if (error) return Promise.resolve({ data: null, error });
    return cloud.auth.getSession();
  }

  async function handleCallbackIfNeeded() {
    if (!cloud) return { data: null, error: null };
    const url = new URL(location.href);
    if (!url.searchParams.has("code") && !url.searchParams.has("error")) {
      return { data: null, error: null };
    }
    const provider = url.searchParams.get("provider");
    if (provider !== "workbuddy" && provider !== "wechat") {
      return { data: null, error: new Error("授权回调缺少有效的登录方式，请重新登录") };
    }
    const handler = provider === "workbuddy"
      ? cloud.auth.handleWorkBuddyCallback
      : cloud.auth.handleWechatWebCallback;
    if (typeof handler !== "function") {
      return { data: null, error: new Error("当前登录组件未就绪，请刷新后重试") };
    }
    const result = await handler.call(cloud.auth);
    if (result.data && !result.error) {
      for (const key of ["code", "state", "provider"]) url.searchParams.delete(key);
      history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    return result;
  }

  async function restoreSession() {
    const error = unavailableError();
    if (error) return { data: null, error };
    const callback = await handleCallbackIfNeeded();
    if (callback.error) return { data: null, error: callback.error };
    if (callback.data) return callback;
    return cloud.auth.getSession();
  }

  async function signInWithOAuth(provider) {
    const error = unavailableError();
    if (error) return { data: null, error };
    const back = new URL(location.href);
    back.pathname = "/";
    for (const key of ["code", "state", "provider"]) back.searchParams.delete(key);
    const result = await cloud.auth.signInWithOAuth({
      provider,
      redirectTo: back.toString()
    });
    if (result.error) return { data: null, error: new Error(formatError(result.error)) };
    return result;
  }

  function isCloudDomain() {
    return Boolean(config.endpoint && isCloudHost());
  }

  function resolveCredential(identifier) {
    const value = String(identifier || "").trim();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    if (isEmail) return { email: value };
    const digits = value.replace(/[\s-]/g, "").replace(/^\+?86/, "");
    if (/^1\d{10}$/.test(digits)) return { phone: `+86 ${digits}` };
    return null;
  }

  async function signInWithPassword(identifier, password) {
    if (!init()) return { data: null, error: new Error("当前地址为离线模式，账号登录请前往云同步页面") };
    const credential = resolveCredential(identifier);
    if (!credential) return { data: null, error: new Error("请输入有效的邮箱或 11 位手机号") };
    if (!password) return { data: null, error: new Error("请输入密码") };
    const result = await cloud.auth.signInWithPassword({ ...credential, password });
    if (result.error || !result.data) {
      return { data: null, error: new Error(formatError(result.error || { message: "登录失败，请重试" })) };
    }
    return result;
  }

  async function startRegister(identifier) {
    if (!init()) return { data: null, error: new Error("当前地址为离线模式，注册账号请前往云同步页面") };
    const credential = resolveCredential(identifier);
    if (!credential) return { data: null, error: new Error("请输入有效的邮箱或 11 位手机号") };
    const result = await cloud.auth.signInWithOtp(credential);
    if (result.error || !result.data) {
      return { data: null, error: new Error(formatError(result.error || { message: "验证码发送失败，请重试" })) };
    }
    return result;
  }

  async function completeRegister(payload) {
    if (!init()) return { data: null, error: new Error("当前地址为离线模式，注册账号请前往云同步页面") };
    const credential = resolveCredential(payload.identifier);
    if (!credential) return { data: null, error: new Error("请输入有效的邮箱或 11 位手机号") };
    if (!payload.verificationId || !payload.code) {
      return { data: null, error: new Error("请输入收到的验证码") };
    }
    if (!payload.password || payload.password.length < 6) {
      return { data: null, error: new Error("密码至少 6 位") };
    }
    const result = await cloud.auth.verifyOtp({
      verificationId: payload.verificationId,
      token: String(payload.code).trim(),
      ...credential,
      isExistingUser: Boolean(payload.isExistingUser),
      password: payload.password
    });
    if (result.error || !result.data) {
      return { data: null, error: new Error(formatError(result.error || { message: "注册失败，请重试" })) };
    }
    return result;
  }

  async function syncNow(state, profile) {
    if (!cloud) return { error: new Error("当前未连接云端") };
    return writeProgress(state, profile);
  }

  async function signOut() {
    if (!cloud) return { error: null };
    const { error } = await cloud.auth.signOut();
    return { error: error ? new Error(formatError(error)) : null };
  }

  function normalizeProfile(row) {
    if (!row) return null;
    return {
      id: row.owner_id,
      role: row.role === "teacher" ? "teacher" : "student",
      displayName: row.display_name || "",
      className: row.class_name || "",
      subject: row.subject || "",
      phone: row.phone || "",
      wechatBound: Boolean(row.wechat_bound),
      updatedAt: row.updated_at || ""
    };
  }

  async function readProfile() {
    const session = await getSession();
    if (session.error || !session.data) return { data: null, error: new Error("请先登录") };
    const { data, error } = await cloud.database
      .from(PROFILES_TABLE)
      .select("owner_id, role, display_name, class_name, subject, phone, wechat_bound, updated_at")
      .maybeSingle();
    if (error) return { data: null, error: new Error(formatError(error)) };
    return { data: normalizeProfile(data), error: null };
  }

  async function saveProfile(payload) {
    const session = await getSession();
    if (session.error || !session.data) return { data: null, error: new Error("请先登录") };

    const role = payload.role === "teacher" ? "teacher" : "student";
    const displayName = String(payload.displayName || "").trim();
    const className = String(payload.className || "").trim();
    const inviteCode = String(payload.inviteCode || "").trim();

    if (!displayName) return { data: null, error: new Error("请填写姓名") };
    if (displayName.length > 20) return { data: null, error: new Error("姓名不超过 20 个字") };
    if (className.length > 30) return { data: null, error: new Error("班级名称不超过 30 个字") };
    if (role === "teacher" && inviteCode !== TEACHER_INVITE_CODE) {
      return { data: null, error: new Error("教师邀请码不正确，请联系年级组获取") };
    }

    const phone = String(payload.phone || "").replace(/[\s-]/g, "").replace(/^\+?86/, "");
    if (phone && !/^1\d{10}$/.test(phone)) {
      return { data: null, error: new Error("请输入有效的 11 位手机号") };
    }

    const now = new Date().toISOString();
    const row = {
      role,
      display_name: displayName,
      class_name: className,
      subject: "",
      phone: phone || null,
      wechat_bound: Boolean(payload.wechatBound),
      updated_at: now
    };
    const { error } = await cloud.database.from(PROFILES_TABLE).upsert(row, { onConflict: "owner_id" });
    if (error) return { data: null, error: new Error(formatError(error)) };

    if (role === "teacher") {
      const authResult = await cloud.database
        .from(TEACHER_AUTH_TABLE)
        .upsert({ class_name: className, created_at: now }, { onConflict: "owner_id" });
      if (authResult.error) return { data: null, error: new Error(formatError(authResult.error)) };
    }

    const profile = {
      id: session.data.user.id,
      role,
      displayName,
      className,
      subject: "",
      phone: phone || "",
      wechatBound: Boolean(payload.wechatBound),
      updatedAt: now
    };
    setActiveProfile(profile);
    return { data: profile, error: null };
  }

  async function bindPhone(phone) {
    const existing = await readProfile();
    if (existing.error || !existing.data || !existing.data.displayName) {
      return { data: null, error: new Error("请先完善姓名与班级资料") };
    }
    const digits = String(phone || "").replace(/[\s-]/g, "").replace(/^\+?86/, "");
    if (!/^1\d{10}$/.test(digits)) return { data: null, error: new Error("请输入有效的 11 位手机号") };
    const { error } = await cloud.database
      .from(PROFILES_TABLE)
      .upsert({ phone: digits, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
    if (error) return { data: null, error: new Error(formatError(error)) };
    const updated = await readProfile();
    if (updated.data) setActiveProfile(updated.data);
    return updated;
  }

  async function markWechatBound() {
    const existing = await readProfile();
    if (existing.error || !existing.data || !existing.data.displayName) {
      return { error: new Error("请先完善姓名与班级资料") };
    }
    const { error } = await cloud.database
      .from(PROFILES_TABLE)
      .upsert({ wechat_bound: true, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
    return { error: error ? new Error(formatError(error)) : null };
  }

  async function readProgress() {
    const session = await getSession();
    if (session.error || !session.data) return { data: null, error: new Error("请先登录") };
    const { data, error } = await cloud.database
      .from(PROGRESS_TABLE)
      .select("state, updated_at, student_name, class_name, role, owner_name")
      .maybeSingle();
    if (error) return { data: null, error: new Error(formatError(error)) };
    return { data, error: null };
  }

  async function writeProgress(state, profile) {
    const session = await getSession();
    if (session.error || !session.data) return { error: new Error("请先登录") };
    const p = profile || activeProfile;
    const user = session.data.user || {};
    const row = {
      state: state || {},
      owner_name: user.name || null,
      student_name: (p && p.displayName) || "离线体验",
      class_name: (p && p.className) || "",
      role: (p && p.role) || "student",
      updated_at: new Date().toISOString()
    };
    const { error } = await cloud.database
      .from(PROGRESS_TABLE)
      .upsert(row, { onConflict: "owner_id" });
    if (!error) {
      lastSyncedAt = new Date().toLocaleString("zh-CN", { hour12: false }).slice(0, 16);
      // 绑定手机号后，同一份进度同步写入共享表，供小程序端微信身份读取
      if (sharedPhone()) await writeShared(state);
      return { data: { updatedAt: row.updated_at }, error: null };
    }
    return { error: new Error(formatError(error)) };
  }

  /* ===== 按手机号共享进度 =====
   * 网页端微信身份（wu:）与小程序端微信身份（wx:）不同，RLS 按 owner_id 隔离。
   * 两端绑定同一手机号后，通过 phone_progress 以手机号为唯一键共享同一份语义化进度：
   * learned（已学课文）、recited（背诵打卡）、wrongIds/correctIds（错题与已掌握）、special（专项打卡）。
   * RLS 策略把 auth.uid() 映射到 user_profiles.phone，非本手机号的行一律不可见。
   */
  function unionList(a, b) {
    return Array.from(new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]));
  }

  function sharedPhone() {
    const phone = activeProfile && activeProfile.phone ? String(activeProfile.phone) : "";
    return phone.replace(/[\s-]/g, "").replace(/^\+?86/, "");
  }

  function toSharedState(state) {
    const s = state || {};
    const wrongBook = Array.isArray(s.wrongBook) ? s.wrongBook : [];
    return {
      learned: unionList(s.learnedLessons, []),
      recited: unionList(s.recited, []),
      wrongIds: wrongBook.filter(item => item && !item.mastered).map(item => item.questionId).filter(Boolean),
      correctIds: wrongBook.filter(item => item && item.mastered).map(item => item.questionId).filter(Boolean),
      special: unionList(s.specialChecked, [])
    };
  }

  function applySharedState(state, shared) {
    if (!shared || typeof shared !== "object") return state;
    const merged = { ...state };
    merged.learnedLessons = unionList(state.learnedLessons, shared.learned);
    merged.recited = unionList(state.recited, shared.recited);
    merged.specialChecked = unionList(state.specialChecked, shared.special);
    const wrongMap = {};
    (Array.isArray(state.wrongBook) ? state.wrongBook : []).forEach(item => {
      if (item && item.questionId) wrongMap[item.questionId] = { ...item };
    });
    unionList(shared.wrongIds, []).forEach(id => {
      if (!wrongMap[id]) wrongMap[id] = { questionId: id, wrongCount: 1, mastered: false, lastWrongAt: "" };
    });
    unionList(shared.correctIds, []).forEach(id => {
      if (wrongMap[id]) wrongMap[id].mastered = true;
      else wrongMap[id] = { questionId: id, wrongCount: 1, mastered: true, lastWrongAt: "" };
    });
    merged.wrongBook = Object.values(wrongMap);
    return merged;
  }

  async function writeShared(state) {
    const phone = sharedPhone();
    if (!cloud || !phone) return { error: null, shared: false };
    const p = activeProfile;
    const row = {
      phone,
      state: toSharedState(state),
      student_name: (p && p.displayName) || "离线体验",
      class_name: (p && p.className) || "",
      role: (p && p.role) || "student",
      updated_at: new Date().toISOString()
    };
    const { error } = await cloud.database.from(SHARED_TABLE).upsert(row, { onConflict: "phone" });
    return { error: error ? new Error(formatError(error)) : null, shared: true };
  }

  async function syncShared(localState) {
    if (!cloud) return { data: localState, error: null, shared: false };
    const phone = sharedPhone();
    if (!phone) return { data: localState, error: null, shared: false };
    const { data, error } = await cloud.database
      .from(SHARED_TABLE)
      .select("state, updated_at")
      .eq("phone", phone)
      .maybeSingle();
    if (error) return { data: localState, error: new Error(formatError(error)), shared: false };
    const merged = applySharedState(localState, data && data.state ? data.state : null);
    const pushed = await writeShared(merged);
    if (pushed.error) return { data: merged, error: pushed.error, shared: true };
    return { data: merged, error: null, shared: true };
  }

  function getLastSync() {
    return lastSyncedAt;
  }

  function schedulePush(state) {
    if (!cloud) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(async () => {
      const result = await writeProgress(state);
      if (result.error) notify(`云端同步未成功：${result.error.message}（进度已暂存在本机）`);
    }, 1200);
  }

  function mergeState(local, remote) {
    if (!remote || typeof remote !== "object" || !remote.state) return local;
    const theirs = remote.state;
    const merged = { ...local, ...theirs };
    const union = (a, b) => Array.from(new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]));
    merged.learnedLessons = union(local.learnedLessons, theirs.learnedLessons);
    merged.recited = union(local.recited, theirs.recited);
    merged.quizHistory = union(
      (local.quizHistory || []).map(item => JSON.stringify(item)),
      (theirs.quizHistory || []).map(item => JSON.stringify(item))
    ).map(text => JSON.parse(text));
    const wrongMap = {};
    [...(local.wrongBook || []), ...(theirs.wrongBook || [])].forEach(item => {
      if (!item || !item.questionId) return;
      const prev = wrongMap[item.questionId];
      if (!prev) wrongMap[item.questionId] = { ...item };
      else {
        prev.wrongCount = Math.max(prev.wrongCount || 0, item.wrongCount || 0);
        prev.mastered = Boolean(prev.mastered) || Boolean(item.mastered);
        prev.lastWrongAt = (item.lastWrongAt || prev.lastWrongAt || "");
      }
    });
    merged.wrongBook = Object.values(wrongMap);
    merged.taskStatuses = { ...(local.taskStatuses || {}), ...(theirs.taskStatuses || {}) };
    Object.keys(merged.taskStatuses).forEach(key => {
      if (merged.taskStatuses[key] === "completed" ||
          (local.taskStatuses || {})[key] === "completed" ||
          (theirs.taskStatuses || {})[key] === "completed") {
        merged.taskStatuses[key] = "completed";
      }
    });
    merged.assignedTasks = (local.assignedTasks && local.assignedTasks.length)
      ? local.assignedTasks : (theirs.assignedTasks || []);
    merged.students = [];
    merged.studentsCleared = true;
    return merged;
  }

  function computeStats(state) {
    const s = state || {};
    let totalLessons = 0;
    if (typeof catalog !== "undefined" && catalog.subjects) {
      catalog.subjects.forEach(subject => {
        (subject.volumes || []).forEach(volume => {
          (volume.units || []).forEach(unit => { totalLessons += (unit.lessons || []).length; });
        });
      });
    }
    const quizHistory = Array.isArray(s.quizHistory) ? s.quizHistory : [];
    const answered = quizHistory.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
    const correct = quizHistory.reduce((sum, item) => sum + (Number(item.correct) || 0), 0);
    const learned = Array.isArray(s.learnedLessons) ? s.learnedLessons.length : 0;
    const wrong = (Array.isArray(s.wrongBook) ? s.wrongBook : []).filter(item => !item.mastered).length;
    return {
      learnedCount: learned,
      totalLessons,
      lessonPercent: totalLessons ? Math.round(learned / totalLessons * 100) : 0,
      answeredCount: answered,
      accuracy: answered ? Math.round(correct / answered * 100) : 0,
      wrongCount: wrong,
      recitedCount: (Array.isArray(s.recited) ? s.recited : []).length
    };
  }

  async function fetchClassOverview() {
    const session = await getSession();
    if (session.error || !session.data) return { data: null, error: new Error("请先登录") };
    const profileResult = await readProfile();
    if (profileResult.error) return { data: null, error: profileResult.error };
    const teacher = profileResult.data;
    if (!teacher || teacher.role !== "teacher") {
      return { data: null, error: new Error("仅教师账号可查看班级学情") };
    }
    const roster = await cloud.database
      .from(PROFILES_TABLE)
      .select("owner_id, role, display_name, class_name, updated_at")
      .eq("class_name", teacher.className);
    if (roster.error) return { data: null, error: new Error(formatError(roster.error)) };
    const students = (roster.data || []).filter(row => row.role === "student");

    const progress = await cloud.database
      .from(PROGRESS_TABLE)
      .select("owner_id, state, updated_at, class_name, role");
    if (progress.error) return { data: null, error: new Error(formatError(progress.error)) };
    const progressMap = {};
    (progress.data || []).forEach(row => {
      if (row.class_name === teacher.className && row.role === "student") progressMap[row.owner_id] = row;
    });

    const rows = students.map(student => {
      const p = progressMap[student.owner_id] || {};
      const s = computeStats(p.state);
      return {
        ownerId: student.owner_id,
        name: student.display_name,
        className: student.class_name,
        lessonPercent: s.lessonPercent,
        accuracy: s.accuracy,
        wrongCount: s.wrongCount,
        recitedCount: s.recitedCount,
        answeredCount: s.answeredCount,
        updatedAt: (p.updated_at || student.updated_at || "").replace("T", " ").slice(0, 16)
      };
    }).sort((a, b) => b.lessonPercent - a.lessonPercent || a.name.localeCompare(b.name, "zh-CN"));

    const count = rows.length;
    const avg = key => count ? Math.round(rows.reduce((sum, item) => sum + item[key], 0) / count) : 0;
    return {
      data: {
        className: teacher.className,
        studentCount: count,
        avgLessonPercent: avg("lessonPercent"),
        avgAccuracy: avg("accuracy"),
        totalWrong: rows.reduce((sum, item) => sum + item.wrongCount, 0),
        totalAnswered: rows.reduce((sum, item) => sum + item.answeredCount, 0),
        students: rows
      },
      error: null
    };
  }

  return {
    init,
    isCloud,
    isCloudDomain,
    getSession,
    restoreSession,
    signInWithOAuth,
    signInWithPassword,
    bindPhone,
    markWechatBound,
    startRegister,
    completeRegister,
    syncNow,
    getLastSync,
    signOut,
    readProfile,
    saveProfile,
    setActiveProfile,
    readProgress,
    writeProgress,
    syncShared,
    writeShared,
    sharedPhone,
    schedulePush,
    mergeState,
    computeStats,
    fetchClassOverview,
    formatError
  };
})();
