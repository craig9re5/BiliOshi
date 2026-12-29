/* Studio shell, explicit-action previews, onboarding and activity history. */

const { useState, useEffect, useRef } = React;
const { Icon, Modal, Switch, Pulse, call, relativeTime, absoluteTime } = window;

const STUDIO_MODES = [
  { key: "notify", label: "仅开播提醒", desc: "检测开播并提醒，不进入直播间。", icon: "bell" },
  { key: "watch", label: "自动观看", desc: "开播后看播，不发弹幕或点赞。", icon: "eye" },
  { key: "interact", label: "观看与互动", desc: "观看并按需发日常弹幕点亮牌子；点赞仍需手动确认。", icon: "chat" },
];

const studioModeLabel = (mode) => (STUDIO_MODES.find((item) => item.key === mode) || STUDIO_MODES[0]).label;

function BrandMarkButton({ onClick }) {
  return (
    <button type="button" className="brandButton" onClick={onClick} aria-label="BiliOshi 直播总览" title="BiliOshi">
      <span className="brand-mark"><Pulse size={36} /></span>
    </button>
  );
}

function accountNameOf(accounts, viewId) {
  return accounts.find((item) => item.id === viewId)?.name || (accounts.length ? accounts[0].name : "未登录");
}

function StudioHeader({
  page, onPage, accounts, viewId, accountAvatar, accountAvatars, pendingDaily,
  planLabel, planActionLabel, onOpenPlan, onViewAccount, onRefreshStatus, refreshing,
  onOpenSettings, onAddAccount, onOpenOnboarding, onQuit, windowControls,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const outside = (event) => { if (!rootRef.current?.contains(event.target)) setMenuOpen(false); };
    const escape = (event) => {
      if (event.key === "Escape") { setMenuOpen(false); rootRef.current?.querySelector(".accountPick")?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [menuOpen]);

  const navItems = [["monitor", "直播总览"], ["daily", "每日签到"], ["growth", "成长记录"], ["account", "账号管理"]];
  const avatar = accountAvatar || accountAvatars[viewId] || "";
  return (
    <header className="mast studio-mast pywebview-drag-region">
      <div className="studio-mast-inner">
        <BrandMarkButton onClick={() => onPage("monitor")} />
        <nav className="studio-nav" aria-label="主导航">
          {navItems.map(([key, label]) => (
            <button type="button" key={key} className={`navitem ${page === key ? "active" : ""}`}
              aria-current={page === key ? "page" : undefined} onClick={() => onPage(key)}>
              {label}{key === "daily" && pendingDaily && <i className="pending-dot" aria-label="有任务待确认" />}
            </button>
          ))}
        </nav>
        <div className="userTools">
          <button type="button" className="top-plan-btn" onClick={onOpenPlan} title={`${planActionLabel} · 查看或调整当前账号的后台任务`} aria-label={planActionLabel}>
            <Icon name={planLabel === "全部已暂停" ? "play" : "pause"} size={13} />
            <span>{planActionLabel}</span>
          </button>
          <button type="button" className="top-icon-btn" onClick={onRefreshStatus} disabled={refreshing}
            aria-label="刷新状态" title="刷新状态">
            <Icon name="refresh" size={15} className={refreshing ? "spin" : ""} />
          </button>
          <button type="button" className={`top-icon-btn ${page === "automation" ? "active" : ""}`}
            onClick={onOpenSettings} aria-label="设置" title="设置" aria-current={page === "automation" ? "page" : undefined}>
            <Icon name="sliders" size={16} />
          </button>
          <i className="top-hair" aria-hidden="true" />
          <div className="account-menu-wrap" ref={rootRef}>
            <button type="button" className="accountPick" aria-label={`切换账号 · ${accountNameOf(accounts, viewId)}`} aria-haspopup="menu" aria-expanded={menuOpen}
              aria-controls="studio-account-menu" onClick={() => setMenuOpen((value) => !value)}>
              <window.AccountAvatar account={accounts.find((item) => item.id === viewId)} size="sm" image={avatar} />
              <span className="account-pick-name">{accountNameOf(accounts, viewId)}</span>
              <Icon name="chevron" size={13} />
            </button>
            {menuOpen && (
              <div className="menu studio-account-menu" id="studio-account-menu" role="menu" aria-label="切换账号">
                {accounts.map((item) => {
                  const selected = item.id === viewId;
                  return (
                    <button type="button" role="menuitemradio" aria-checked={selected} key={item.id}
                      className={`studio-account-option ${selected ? "selected" : ""}`}
                      onClick={() => { setMenuOpen(false); onViewAccount(item.id); }}>
                      <window.AccountAvatar account={item} size="sm" image={accountAvatars[item.id]} />
                      <span className="grow"><b>{item.name}</b><small>{item.plan?.mode_label || window.accountStateLabel(item).label}</small></span>
                      {selected ? <Icon name="check" size={14} /> : item.safety?.blocked ? <span className="pill warn">异常</span> : null}
                    </button>
                  );
                })}
                {!accounts.length && <div className="menu-empty">尚未添加 B 站账号</div>}
                <hr />
                <button type="button" role="menuitem" className="studio-menu-item" onClick={() => { setMenuOpen(false); onAddAccount(); }}><Icon name="plus" size={14} />添加账号</button>
                <button type="button" role="menuitem" className="studio-menu-item" onClick={() => { setMenuOpen(false); onPage("account"); }}><Icon name="user" size={14} />管理账号</button>
                {viewId && <button type="button" role="menuitem" className="studio-menu-item" onClick={() => { setMenuOpen(false); onOpenOnboarding(viewId); }}><Icon name="sparkles" size={14} />首次配置向导</button>}
                <hr />
                <button type="button" role="menuitem" className="studio-menu-item" onClick={() => { setMenuOpen(false); onQuit(); }}><Icon name="power" size={14} />退出应用</button>
              </div>
            )}
          </div>
          {windowControls}
        </div>
      </div>
    </header>
  );
}

function Receipt({ pairs }) {
  return <div className="studio-receipt">{pairs.map(([label, value], index) => <div key={index} className="studio-receipt-row"><span>{label}</span><b>{value}</b></div>)}</div>;
}

function AccountPlanModal({ account, plan, onClose, onSubmit, onSetPaused, busy }) {
  const initialMode = plan?.mode || (account.auto_watch !== false ? "watch" : "notify");
  const [mode, setMode] = useState(initialMode === "off" ? "notify" : initialMode);
  const [daily, setDaily] = useState(plan?.auto_daily_exp ?? account.auto_daily_exp ?? true);
  const [startNow, setStartNow] = useState(Boolean(account.engine_active || account.running));
  const [confirmed, setConfirmed] = useState(false);
  const running = Boolean(account.engine_active || account.running);
  const allPaused = Boolean(account.paused || plan?.paused);
  const canSubmit = !busy && (mode !== "interact" || confirmed);
  return (
    <Modal title={`管理「${account.name}」的后台任务`} desc="直播监控、每日签到和自动投币分别控制；切换查看账号不会改变它们。" wide className="plan-modal"
      onClose={busy ? () => {} : onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="btn primary" onClick={() => onSubmit({
          mode, auto_daily_exp: daily, start_now: startNow, confirm_interactions: confirmed,
        })} disabled={!canSubmit}>{busy ? "正在应用…" : "保存并应用"}</button>
      </>}>
      <div className="plan-option-list" role="radiogroup" aria-label="直播运行范围">
        {STUDIO_MODES.map((item) => (
          <button type="button" key={item.key} role="radio" aria-checked={mode === item.key}
            className={`plan-option ${mode === item.key ? "chosen" : ""}`} onClick={() => setMode(item.key)}>
            <Icon name={item.icon} size={18} />
            <span className="grow"><b>{item.label}</b><small>{item.desc}</small></span>
            {mode === item.key && <Icon name="check" size={15} />}
          </button>
        ))}
      </div>
      {mode === "interact" && (
        <label className="studio-confirm-check">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          <span>我确认允许向关注直播间发送日常短句弹幕并佩戴粉丝牌。<small>文案示例：晚上好、加油、打卡。直播点赞仍需手动确认。</small></span>
        </label>
      )}
      <div className="studio-plan-switches">
        <div className="studio-switch-row"><div><b>每日签到</b><small>登录、观看与分享经验；自动投币保持现有授权设置。</small></div><Switch label="每日签到" checked={daily} onChange={setDaily} /></div>
        <div className="studio-switch-row"><div><b>按此计划运行直播检测</b><small>{startNow ? "保存后立即运行开播检测与所选范围。" : "只保存配置，保持当前运行或停止状态不变。"}</small></div><Switch label="保存后立即运行直播检测" checked={startNow} onChange={setStartNow} /></div>
      </div>
      <div className="studio-inline-note">
        当前自动投币：{account.do_coin && daily ? `已授权每日最多 ${account.coin_target} 枚` : "已关闭"}。投币范围请在设置中单独授权。
      </div>
      <div className="between studio-plan-pause-row">
        <span>{running ? "此账号当前正在运行。" : "此账号直播引擎当前未运行。"}</span>
        <button type="button" className="btn sm" disabled={busy}
          onClick={() => onSetPaused(account.id, !allPaused)}>
          {allPaused ? "恢复本号自动任务" : "暂停本号全部自动任务"}
        </button>
      </div>
    </Modal>
  );
}

function CoinPreviewModal({ accountId, accountName, onClose, onDone, onRefreshDaily }) {
  const [quantity, setQuantity] = useState(1);
  const [withLike, setWithLike] = useState(false);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitted, setSubmitted] = useState(null);
  const generation = useRef(0);
  const dirty = Boolean(preview && (preview.requested_quantity !== quantity || preview.with_like !== withLike));

  const loadPreview = async (nextQuantity = quantity, nextLike = withLike) => {
    const requestId = ++generation.current;
    setLoading(true); setError(""); setNotice(""); setSubmitted(null);
    try {
      const result = await call("preview_coin", nextQuantity, nextLike, accountId);
      if (requestId !== generation.current) return;
      if (!result?.ok) { setPreview(null); setError(result?.error || "暂时无法生成投币预览"); return; }
      setPreview(result);
      setSelected(result.candidates.slice(0, result.quantity).map((item) => item.aid));
    } catch {
      if (requestId === generation.current) { setPreview(null); setError("无法连接预览服务，未执行任何操作"); }
    } finally {
      if (requestId === generation.current) setLoading(false);
    }
  };
  useEffect(() => { loadPreview(1, false); return () => { generation.current += 1; }; }, [accountId]);

  const toggleCandidate = (aid) => {
    if (selected.includes(aid)) { setSelected(selected.filter((id) => id !== aid)); return; }
    if (selected.length >= (preview?.quantity || 1)) {
      setNotice(`本次上限为 ${preview.quantity} 枚，请先取消一个已选视频再更换候选。`);
      return;
    }
    setNotice(""); setSelected([...selected, aid]);
  };
  const confirm = async () => {
    if (busy || dirty || selected.length !== preview?.quantity) return;
    setBusy(true); setError("");
    try {
      const result = await call("confirm_coin_preview", preview.token, selected, quantity, accountId);
      if (!result?.ok) { setError(result?.error || "投币未完成，请核对平台记录"); return; }
      setSubmitted(result);
      onDone?.();
    } catch { setError("无法连接执行服务，请刷新后核对余额，勿重复点击"); }
    finally { setBusy(false); }
  };
  const ready = Boolean(preview && !loading && !dirty && !submitted);
  return (
    <Modal title="选择投币对象与上限" desc="先只读核对候选与余额，确认后才提交；本次授权一次性有效。" wide className="coin-preview-modal"
      onClose={busy ? () => {} : onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>{submitted ? "关闭" : "取消"}</button>
        {submitted ? (
          <button type="button" className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onRefreshDaily(); } finally { setBusy(false); onClose(); } }}>刷新并核对到账</button>
        ) : dirty ? (
          <button type="button" className="btn primary" disabled={loading || busy} onClick={() => loadPreview()}>按新条件重新预览</button>
        ) : (
          <button type="button" className="btn primary" disabled={!ready || busy || selected.length !== preview.quantity}
            onClick={confirm}>{busy ? "正在提交…" : `确认投 ${quantity} 枚给所选 ${quantity} 条视频`}</button>
        )}
      </>}>
      <div className="coin-control-row">
        <label>本次投币数量
          <select className="input compact-select" value={quantity} disabled={busy || Boolean(submitted)}
            onChange={(event) => setQuantity(Number(event.target.value))}>
            {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value} 枚</option>)}
          </select>
        </label>
        <label className="studio-inline-check"><input type="checkbox" checked={withLike} disabled={busy || Boolean(submitted)}
          onChange={(event) => setWithLike(event.target.checked)} />同时给视频点赞</label>
      </div>
      {loading && <div className="preview-loading"><Icon name="refresh" size={15} className="spin" />正在只读查询候选视频与今日投币进度…</div>}
      {dirty && !loading && <div className="studio-warning-note">数量或点赞选项已修改。为避免执行旧授权，请重新生成候选预览。</div>}
      {preview && (
        <>
          <Receipt pairs={[
            ["执行账号", `${accountName}（投币仅此账号）`],
            ["硬币余额", `${preview.balance} 枚（确认前只读快照）`],
            ["今日已投", `${preview.coins_count} / 5 枚 · 平台经验上限 65`],
            ["本次授权上限", `${preview.quantity} 枚 · 预计 +${preview.quantity * 10} 经验（以到账为准）`],
          ]} />
          <div className="candidate-pick-head"><b>候选视频</b><small>已选 {selected.length} / {preview.quantity} · 只从下方勾选列表中投币，不自动替换</small></div>
          <div className="studio-candidate-list">
            {preview.candidates.map((video) => {
              const checked = selected.includes(video.aid);
              return <label key={video.aid} className={`studio-candidate ${checked ? "checked" : ""}`}>
                <input type="checkbox" checked={checked} disabled={busy || Boolean(submitted)} onChange={() => toggleCandidate(video.aid)} />
                <span className="grow"><b>{video.title}</b><small>{video.author || "未知 UP 主"} · {video.source === "oshi" ? "关注/粉丝牌主播" : "热门候选"}</small></span>
              </label>;
            })}
          </div>
          <p className="studio-muted-note">若确认前余额或今日已投发生变化，本次授权会自动作废并要求重新预览，不会临时替换视频。</p>
        </>
      )}
      {notice && <div className="studio-warning-note">{notice}</div>}
      {error && <div className="field-error" role="alert">{error}</div>}
      {submitted && <div className="studio-success-box" role="status"><b>已提交，尚未确认扣币</b><span>{submitted.message}</span></div>}
    </Modal>
  );
}

