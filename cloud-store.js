/* 云端同步适配层
 * 默认使用 Auth 提供的按账号隔离的本机存储；
 * 将网页发布到与小程序同一 WorkBuddy 云环境域名并配置 publicConfig 后，
 * 可调用 CloudStore.setupCloud(config) 切换为云端账号与进度读写。
 */
const CloudStore = (() => {
  let cloud = null;
  let mode = "local";

  function setupCloud(config) {
    if (!window.WorkBuddyCloud || !config || !config.endpoint || !config.publishableKey) {
      return false;
    }
    cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
      endpoint: config.endpoint,
      oauthRelayBaseUrl: config.oauthRelayBaseUrl,
      publishableKey: config.publishableKey
    });
    mode = "cloud";
    return true;
  }

  function isCloud() {
    return mode === "cloud" && Boolean(cloud);
  }

  async function getSession() {
    if (!isCloud()) return { data: Auth.current(), error: null };
    return cloud.auth.getSession();
  }

  async function readProgress(accountId) {
    if (!isCloud()) return { data: Auth.loadAccountState(accountId), error: null };
    const session = await cloud.auth.getSession();
    if (session.error || !session.data) return { data: null, error: new Error("请先登录") };
    const { data, error } = await cloud.database
      .from("student_progress")
      .select("state, role, updated_at")
      .maybeSingle();
    if (error) return { data: null, error };
    return { data: data ? data.state : null, error: null };
  }

  async function writeProgress(accountId, state) {
    if (!isCloud()) {
      Auth.saveAccountState(accountId, state);
      return { error: null };
    }
    const session = await cloud.auth.getSession();
    if (session.error || !session.data) return { error: new Error("请先登录") };
    const { error } = await cloud.database.from("student_progress").upsert({
      state,
      role: Auth.isTeacher() ? "teacher" : "student",
      updated_at: new Date().toISOString()
    }, { onConflict: "owner_id" });
    return { error };
  }

  async function readProfile() {
    if (!isCloud()) return { data: Auth.current(), error: null };
    const { data, error } = await cloud.database
      .from("user_profiles")
      .select("role, display_name, class_name")
      .maybeSingle();
    return { error };
  }

  return { setupCloud, isCloud, getSession, readProgress, writeProgress, readProfile, get mode() { return mode; } };
})();
