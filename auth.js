/* 网页端多账号系统：注册 / 登录 / 独立进度 / 角色隔离
 * 说明：当前 GitHub Pages 为静态托管，账号与进度保存在本机浏览器，按账号隔离；
 * 云端跨设备同步接口预留于 cloud-store.js，发布到 WorkBuddy 云域名后可直接启用。
 */
const AUTH_ACCOUNTS_KEY = "genxue-accounts-v1";
const AUTH_SESSION_KEY = "genxue-session-v1";
const AUTH_STATE_PREFIX = "genxue-state-v1:";
const TEACHER_INVITE_CODE = "BX1-2026";
const DEFAULT_CLASS_NAME = "博学（1）班";

const Auth = (() => {
  function hashPassword(password, salt) {
    let h = 2166136261;
    const text = `${salt}::${password}::genxue-web`;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    for (let i = 0; i < 32; i++) {
      h ^= h >>> 13;
      h = Math.imul(h, 1274126177);
    }
    return (h >>> 0).toString(36) + (h >>> 0).toString(16);
  }

  function readAccounts() {
    try {
      const raw = localStorage.getItem(AUTH_ACCOUNTS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function writeAccounts(list) {
    localStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(list));
  }

  function current() {
    const id = localStorage.getItem(AUTH_SESSION_KEY);
    if (!id) return null;
    return readAccounts().find(item => item.id === id) || null;
  }

  function isTeacher() {
    const account = current();
    return Boolean(account && account.role === "teacher");
  }

  function canAccessPage(page) {
    if (page === "teacher" || page === "deploy") return isTeacher();
    return true;
  }

  function register(payload) {
    const displayName = String(payload.displayName || "").trim();
    const className = String(payload.className || "").trim() || DEFAULT_CLASS_NAME;
    const role = payload.role === "teacher" ? "teacher" : "student";
    const password = String(payload.password || "");
    const inviteCode = String(payload.inviteCode || "").trim();

    if (!displayName) return { ok: false, error: "请填写姓名" };
    if (displayName.length > 20) return { ok: false, error: "姓名不超过 20 个字" };
    if (className.length > 30) return { ok: false, error: "班级名称不超过 30 个字" };
    if (password.length < 4) return { ok: false, error: "密码至少 4 位" };
    if (password.length > 40) return { ok: false, error: "密码不超过 40 位" };
    if (role === "teacher" && inviteCode !== TEACHER_INVITE_CODE) {
      return { ok: false, error: "教师邀请码不正确，请联系年级组获取" };
    }

    const accounts = readAccounts();
    if (accounts.some(item => item.displayName === displayName)) {
      return { ok: false, error: "该姓名已注册，请直接登录或换一个姓名" };
    }

    const salt = Math.random().toString(36).slice(2, 10);
    const account = {
      id: "acc_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8),
      displayName,
      className,
      role,
      salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString()
    };
    accounts.push(account);
    writeAccounts(accounts);
    localStorage.setItem(AUTH_SESSION_KEY, account.id);
    return { ok: true, account };
  }

  function login(displayName, password) {
    const name = String(displayName || "").trim();
    const accounts = readAccounts();
    const account = accounts.find(item => item.displayName === name);
    if (!account) return { ok: false, error: "未找到该账号，请先注册" };
    if (hashPassword(String(password || ""), account.salt) !== account.passwordHash) {
      return { ok: false, error: "密码不正确，请重试" };
    }
    localStorage.setItem(AUTH_SESSION_KEY, account.id);
    return { ok: true, account };
  }

  function loginDemo() {
    const accounts = readAccounts();
    let demo = accounts.find(item => item.displayName === "迟歆芮" && item.role === "student");
    if (!demo) {
      const result = register({
        displayName: "迟歆芮",
        className: DEFAULT_CLASS_NAME,
        role: "student",
        password: "123456"
      });
      if (!result.ok) return result;
      demo = result.account;
    } else {
      localStorage.setItem(AUTH_SESSION_KEY, demo.id);
    }
    return { ok: true, account: demo };
  }

  function logout() {
    localStorage.removeItem(AUTH_SESSION_KEY);
  }

  function stateKey(accountId) {
    return AUTH_STATE_PREFIX + (accountId || "guest");
  }

  function loadAccountState(accountId) {
    try {
      const raw = localStorage.getItem(stateKey(accountId));
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function saveAccountState(accountId, state) {
    localStorage.setItem(stateKey(accountId), JSON.stringify(state));
  }

  function listAccounts() {
    return readAccounts().map(item => ({
      id: item.id,
      displayName: item.displayName,
      className: item.className,
      role: item.role
    }));
  }

  return {
    current,
    isTeacher,
    canAccessPage,
    register,
    login,
    loginDemo,
    logout,
    stateKey,
    loadAccountState,
    saveAccountState,
    listAccounts
  };
})();

function renderAuthGate() {
  const root = document.getElementById("authOverlay");
  if (!root) return;
  let mode = "login";
  let pendingRole = "student";
  let message = "";

  function draw() {
    root.innerHTML = `
      <div class="auth-card">
        <div class="auth-brand">
          <div class="brand-mark">宝</div>
          <div>
            <h1>语数英跟学宝</h1>
            <p>人教版七至九年级 · 同步课程与训练</p>
          </div>
        </div>
        <div class="auth-tabs" role="tablist">
          <button type="button" class="${mode === "login" ? "active" : ""}" data-auth-mode="login">登录</button>
          <button type="button" class="${mode === "register" ? "active" : ""}" data-auth-mode="register">注册</button>
        </div>
        ${message ? `<div class="auth-error">${escapeHTMLAuth(message)}</div>` : ""}
        <form id="authForm" autocomplete="off">
          <div class="auth-field">
            <label for="authName">姓名</label>
            <input id="authName" name="name" type="text" placeholder="请输入姓名" maxlength="20" required>
          </div>
          <div class="auth-field">
            <label for="authPassword">密码</label>
            <input id="authPassword" name="password" type="password" placeholder="至少 4 位" minlength="4" maxlength="40" required>
          </div>
          ${mode === "register" ? `
            <div class="auth-field">
              <label for="authClass">班级</label>
              <input id="authClass" name="className" type="text" value="${DEFAULT_CLASS_NAME}" placeholder="如：博学（1）班" maxlength="30">
            </div>
            <div class="auth-field">
              <label>身份</label>
              <div class="auth-roles">
                <button type="button" class="auth-role ${pendingRole === "student" ? "active" : ""}" data-auth-role="student">
                  <span class="subject-badge" style="background:#1aa9c4">∑</span>学生
                </button>
                <button type="button" class="auth-role ${pendingRole === "teacher" ? "active" : ""}" data-auth-role="teacher">
                  <span class="subject-badge" style="background:#f58a3c">文</span>教师
                </button>
              </div>
            </div>
            ${pendingRole === "teacher" ? `
              <div class="auth-field">
                <label for="authInvite">教师邀请码</label>
                <input id="authInvite" name="inviteCode" type="text" placeholder="由年级组提供" autocomplete="off">
              </div>` : ""}
          ` : ""}
          <button class="btn primary auth-submit" type="submit">${mode === "login" ? "登录" : "注册并进入"}</button>
        </form>
        <div class="auth-divider">或</div>
        <button type="button" class="btn auth-demo" data-auth-demo>以默认学生身份体验（迟歆芮）</button>
        <p class="auth-note">每位账号拥有独立学习进度；学生账号不会显示教师端信息。当前为单机账号模式，跨设备同步需启用云端部署。</p>
      </div>
    `;
  }

  function escapeHTMLAuth(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    }[ch]));
  }

  root.addEventListener("click", event => {
    const modeBtn = event.target.closest("[data-auth-mode]");
    if (modeBtn) {
      mode = modeBtn.dataset.authMode;
      message = "";
      draw();
      return;
    }
    const roleBtn = event.target.closest("[data-auth-role]");
    if (roleBtn) {
      pendingRole = roleBtn.dataset.authRole;
      message = "";
      draw();
      return;
    }
    if (event.target.closest("[data-auth-demo]")) {
      const result = Auth.loginDemo();
      if (result.ok) location.reload();
      else { message = result.error; draw(); }
    }
  });

  root.addEventListener("submit", event => {
    if (event.target.id !== "authForm") return;
    event.preventDefault();
    const form = event.target;
    const name = form.elements.name.value;
    const password = form.elements.password.value;
    const result = mode === "login"
      ? Auth.login(name, password)
      : Auth.register({
          displayName: name,
          password,
          className: form.elements.className ? form.elements.className.value : DEFAULT_CLASS_NAME,
          role: pendingRole,
          inviteCode: form.elements.inviteCode ? form.elements.inviteCode.value : ""
        });
    if (result.ok) location.reload();
    else { message = result.error; draw(); }
  });

  draw();
  root.classList.add("open");
}
