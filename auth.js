/* 账号与模式管理
 * 默认离线体验，无需注册即可试用；支持邮箱/手机号 + 密码登录与验证码注册。
 * 云端能力仅在 WorkBuddy 云域名启用，离线访问不影响全部课程内容与本机进度。
 */
const AUTH_STATE_PREFIX = "genxue-cloud-state-v1:";
const OFFLINE_STATE_KEY = "genxue-offline-state-v1";
const OFFLINE_PROFILE_KEY = "genxue-offline-profile-v1";
const CLOUD_SITE_URL = "https://genxue-study-web.app.workbuddy.host/?sharecode=6Z4UXOVVNM";
const DEFAULT_CLASS_NAME = "博学（1）班";
const DEFAULT_STUDENT_NAME = "迟歆芮";
const TEACHER_INVITE_CODE = "BX1-2026";

let authModalCallbacks = {};

const Auth = (() => {
  let activeAccount = null;
  let activeRole = "student";

  function setActiveAccount(account) {
    activeAccount = account || null;
    activeRole = activeAccount && activeAccount.role === "teacher" ? "teacher" : "student";
  }

  function current() {
    return activeAccount;
  }

  function isTeacher() {
    return activeRole === "teacher";
  }

  function isCloudMode() {
    return Boolean(activeAccount);
  }

  function canAccessPage(page) {
    if (page === "teacher" || page === "deploy") return isTeacher();
    return true;
  }

  function stateKey(accountId) {
    if (!accountId || accountId === "guest" || accountId === "offline") return OFFLINE_STATE_KEY;
    return AUTH_STATE_PREFIX + accountId;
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

  function getOfflineProfile() {
    try {
      const raw = localStorage.getItem(OFFLINE_PROFILE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return {
        displayName: String(parsed?.displayName || DEFAULT_STUDENT_NAME).trim() || DEFAULT_STUDENT_NAME,
        className: String(parsed?.className || DEFAULT_CLASS_NAME).trim() || DEFAULT_CLASS_NAME,
        role: "student"
      };
    } catch (error) {
      return { displayName: DEFAULT_STUDENT_NAME, className: DEFAULT_CLASS_NAME, role: "student" };
    }
  }

  function saveOfflineProfile(payload) {
    const displayName = String(payload?.displayName || "").trim();
    const className = String(payload?.className || "").trim() || DEFAULT_CLASS_NAME;
    if (!displayName) return { error: new Error("请填写姓名") };
    if (displayName.length > 20) return { error: new Error("姓名不超过 20 个字") };
    if (className.length > 30) return { error: new Error("班级名称不超过 30 个字") };
    const profile = { displayName, className, role: "student" };
    localStorage.setItem(OFFLINE_PROFILE_KEY, JSON.stringify(profile));
    return { data: profile, error: null };
  }

  function configure(callbacks) {
    authModalCallbacks = { ...authModalCallbacks, ...(callbacks || {}) };
  }

  function openModal(options = {}) {
    renderAccountModal(options);
  }

  function closeModal() {
    const root = document.getElementById("authOverlay");
    if (!root) return;
    root.classList.remove("open");
    root.innerHTML = "";
    root.onclick = null;
    root.onsubmit = null;
  }

  function saveProfile(payload) {
    return CloudStore.saveProfile(payload);
  }

  function signInWithWechat() {
    return CloudStore.signInWithOAuth("wechat");
  }

  async function logout() {
    await CloudStore.signOut();
    location.reload();
  }

  return {
    setActiveAccount,
    current,
    isTeacher,
    isCloudMode,
    canAccessPage,
    stateKey,
    loadAccountState,
    saveAccountState,
    getOfflineProfile,
    saveOfflineProfile,
    configure,
    openModal,
    closeModal,
    saveProfile,
    signInWithWechat,
    logout
  };
})();

function escapeHTMLAuth(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  }[ch]));
}