function DailyPreviewModal({ preview, accountName, onClose, onConfirm, onRefreshDaily, busy }) {
  const summary = preview?.summary || {};
  const onlyTask = preview?.only_task;
  const scopeLabel = onlyTask === "watch" ? "仅补做观看视频（+5 经验）"
    : onlyTask === "share" ? "仅补做分享视频（+5 经验）"
      : "每日登录、观看与分享（最多 +15 经验）";
  const done = Boolean(preview?.nothing_to_do || preview?.blocked_reason);
  return (
    <Modal title="确认本次每日签到" desc="本次只执行下方列出的基础任务，不包含投币，也不会修改自动计划。" wide className="daily-preview-modal"
      onClose={busy ? () => {} : onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>{done ? "关闭" : "取消"}</button>
        {preview?.blocked_reason && (
          <button type="button" className="btn primary" disabled={busy} onClick={onRefreshDaily}>刷新并核对进度</button>
        )}
        {!done && (
          <button type="button" className="btn primary" disabled={busy || !preview?.token} onClick={() => onConfirm(preview.token)}>
            {busy ? "正在执行…" : "确认执行本次签到"}
          </button>
        )}
      </>}>
      <Receipt pairs={[
        ["执行账号", `${preview?.account_name || accountName || "当前账号"}`],
        ["本次内容", scopeLabel],
        ["计划进度", `${summary.plan_progress ?? "—"} / ${summary.plan_target_exp ?? "—"} 计划经验`],
        ["实际记录", `${summary.earned_exp ?? "—"} 经验 · 平台上限 ${summary.platform_limit || 65}`],
        ["本次投币", "0 枚（投币需在投币预览中单独授权）"],
      ]} />
      {preview?.will_watch || preview?.will_share ? (
        <div className="preview-section">
          <div className="candidate-pick-head"><b>将使用的候选视频</b><small>执行时只使用以下预览视频，不临时替换</small></div>
          <div className="preview-video-list">
            {(preview.candidates || []).map((video) => (
              <div key={video.aid} className="preview-video-item">
                <span className="grow">{video.title}</span><small>{video.author || "UP 主"}</small>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {preview?.nothing_to_do && <div className="studio-success-box" role="status"><b>所选任务今日已完成</b><span>无需重复执行，本次不会提交任何写操作。</span></div>}
      {preview?.blocked_reason && <div className="studio-warning-note" role="status">{preview.blocked_reason}</div>}
    </Modal>
  );
}

function RoomTaskPreviewModal({ preview, onClose, onConfirm, onCheckOnly, onContinueWatch, onOpenSafety, onResumeAccount, onEditScope, busy }) {
  const allowedMap = Object.fromEntries((preview?.actions || []).map((item) => [item.key, item.allowed]));
  const [chosen, setChosen] = useState(() => Object.fromEntries(
    (preview?.actions || []).map((item) => [item.key, Boolean(item.allowed && item.checked)])
  ));
  const [error, setError] = useState("");
  const watchOnly = preview?.room_watch_mode === "watch" || preview?.room_watch_mode === "notify";
  const selectedCount = Object.values(chosen).filter(Boolean).length;
  const blockedKind = preview?.blocked_kind || (preview?.blocked_reason ? "other" : "");
  const toggle = (key) => {
    if (!allowedMap[key] || busy) return;
    setError("");
    setChosen((current) => ({ ...current, [key]: !current[key] }));
  };
  const submit = () => {
    if (!selectedCount) { setError("请至少勾选一项要执行的公开互动。"); return; }
    onConfirm(preview.token, {
      revive: Boolean(chosen.revive), danmaku: Boolean(chosen.danmaku), like: Boolean(chosen.like),
    });
  };
  let primaryAction = null;
  if (blockedKind === "safety") {
    primaryAction = <button type="button" className="btn primary" onClick={onOpenSafety} disabled={busy}>查看原因与恢复</button>;
  } else if (blockedKind === "inactive" || blockedKind === "paused") {
    primaryAction = <button type="button" className="btn primary" onClick={onResumeAccount} disabled={busy}><Icon name="play" size={13} />{blockedKind === "paused" ? "恢复账号运行" : "开启直播监控"}</button>;
  } else if (!preview?.blocked_reason && watchOnly) {
    primaryAction = <button type="button" className="btn primary" onClick={onContinueWatch} disabled={busy}>继续看播</button>;
  } else if (!preview?.blocked_reason) {
    primaryAction = (
      <button type="button" className="btn primary" disabled={busy || !preview?.token || selectedCount === 0} onClick={submit}>
        {busy ? "正在执行…" : `确认执行所选互动 (${selectedCount})`}
      </button>
    );
  }
  return (
    <Modal title={`补做前确认 · ${preview?.name || "直播间"}`}
      desc="公开互动会真实发送到直播间。只有你勾选且服务端复核允许的项目才会执行。" wide className="room-preview-modal"
      onClose={busy ? () => {} : onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="btn" onClick={onCheckOnly} disabled={busy}>
          <Icon name="refresh" size={13} />仅核对进度
        </button>
        {primaryAction}
      </>}>
      <Receipt pairs={[
        ["直播间", `${preview?.name || ""} · 房间 ${preview?.room || "—"}`],
        ["当前开播", preview?.live ? "直播中" : preview?.live_status == null ? "待更新" : "未开播"],
        ["观看直播", preview?.watch_text || "等待更新"],
        ["粉丝牌佩戴", preview?.auto_wear ? "发弹幕前按账号设置佩戴对应粉丝牌" : "不自动佩戴粉丝牌"],
      ]} />
      {watchOnly && (
        <div className="studio-warning-note">
          此主播当前设为「{preview.room_watch_mode === "notify" ? "只提醒" : "只看播"}」，公开互动已锁定。
          <button type="button" className="link-btn" onClick={onEditScope}>调整房间范围</button>
        </div>
      )}
      {preview?.blocked_reason && <div className="studio-warning-note" role="status">{preview.blocked_reason}</div>}
      <div className="room-action-check-list">
        {(preview?.actions || []).map((item) => (
          <label key={item.key} className={`studio-task-check ${chosen[item.key] ? "checked" : ""} ${!item.allowed ? "disabled" : ""}`}>
            <input type="checkbox" checked={Boolean(chosen[item.key])} disabled={!item.allowed || busy || Boolean(preview?.blocked_reason)}
              onChange={() => toggle(item.key)} />
            <span className="grow"><b>{item.label}</b><small>{item.allowed ? item.detail : `${item.detail} · ${item.reason || "当前不可执行"}`}</small></span>
          </label>
        ))}
      </div>
      {Array.isArray(preview?.message_preview) && preview.message_preview.length > 0 && (
        <div className="studio-muted-note">
          弹幕文案示例：{preview.message_preview.slice(0, 4).map((msg) => `「${msg}」`).join("、")}（随机短句，不使用动态内容）
        </div>
      )}
      {error && <div className="field-error" role="alert">{error}</div>}
    </Modal>
  );
}

function AutoCoinAuthModal({ preview, onClose, onConfirm, busy }) {
  return (
    <Modal title="确认自动投币授权" desc="自动投币会消耗真实硬币。授权只绑定当前账号与下方额度，随时可以关闭或调低。" wide className="auto-coin-modal"
      onClose={busy ? () => {} : onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="btn primary" disabled={busy || !preview?.token} onClick={onConfirm}>
          {busy ? "正在授权…" : `授权每日最多 ${preview?.new_max || 0} 枚`}
        </button>
      </>}>
      <Receipt pairs={[
        ["授权账号", preview?.account_name || "当前账号"],
        ["每日自动投币上限", `${preview?.old_max ?? 0} 枚 → ${preview?.new_max ?? 0} 枚`],
        ["选币偏好", preview?.prefer_medals ? "优先关注主播与粉丝牌主播" : "按平台候选选择"],
        ["同时点赞", preview?.coin_with_like ? "开启（投币时同时给视频点赞）" : "关闭（只投币，不额外点赞）"],
      ]} />
      <div className="studio-warning-note">今日已投数量计入上限。若硬币不足或候选不可用，当次会跳过或部分执行，不会突破上限。</div>
    </Modal>
  );
}

function OnboardingModal({ accountId, accountName, initialMembers = [], initialMode = "notify", initialDaily = false, onCancel, onComplete, busy }) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState(initialMode === "off" ? "notify" : initialMode);
  const [daily, setDaily] = useState(Boolean(initialDaily));
  const [confirmed, setConfirmed] = useState(false);
  const [startNow, setStartNow] = useState(true);
  const [draft, setDraft] = useState(() => {
    const map = new Map();
    for (const item of initialMembers || []) if (item?.room) map.set(Number(item.room), { name: item.name, uid: Number(item.uid), room: Number(item.room) });
    return Array.from(map.values());
  });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(null);
  const [medals, setMedals] = useState({ open: false, loading: false, items: [], error: "" });
  const [error, setError] = useState("");
  const steps = ["边界说明", "自动化范围", "关注主播", "核对并启动"];

  const addDraft = (member) => {
    const room = Number(member?.room || member?.room_id);
    const uid = Number(member?.uid);
    const name = String(member?.name || "").trim();
    if (!room || !uid || !name) { setError("该用户未开通直播间或资料不完整，无法加入。"); return; }
    if (draft.some((item) => item.room === room || item.name === name)) { setError(`「${name}」已在草稿列表中。`); return; }
    setError("");
    setDraft([...draft, { name, uid, room }]);
  };
  const searchAnchor = async () => {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true); setError(""); setFound(null);
    try {
      const result = await call("resolve_member", term, accountId);
      if (!result?.ok) { setError(result?.error || "没有找到对应主播"); return; }
      if (Array.isArray(result.candidates) && result.candidates.length) setFound(result.candidates);
      else if (result.member) addDraft(result.member);
    } catch { setError("查找失败，请检查网络后重试"); }
    finally { setSearching(false); }
  };
  const loadMedals = async () => {
    setMedals((current) => ({ ...current, open: !current.open }));
    if (medals.open || medals.items.length || medals.loading) return;
    setMedals((current) => ({ ...current, loading: true, error: "" }));
    try {
      const result = await call("medals", accountId);
      if (!result?.ok) { setMedals({ open: true, loading: false, items: [], error: result?.error || "暂时无法读取粉丝牌" }); return; }
      setMedals({ open: true, loading: false, items: result.medals || [], error: "" });
    } catch { setMedals({ open: true, loading: false, items: [], error: "暂时无法读取粉丝牌" }); }
  };
  const next = () => {
    setError("");
    if (step === 1 && mode === "interact" && !confirmed) { setError("选择「观看与互动」前，请勾选确认公开弹幕授权。"); return; }
    if (step < 3) setStep(step + 1);
    else onComplete({
      mode, auto_daily_exp: daily, start_now: startNow, confirm_interactions: confirmed, members: draft,
    });
  };
  return (
    <Modal title={`首次配置 · ${accountName || "新账号"}`} desc={`第 ${step + 1} 步 / 共 4 步 · ${steps[step]}。完成前不会自动发送互动或投币。`}
      wide className="onboarding-modal" onClose={busy ? () => {} : onCancel} actions={<>
        <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>稍后再设置</button>
        <span className="spacer" />
        {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)} disabled={busy}>上一步</button>}
        <button type="button" className="btn primary" disabled={busy || (step === 1 && mode === "interact" && !confirmed)} onClick={next}>
          {busy ? "正在保存…" : step === 3 ? (startNow ? "确认并启动" : "确认保存计划") : "下一步"}
        </button>
      </>}>
      <div className="onboarding-dots" aria-hidden="true">{steps.map((_label, index) => <i key={index} className={index <= step ? "on" : ""} />)}</div>
      {step === 0 && (
        <div className="onboarding-intro">
          <div className="onboarding-mark"><Pulse size={44} /></div>
          <h4>先决定边界，再让软件替你运行</h4>
          <p>新登录的账号默认只开启开播提醒：不进入直播间、不发弹幕、不投币。接下来四步由你逐项确认。</p>
          <div className="studio-receipt">
            <div className="studio-receipt-row"><span>登录后自动看播</span><b>否，需你选择开启</b></div>
            <div className="studio-receipt-row"><span>自动弹幕 / 点赞</span><b>需明确授权</b></div>
            <div className="studio-receipt-row"><span>自动投币</span><b>默认关闭，之后单独授权</b></div>
          </div>
        </div>
      )}
      {step === 1 && (
        <div>
          <div className="plan-option-list" role="radiogroup" aria-label="首次运行范围">
            {STUDIO_MODES.map((item) => (
              <button type="button" key={item.key} role="radio" aria-checked={mode === item.key}
                className={`plan-option ${mode === item.key ? "chosen" : ""}`} onClick={() => setMode(item.key)}>
                <Icon name={item.icon} size={18} />
                <span className="grow"><b>{item.label}</b><small>{item.desc}</small></span>
                {mode === item.key && <Icon name="check" size={15} />}
              </button>
            ))}
          </div>
          <div className="studio-switch-row">
            <div><b>每日签到</b><small>每天自动完成登录、观看和分享（最多 +15 经验），不投币。</small></div>
            <Switch label="开启每日签到" checked={daily} onChange={setDaily} />
          </div>
          {mode === "interact" && (
            <label className="studio-confirm-check">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>我确认允许向关注直播间发送日常短句弹幕并佩戴粉丝牌。<small>直播点赞不自动开启，仍需手动确认。</small></span>
            </label>
          )}
        </div>
      )}
      {step === 2 && (
        <div className="onboarding-members">
          <form className="field-row" onSubmit={(event) => { event.preventDefault(); searchAnchor(); }}>
            <input className="input" value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="输入主播昵称、房间号或链接" aria-label="查找主播加入草稿" disabled={searching} />
            <button type="submit" className="btn" disabled={searching || !query.trim()}>{searching ? "查找中…" : "查找并加入"}</button>
            <button type="button" className="btn" onClick={loadMedals}>粉丝牌</button>
          </form>
          {found && (
            <div className="onboarding-found-list">
              {found.map((item) => (
                <button type="button" key={item.uid} className="btn sm" disabled={!item.room} onClick={() => { addDraft(item); setFound(null); }}>
                  + {item.name}（{item.room ? `房间 ${item.room}` : "无直播间"}）
                </button>
              ))}
            </div>
          )}
          {medals.open && (
            <div className="onboarding-medal-box">
              {medals.loading ? <span className="studio-muted-note">正在读取粉丝牌…</span>
                : medals.error ? <span className="field-error">{medals.error}</span>
                  : medals.items.slice(0, 20).map((item) => (
                    <button type="button" key={item.uid} className="onboarding-medal-item" onClick={() => addDraft(item)}>
                      <span>{item.name || item.medal_name}</span><small>{item.medal_name} Lv.{item.level}</small><b>+ 加入</b>
                    </button>
                  ))}
            </div>
          )}
          <div className="candidate-pick-head"><b>关注草稿 ({draft.length})</b><small>完成配置时加入关注列表；未添加也可先启动空计划</small></div>
          <div className="onboarding-draft-list">
            {draft.length ? draft.map((item) => (
              <div key={item.room} className="onboarding-draft-item">
                <span className="grow"><b>{item.name}</b><small>房间 {item.room} · UID {item.uid}</small></span>
                <button type="button" className="btn ghost sm" onClick={() => setDraft(draft.filter((entry) => entry.room !== item.room))}>移除</button>
              </div>
            )) : <div className="studio-muted-note">尚未选择主播。你可以先只开启账号计划，稍后再添加主播。</div>}
          </div>
        </div>
      )}
      {step === 3 && (
        <div>
          <Receipt pairs={[
            ["当前账号", accountName || accountId],
            ["关注主播", draft.length ? `${draft.map((item) => item.name).join("、")}（共 ${draft.length} 位）` : "暂不添加"],
            ["直播计划", studioModeLabel(mode)],
            ["公开发言", mode === "interact" ? "允许按需发送日常短句并点亮粉丝牌" : "不发送"],
            ["每日签到", daily ? "开启登录、观看、分享（不投币）" : "关闭"],
            ["自动点赞 / 投币", "均关闭"],
          ]} />
          <div className="studio-switch-row">
            <div><b>保存后立即启动</b><small>{startNow ? "按上方范围开始后台计划。" : "仅保存配置，保持当前运行状态。"}</small></div>
            <Switch label="保存后立即启动" checked={startNow} onChange={setStartNow} />
          </div>
          <div className="studio-inline-note">关闭窗口后程序会留在系统托盘按此计划运行。随时可在顶部「计划」或设置中暂停本号全部自动任务。</div>
        </div>
      )}
      {error && <div className="field-error" role="alert">{error}</div>}
    </Modal>
  );
}

function ActivityPanel({ viewId, accounts = [], initialFilters = {}, onBack, onOpenRoom }) {
  const [accountFilter, setAccountFilter] = useState(initialFilters.accountId || viewId || "all");
  const [roomFilter, setRoomFilter] = useState(initialFilters.room ? String(initialFilters.room) : "");
  const [dayFilter, setDayFilter] = useState(initialFilters.day || "");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const seq = useRef(0);

  useEffect(() => { setAccountFilter(initialFilters.accountId || viewId || "all"); }, [viewId]);
  useEffect(() => {
    if (initialFilters.room) setRoomFilter(String(initialFilters.room));
    if (initialFilters.day) setDayFilter(initialFilters.day);
  }, [initialFilters.room, initialFilters.day]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const currentSeq = ++seq.current;
      setLoading(true); setError("");
      const targets = accountFilter && accountFilter !== "all"
        ? [accountFilter]
        : (accounts.length ? accounts.map((item) => item.id) : [viewId].filter(Boolean));
      if (!targets.length) { setEvents([]); setLoading(false); return; }
      try {
        const filters = { room: roomFilter.trim(), day: dayFilter, source: sourceFilter, status: statusFilter };
        const results = await Promise.all(targets.map((id) => call("activity_log", filters, id)));
        if (cancelled || currentSeq !== seq.current) return;
        const failed = results.find((item) => item && item.ok === false);
        if (failed) { setError(failed.error || "运行记录读取失败"); setEvents([]); return; }
        const merged = results.flatMap((result, index) => (result.events || []).map((item) => ({
          ...item, account_id: item.account_id || targets[index],
        })));
        merged.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        setEvents(merged.slice(0, 160));
      } catch { if (!cancelled) setError("暂时无法读取运行记录"); }
      finally { if (!cancelled && currentSeq === seq.current) setLoading(false); }
    }, 220);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [accountFilter, roomFilter, dayFilter, sourceFilter, statusFilter, accounts, viewId]);

  const statusMeta = {
    confirmed: { label: "已确认", cls: "live" },
    waiting: { label: "待确认", cls: "" },
    failed: { label: "未完成", cls: "warn" },
  };
  return (
    <div className="activity-panel">
      <div className="activity-head">
        <div><h2 className="sr-only">运行记录</h2><p>本地记录区分「已提交待确认」与「平台已确认」，不会把提交等同于到账。</p></div>
        {onBack && <button type="button" className="btn sm" onClick={onBack}>返回</button>}
      </div>
      <div className="activity-filters">
        <label>账号<select className="input" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
          <option value="all">全部账号</option>
          {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          {accountFilter !== "all" && !accounts.some((item) => item.id === accountFilter) && <option value={accountFilter}>当前账号</option>}
        </select></label>
        <label>房间号<input className="input" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)} placeholder="全部房间" inputMode="numeric" /></label>
        <label>日期<input type="date" className="input" value={dayFilter} onChange={(e) => setDayFilter(e.target.value)} /></label>
        <label>来源<select className="input" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
          <option value="all">全部来源</option><option value="auto">自动</option><option value="manual">手动</option>
        </select></label>
        <label>结果<select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">全部结果</option><option value="attention">需关注</option><option value="waiting">待确认</option><option value="confirmed">已确认</option>
        </select></label>
      </div>
      {error && <div className="banner" role="alert"><Icon name="alert" size={14} /><span>{error}</span></div>}
      {loading ? <div className="empty card"><Icon name="refresh" size={20} className="spin" /><span>正在整理本地记录…</span></div>
        : events.length ? (
          <div className="activity-list card">
            {events.map((item) => {
              const meta = statusMeta[item.status] || { label: item.attention ? "需关注" : "记录", cls: item.attention ? "warn" : "muted" };
              const accName = accountNameOf(accounts, item.account_id);
              return (
                <article key={`${item.account_id}-${item.id}`} className={`activity-row ${item.attention ? "attention" : ""}`}>
                  <div className="activity-time"><time>{absoluteTime(item.ts)}</time><span>{item.source === "manual" ? "手动" : "自动"} · {accName}</span></div>
                  <div className="activity-body">
                    <div className="activity-title-row"><strong>{item.title}</strong>{item.count > 1 && <span className="mini-tag">合并 {item.count} 次</span>}<span className={`pill ${item.attention ? "warn" : meta.cls}`}>{item.attention ? "需关注" : meta.label}</span></div>
                    {item.detail && <p>{item.detail}</p>}
                    <div className="activity-meta-row">
                      <span>{item.room ? `房间 ${item.room}${item.name ? ` · ${item.name}` : ""}` : "账号级记录"}</span>
                      {item.room && onOpenRoom && <button type="button" className="link-btn" onClick={() => onOpenRoom(item.room, item.account_id)}>查看房间 →</button>}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : <div className="empty card"><Icon name="list" size={24} /><strong>没有符合条件的运行记录</strong><span>调整筛选条件，或等待后台产生第一条运行记录。</span></div>}
    </div>
  );
}

Object.assign(window, {
  BrandMarkButton, StudioHeader, AccountPlanModal, CoinPreviewModal, DailyPreviewModal,
  RoomTaskPreviewModal, AutoCoinAuthModal, OnboardingModal, ActivityPanel, studioModeLabel, Receipt,
});
