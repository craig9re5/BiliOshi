/* Account tabs. Selecting a tab only changes which account is viewed;
   starting or stopping background watch always requires an explicit action. */

const { Icon } = window;

const ACCOUNT_COLORS = ["#3d7a6c", "#6a5f8f", "#8a7b62", "#7a6270", "#4f6f8a", "#7d6a4f"];

function accountColor(id) {
  let hash = 0;
  for (const letter of String(id || "")) hash = (hash * 31 + letter.charCodeAt(0)) % 997;
  return ACCOUNT_COLORS[hash % ACCOUNT_COLORS.length];
}

function accountInitial(name) {
  return Array.from(String(name || "?").trim())[0] || "?";
}

/* One state per account, so an account keeps its own status wording. */
function accountStateLabel(account) {
  if (!account) return { label: "未挂机", tone: "muted" };
  if (account.status === "blocked") return { label: "保护暂停", tone: "warn" };
  if (!account.signed_in || account.status === "needs_login") return { label: "登录失效", tone: "warn" };
  if (account.global_paused) return { label: "全局暂停", tone: "muted" };
  if (account.paused || account.plan?.paused) return { label: "全部已暂停", tone: "muted" };
  if (account.plan?.mode_label) {
    const running = Boolean(account.engine_active || account.running);
    if (account.plan.raw_mode === "off" || account.auto_watch === false) {
      return { label: account.auto_daily_exp === false ? "仅在线提醒" : "仅签到与提醒", tone: "muted" };
    }
    if (!running) {
      return account.plan.mode === "notify"
        ? { label: "仅开播提醒（未运行）", tone: "muted" }
        : { label: `${account.plan.mode_label}（未运行）`, tone: "muted" };
    }
    return {
      label: account.plan.mode === "notify" ? "监控中 · 仅提醒" : account.plan.mode === "interact" ? "观看与互动中" : "自动观看中",
      tone: account.plan.mode === "notify" ? "muted" : "live",
    };
  }
  if (account.running) {
    if (account.auto_watch === false) {
      return account.auto_daily_exp === false
        ? { label: "仅在线", tone: "muted" }
        : { label: "仅签到", tone: "muted" };
    }
    return { label: "挂机中", tone: "live" };
  }
  if (account.paused) return { label: "已暂停", tone: "muted" };
  return { label: "未挂机", tone: "muted" };
}

const AccountAvatar = ({ account, size = "sm", image }) => {
  if (!account) return <span className={`avatar ${size}`} style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>全</span>;
  return <span className={`avatar ${size}`} style={{ background: accountColor(account.id) }}
    aria-hidden="true">{image ? <img src={image} alt="" /> : accountInitial(account.name)}</span>;
};

const AccountTabs = ({ accounts, viewId, activeId, avatars = {}, onSelect, onAdd }) => {
  if (!accounts || !accounts.length) return null;
  const currentId = viewId || activeId || "";
  const move = (event, index) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? accounts.length - 1
      : (index + (event.key === "ArrowRight" ? 1 : -1) + accounts.length) % accounts.length;
    onSelect(accounts[next].id);
    window.requestAnimationFrame(() => {
      document.getElementById(`account-tab-${accounts[next].id}`)?.focus();
    });
  };
  return (
    <div className="account-tabs">
      <div className="account-tablist" role="tablist" aria-label="账号列表">
        {accounts.map((account, index) => {
          const selected = currentId === account.id;
          const state = accountStateLabel(account);
          const image = avatars[account.id];
          const live = account.live_room_count || 0;
          const liveText = live ? ` · ${live} 个开播` : "";
          const actionText = selected ? "当前查看" : "点击查看";
          return <button type="button" key={account.id} id={`account-tab-${account.id}`} role="tab"
            aria-selected={selected} aria-controls="monitor-body" tabIndex={selected ? 0 : -1}
            className={`account-tab ${selected ? "active" : ""}`}
            title={`${account.name} · ${state.label}${liveText}（${actionText}）`}
            aria-label={`${account.name} · ${state.label}${liveText}`}
            onClick={() => onSelect(account.id)} onKeyDown={(event) => move(event, index)}>
            <span className="tab-avatar" style={{ background: accountColor(account.id) }} aria-hidden="true">
              {image ? <img src={image} alt="" /> : accountInitial(account.name)}
            </span>
            <span className="tab-name">{account.name}</span>
            <i className={`tab-state ${state.tone}`} aria-hidden="true" />
            {account.auto_watch !== false && live > 0 && <span className="tab-count" title="直播中的直播间数">{live}</span>}
          </button>;
        })}
        <button type="button" className="account-tab add" onClick={onAdd} title="添加账号" aria-label="添加账号">
          <Icon name="plus" size={15} />
        </button>
      </div>
    </div>
  );
};

Object.assign(window, { AccountTabs, AccountAvatar, accountStateLabel, accountColor, accountInitial });