function renderAccountModal(options = {}) {
  const root = document.getElementById("authOverlay");
  if (!root) return;
  const needProfile = Boolean(options.needProfile);
  let tab = options.tab || (needProfile ? "profile" : "offline");
  let message = options.message || "";
  let info = "";
  let busy = false;
  let registerStep = 1;
  let pendingRegister = null;
  let pendingRole = "student";
  let loginDraft = options.loginDraft || { identifier: "" };
  let offlineDraft = Auth.getOfflineProfile();

  function isCloudDomain() {
    return typeof CloudStore !== "undefined" && CloudStore.isCloudDomain() && CloudStore.isCloud();
  }

  function cloudSiteNotice() {
    if (isCloudDomain()) return "";
    return `<div class="auth-info">当前是 GitHub Pages 镜像站：七科课程可离线体验，微信登录、注册与云端同步请在 <a href="${CLOUD_SITE_URL}" target="_blank" rel="noopener">云同步站点</a> 使用。</div>`;
  }

  function draw() {
    const loggedIn = Auth.isCloudMode();
    const modeText = loggedIn ? "云端账号已登录" : "离线模式体验";
    const syncEnabled = typeof authModalCallbacks.getSyncEnabled === "function"
      ? Boolean(authModalCallbacks.getSyncEnabled()) : loggedIn;

    root.innerHTML = `
      <div class="auth-card" role="document">
        <button type="button" class="auth-close" data-auth-close aria-label="关闭">×</button>
        <div class="auth-brand">
          <div class="brand-mark">宝</div>
          <div>
            <h1>伴学宝盒</h1>
            <p>人教版七至九年级 · 同步课程与训练</p>
          </div>
        </div>
        ${needProfile ? `
          <div class="auth-tabs" role="tablist">
            <button type="button" class="active">首次登录 · 完善资料</button>
          </div>
          ${cloudSiteNotice()}
          ${message ? `<div class="auth-error">${escapeHTMLAuth(message)}</div>` : ""}
          <form id="authForm" autocomplete="off">
            <div class="auth-field">
              <label for="authName">姓名</label>
              <input id="authName" name="name" type="text" placeholder="请输入真实姓名" maxlength="20" required>
            </div>
            <div class="auth-field">
              <label for="authClass">班级</label>
              <input id="authClass" name="className" type="text" value="${escapeHTMLAuth(DEFAULT_CLASS_NAME)}" placeholder="如：博学（1）班" maxlength="30">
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
            <button class="btn primary auth-submit" type="submit" ${busy ? "disabled" : ""}>${busy ? "保存中…" : "保存并进入"}</button>
          </form>
          <div class="auth-divider">或</div>
          <button type="button" class="btn auth-demo" data-auth-switch-offline>使用离线模式体验</button>
          <p class="auth-note">资料保存在云端，教师身份需邀请码核验；也可选择离线模式直接试用。</p>
        ` : `
          <div class="auth-tabs" role="tablist">
            <button type="button" class="${tab === "offline" ? "active" : ""}" data-auth-tab="offline">离线体验</button>
            <button type="button" class="${tab === "login" ? "active" : ""}" data-auth-tab="login">账号登录</button>
            <button type="button" class="${tab === "register" ? "active" : ""}" data-auth-tab="register">注册账号</button>
            <button type="button" class="${tab === "sync" ? "active" : ""}" data-auth-tab="sync">云端同步</button>
          </div>
          ${cloudSiteNotice()}
          ${message ? `<div class="auth-error">${escapeHTMLAuth(message)}</div>` : ""}
          ${info ? `<div class="auth-info">${escapeHTMLAuth(info)}</div>` : ""}
          ${tab === "offline" ? renderOfflineTab(loggedIn, offlineDraft, busy) : ""}
          ${tab === "login" ? renderLoginTab(loginDraft, busy) : ""}
          ${tab === "register" ? renderRegisterTab(busy, registerStep, pendingRegister) : ""}
          ${tab === "sync" ? renderSyncTab(loggedIn, isCloudDomain(), syncEnabled, busy) : ""}
        `}
      </div>
    `;
  }

  function renderOfflineTab(loggedIn, profile, isBusy) {
    return `
      <div class="auth-login-box">
        <div class="auth-status-line">
          <span class="auth-badge ${loggedIn ? "cloud" : "offline"}"></span>
          <strong>${loggedIn ? "当前已登录云端账号" : "当前为离线模式体验"}</strong>
        </div>
        <p class="auth-lead">${loggedIn
          ? "云端进度已开启同步。如需临时免登录试用，可切换到离线模式，本机进度独立保存。"
          : "无需注册、无需登录，全部六册课程、训练、背诵与错题功能都可直接使用，学习进度自动保存在当前浏览器本机。"}</p>
        ${loggedIn ? `
          <button type="button" class="btn primary auth-submit" data-auth-switch-offline ${isBusy ? "disabled" : ""}>切换为离线模式体验</button>
          <div class="auth-divider">或</div>
          <button type="button" class="btn auth-demo" data-auth-close>继续以云端账号使用</button>
        ` : `
          <form id="offlineProfileForm" autocomplete="off">
            <div class="auth-field">
              <label for="offlineName">试用姓名</label>
              <input id="offlineName" name="name" type="text" value="${escapeHTMLAuth(profile.displayName)}" maxlength="20" required>
            </div>
            <div class="auth-field">
              <label for="offlineClass">试用班级</label>
              <input id="offlineClass" name="className" type="text" value="${escapeHTMLAuth(profile.className)}" maxlength="30">
            </div>
            <button class="btn auth-demo" type="submit" ${isBusy ? "disabled" : ""}>保存试用资料</button>
          </form>
          <div class="auth-divider">或</div>
          <button type="button" class="btn primary auth-submit wechat-login-btn" data-auth-wechat ${isBusy ? "disabled" : ""}>
            <span class="wechat-icon">微</span>${isBusy ? "正在跳转微信…" : "微信一键登录"}
          </button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="register">注册账号 · 开启云端同步</button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="login">已有账号？去登录</button>
        `}
        <p class="auth-note">离线数据只保存在本设备浏览器；换设备或清理浏览器数据后不会保留，建议用微信登录或注册账号开启云端同步。</p>
      </div>
    `;
  }

  function renderLoginTab(draft, isBusy) {
    return `
      <div class="auth-login-box">
        <p class="auth-lead">微信一键登录或输入账号密码，跨设备继续跟学并同步进度；与小程序端登录方式一致。</p>
        <button type="button" class="btn primary auth-submit wechat-login-btn" data-auth-wechat ${isBusy ? "disabled" : ""}>
          <span class="wechat-icon">微</span>${isBusy ? "正在跳转微信…" : "使用微信登录"}
        </button>
        <div class="auth-divider">或使用手机号 / 邮箱与密码登录</div>
        <form id="authLoginForm" autocomplete="off">
          <div class="auth-field">
            <label for="loginIdentifier">账号（邮箱或手机号）</label>
            <input id="loginIdentifier" name="identifier" type="text" value="${escapeHTMLAuth(draft.identifier || "")}" placeholder="如：13800138000 或 name@example.com" autocomplete="username" required>
          </div>
          <div class="auth-field">
            <label for="loginPassword">密码</label>
            <input id="loginPassword" name="password" type="password" placeholder="请输入密码" autocomplete="current-password" required>
          </div>
          <button class="btn auth-submit" type="submit" ${isBusy ? "disabled" : ""}>${isBusy ? "登录中…" : "账号密码登录"}</button>
        </form>
        <div class="auth-divider">或</div>
        <button type="button" class="btn auth-demo" data-auth-goto="register">没有账号？立即注册</button>
        <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="offline">先离线模式体验</button>
        <p class="auth-note">微信登录与账号登录均需在当前云同步页面使用；若从其他网址打开，可点击「云端同步」查看入口。</p>
      </div>
    `;
  }

  function renderRegisterTab(isBusy, step, pending) {
    if (step === 2 && pending) {
      return `
        <div class="auth-login-box">
          <p class="auth-lead">验证码已发送至 <strong>${escapeHTMLAuth(pending.identifier)}</strong>，请输入验证码并设置密码完成注册。</p>
          <form id="authVerifyForm" autocomplete="off">
            <div class="auth-field">
              <label for="registerCode">验证码</label>
              <input id="registerCode" name="code" type="text" inputmode="numeric" placeholder="请输入验证码" autocomplete="one-time-code" required>
            </div>
            <div class="auth-field">
              <label for="registerPassword2">设置密码（至少 6 位）</label>
              <input id="registerPassword2" name="password" type="password" placeholder="请设置登录密码" autocomplete="new-password" minlength="6" required>
            </div>
            <button class="btn primary auth-submit" type="submit" ${isBusy ? "disabled" : ""}>${isBusy ? "注册中…" : "完成注册并登录"}</button>
          </form>
          <div class="auth-divider">或</div>
          <button type="button" class="btn auth-demo" data-auth-resend ${isBusy ? "disabled" : ""}>重新发送验证码</button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-edit-register>修改账号信息</button>
        </div>
      `;
    }
    return `
      <div class="auth-login-box">
        <p class="auth-lead">注册后姓名、班级与身份将保存在云端，进度支持跨设备同步；学生账号不显示教师端信息。</p>
        <form id="authRegisterForm" autocomplete="off">
          <div class="auth-field">
            <label for="regIdentifier">账号（邮箱或手机号）</label>
            <input id="regIdentifier" name="identifier" type="text" placeholder="如：13800138000 或 name@example.com" required>
          </div>
          <div class="auth-field">
            <label for="regName">姓名</label>
            <input id="regName" name="displayName" type="text" placeholder="请输入真实姓名" maxlength="20" required>
          </div>
          <div class="auth-field">
            <label for="regClass">班级</label>
            <input id="regClass" name="className" type="text" value="${escapeHTMLAuth(DEFAULT_CLASS_NAME)}" placeholder="如：博学（1）班" maxlength="30">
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
              <label for="regInvite">教师邀请码</label>
              <input id="regInvite" name="inviteCode" type="text" placeholder="由年级组提供" autocomplete="off">
            </div>` : ""}
          <div class="auth-field">
            <label for="regPassword">设置密码（至少 6 位）</label>
            <input id="regPassword" name="password" type="password" placeholder="请设置登录密码" autocomplete="new-password" minlength="6" required>
          </div>
          <button class="btn primary auth-submit" type="submit" ${isBusy ? "disabled" : ""}>${isBusy ? "发送中…" : "获取验证码"}</button>
        </form>
        <div class="auth-divider">或</div>
        <button type="button" class="btn auth-demo" data-auth-goto="login">已有账号？返回登录</button>
        <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="offline">先离线模式体验</button>
        <p class="auth-note">注册需通过邮箱或短信验证码核验；教师身份须填写正确邀请码。</p>
      </div>
    `;
  }

  function renderBindingSection(isBusy) {
    const profile = authModalCallbacks.getProfile?.() || {};
    const phone = profile.phone || "";
    const wechatBound = Boolean(profile.wechatBound);
    return `
      <div class="auth-binding-box">
        <div class="auth-binding-head"><strong>账号绑定</strong><span>用于跨设备识别与同步学习进度</span></div>
        <div class="auth-binding-row">
          <span>微信</span>
          <strong class="${wechatBound ? "bound" : ""}">${wechatBound ? "已绑定" : "未绑定"}</strong>
        </div>
        <form id="bindPhoneForm" autocomplete="off">
          <div class="auth-field" style="margin-bottom:8px">
            <label for="bindPhone">绑定手机号</label>
            <div class="auth-inline-field">
              <input id="bindPhone" name="phone" type="tel" inputmode="numeric" maxlength="13" value="${escapeHTMLAuth(phone)}" placeholder="请输入 11 位手机号">
              <button class="btn sm" type="submit" ${isBusy ? "disabled" : ""}>保存绑定</button>
            </div>
          </div>
        </form>
        <p class="auth-note" style="margin-top:8px">微信登录会自动记录绑定；手机号可用于班级联系与账号识别。同一云环境内使用已绑定的登录方式，即可同步同一份学习进度。</p>
      </div>
    `;
  }

  function renderSyncTab(loggedIn, cloudReady, syncEnabled, isBusy) {
    const lastSync = typeof authModalCallbacks.getLastSync === "function" ? authModalCallbacks.getLastSync() : "";
    return `
      <div class="auth-login-box">
        <div class="auth-status-line">
          <span class="auth-badge ${loggedIn ? "cloud" : "offline"}"></span>
          <strong>${loggedIn ? "云端账号已连接" : "离线模式 · 未开启云同步"}</strong>
        </div>
        <p class="auth-lead">${cloudReady
          ? (loggedIn
            ? "学习进度会在变化后自动同步到云端，换设备登录后自动合并；你也可以随时手动同步或关闭自动同步。"
            : "登录或注册账号后即可开启跨设备云端同步，学生进度独立保存，教师可查看本班只读学情。")
          : "当前网址属于离线体验环境，云端账号与同步仅在 WorkBuddy 云同步页面启用。你仍可在此完整试用全部功能，进度保存在本机。"}</p>
        <div class="sync-status-list">
          <div><span>当前模式</span><strong>${loggedIn ? "云端账号" : "离线体验"}</strong></div>
          <div><span>自动同步</span><strong>${loggedIn ? (syncEnabled ? "已开启" : "已关闭") : "未开启"}</strong></div>
          <div><span>云端连接</span><strong>${cloudReady ? "已就绪" : "离线环境"}</strong></div>
          ${lastSync ? `<div><span>最近同步</span><strong>${escapeHTMLAuth(lastSync)}</strong></div>` : ""}
        </div>
        ${loggedIn ? renderBindingSection(isBusy) + `
          <button type="button" class="btn primary auth-submit" data-auth-toggle-sync ${isBusy ? "disabled" : ""}>${syncEnabled ? "关闭云端自动同步" : "开启云端自动同步"}</button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-sync-now ${isBusy ? "disabled" : ""}>立即同步一次</button>
          <div class="auth-divider">或</div>
          <button type="button" class="btn auth-demo" data-auth-switch-offline ${isBusy ? "disabled" : ""}>退出登录并切换为离线模式</button>
        ` : cloudReady ? `
          <button type="button" class="btn primary auth-submit wechat-login-btn" data-auth-wechat>
            <span class="wechat-icon">微</span>微信一键登录并同步进度
          </button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="login">账号密码登录</button>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="register">没有账号？去注册</button>
        ` : `
          <a class="btn primary auth-submit" href="${CLOUD_SITE_URL}" target="_blank" rel="noopener">打开云同步页面登录 / 注册</a>
          <button type="button" class="btn auth-demo" style="margin-top:10px" data-auth-goto="offline">继续离线模式体验</button>
        `}
        <p class="auth-note">离线体验不上传任何资料；开启云端同步后，账号资料与学习进度按账号隔离保存。</p>
      </div>
    `;
  }

  function readForm(formId) {
    const form = document.getElementById(formId);
    if (!form) return null;
    const data = {};
    for (const el of form.elements) {
      if (el.name) data[el.name] = el.value;
    }
    return data;
  }

  root.onclick = async event => {
    const closeBtn = event.target.closest("[data-auth-close]");
    if (closeBtn || event.target === root) {
      Auth.closeModal();
      return;
    }
    const tabBtn = event.target.closest("[data-auth-tab]");
    if (tabBtn) {
      tab = tabBtn.dataset.authTab;
      message = "";
      info = "";
      draw();
      return;
    }
    const gotoBtn = event.target.closest("[data-auth-goto]");
    if (gotoBtn) {
      tab = gotoBtn.dataset.authGoto;
      message = "";
      info = "";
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
    if (event.target.closest("[data-auth-edit-register]")) {
      registerStep = 1;
      pendingRegister = null;
      message = "";
      draw();
      return;
    }
    if (event.target.closest("[data-auth-resend]") && pendingRegister && !busy) {
      busy = true;
      message = "";
      draw();
      const result = await CloudStore.startRegister(pendingRegister.identifier);
      busy = false;
      if (result.error) message = result.error.message;
      else {
        pendingRegister.verificationId = result.data.verificationId;
        info = "验证码已重新发送，请查收";
      }
      draw();
      return;
    }
    if (event.target.closest("[data-auth-toggle-sync]")) {
      const next = !Boolean(authModalCallbacks.getSyncEnabled?.());
      await authModalCallbacks.onToggleSync?.(next);
      message = "";
      info = next ? "云端自动同步已开启" : "云端自动同步已关闭，进度仍保存在本机";
      draw();
      return;
    }
    if (event.target.closest("[data-auth-sync-now]") && !busy) {
      busy = true;
      message = "";
      draw();
      const result = await modalCallbacks.onSyncNow?.();
      busy = false;
      if (result && result.error) message = result.error.message;
      else info = "已同步到云端";
      draw();
      return;
    }
    const wechatBtn = event.target.closest("[data-auth-wechat]");
    if (wechatBtn && !busy) {
      if (!isCloudDomain()) {
        message = "当前为 GitHub Pages 镜像站，微信登录需在云同步站点使用，正在前往…";
        draw();
        location.assign(CLOUD_SITE_URL);
        return;
      }
      busy = true;
      message = "";
      draw();
      const result = await Auth.signInWithWechat();
      if (result.error || !result.data || !result.data.url) {
        busy = false;
        message = result.error ? result.error.message : "未获取到微信登录地址，请重试";
        draw();
      } else {
        location.assign(result.data.url);
      }
      return;
    }
    if (event.target.closest("[data-auth-switch-offline]") && !busy) {
      busy = true;
      message = "";
      draw();
      await modalCallbacks.onEnterOffline?.();
      Auth.closeModal();
      return;
    }
  };

  root.onsubmit = async event => {
    const form = event.target;
    if (!form || busy) return;

    if (form.id === "bindPhoneForm") {
      event.preventDefault();
      const data = readForm("bindPhoneForm");
      busy = true;
      message = "";
      info = "";
      draw();
      const result = await CloudStore.bindPhone(data.phone);
      busy = false;
      if (result.error) message = result.error.message;
      else {
        info = "手机号绑定成功";
        await authModalCallbacks.onProfileUpdated?.(result.data);
      }
      draw();
      return;
    }

    if (form.id === "offlineProfileForm") {
      event.preventDefault();
      const data = readForm("offlineProfileForm");
      const result = Auth.saveOfflineProfile(data);
      if (result.error) {
        message = result.error.message;
        draw();
        return;
      }
      offlineDraft = result.data;
      info = "试用资料已保存到本机";
      await modalCallbacks.onOfflineProfileSaved?.(result.data);
      draw();
      return;
    }

    if (form.id === "authLoginForm") {
      event.preventDefault();
      if (!isCloudDomain()) {
        message = "账号登录仅在云同步站点可用，请点击上方「云同步站点」入口前往登录";
        draw();
        return;
      }
      const data = readForm("authLoginForm");
      loginDraft = { identifier: data.identifier };
      busy = true;
      message = "";
      info = "";
      draw();
      const result = await CloudStore.signInWithPassword(data.identifier, data.password);
      if (result.error) {
        busy = false;
        message = result.error.message;
        draw();
        return;
      }
      await modalCallbacks.onAuthenticated?.(result.data.user.id);
      busy = false;
      Auth.closeModal();
      return;
    }

    if (form.id === "authRegisterForm") {
      event.preventDefault();
      if (!isCloudDomain()) {
        message = "账号注册仅在云同步站点可用，请点击上方「云同步站点」入口前往注册";
        draw();
        return;
      }
      const data = readForm("authRegisterForm");
      const displayName = String(data.displayName || "").trim();
      const className = String(data.className || "").trim() || DEFAULT_CLASS_NAME;
      const password = String(data.password || "");
      if (!displayName) { message = "请填写姓名"; draw(); return; }
      if (displayName.length > 20) { message = "姓名不超过 20 个字"; draw(); return; }
      if (className.length > 30) { message = "班级名称不超过 30 个字"; draw(); return; }
      if (password.length < 6) { message = "密码至少 6 位"; draw(); return; }
      if (pendingRole === "teacher" && String(data.inviteCode || "").trim() !== TEACHER_INVITE_CODE) {
        message = "教师邀请码不正确，请联系年级组获取";
        draw();
        return;
      }
      busy = true;
      message = "";
      info = "";
      draw();
      const result = await CloudStore.startRegister(data.identifier);
      busy = false;
      if (result.error) {
        message = result.error.message;
        draw();
        return;
      }
      if (result.data.isExistingUser) {
        loginDraft = { identifier: String(data.identifier || "").trim() };
        tab = "login";
        message = "该账号已注册，请直接输入密码登录";
        draw();
        return;
      }
      pendingRegister = {
        identifier: String(data.identifier || "").trim(),
        displayName,
        className,
        password,
        role: pendingRole,
        inviteCode: String(data.inviteCode || "").trim(),
        verificationId: result.data.verificationId,
        isExistingUser: false
      };
      registerStep = 2;
      info = "验证码已发送，请查收后完成注册";
      draw();
      return;
    }

    if (form.id === "authVerifyForm") {
      event.preventDefault();
      const data = readForm("authVerifyForm");
      if (!pendingRegister) { message = "验证码信息已失效，请重新获取"; registerStep = 1; draw(); return; }
      busy = true;
      message = "";
      info = "";
      draw();
      const result = await CloudStore.completeRegister({
        identifier: pendingRegister.identifier,
        verificationId: pendingRegister.verificationId,
        isExistingUser: pendingRegister.isExistingUser,
        code: data.code,
        password: data.password
      });
      if (result.error) {
        busy = false;
        message = result.error.message;
        draw();
        return;
      }
      const profileResult = await modalCallbacks.onSaveProfile?.({
        displayName: pendingRegister.displayName,
        className: pendingRegister.className,
        role: pendingRegister.role,
        inviteCode: pendingRegister.inviteCode
      });
      busy = false;
      if (profileResult && profileResult.error) {
        message = profileResult.error.message;
        draw();
        return;
      }
      Auth.closeModal();
      return;
    }

    if (form.id === "authForm" && needProfile) {
      event.preventDefault();
      const data = readForm("authForm");
      busy = true;
      message = "";
      draw();
      const result = await authModalCallbacks.onSaveProfile?.({
        displayName: data.name,
        className: data.className || DEFAULT_CLASS_NAME,
        role: pendingRole,
        inviteCode: data.inviteCode || ""
      });
      busy = false;
      if (result && result.error) {
        message = result.error.message;
        draw();
        return;
      }
      Auth.closeModal();
    }
  };

  draw();
  root.classList.add("open");
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    const root = document.getElementById("authOverlay");
    if (root && root.classList.contains("open")) Auth.closeModal();
  }
});

document.addEventListener("click", event => {
  if (event.target.closest("[data-open-account]")) {
    event.preventDefault();
    Auth.openModal({ tab: event.target.closest("[data-open-account]").dataset.openAccount || undefined });
  }
});

const renderAuthGate = renderAccountModal;
