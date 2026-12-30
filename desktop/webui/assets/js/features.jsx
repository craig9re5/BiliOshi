/* Account plans, action previews, setup and activity history. */

const { useState, useEffect, useRef, useCallback } = React;
const { Icon, Modal, Switch, call } = window;

const PLAN_MODES = [
  { key: "notify", label: "仅开播提醒", desc: "检测开播并推送提醒，不进入直播间、不发弹幕。", icon: "bell" },
  { key: "watch", label: "自动观看", desc: "开播后看播积累亲密度，不发弹幕、不佩戴牌子或点赞。", icon: "monitor" },
  { key: "interact", label: "观看与互动", desc: "看播并按需发送日常弹幕点亮粉丝牌；直播点赞仍需手动确认。", icon: "chat" },
];

const planModeLabel = (mode) => (PLAN_MODES.find((m) => m.key === mode) || PLAN_MODES[0]).label;
const ROOM_SCOPE_OPTIONS = [
  { key: "account", label: "按账号计划" },
  { key: "notify", label: "只提醒" },
  { key: "watch", label: "只看播" },
];
const roomScopeLabel = (mode) => (ROOM_SCOPE_OPTIONS.find((item) => item.key === mode) || ROOM_SCOPE_OPTIONS[0]).label;

function ScopeSegment({ value, onChange, disabled = false, ariaLabel = "房间运行范围" }) {
  return (
    <div className="scope-segment" role="group" aria-label={ariaLabel}>
      {ROOM_SCOPE_OPTIONS.map((item) => (
        <button type="button" key={item.key} aria-pressed={value === item.key}
          className={value === item.key ? "active" : ""} disabled={disabled}
          onClick={() => onChange(item.key)}>{item.label}</button>
      ))}
    </div>
  );
}

function Receipt({ pairs }) {
  return (
    <div className="workflow-receipt">
      {pairs.map(([label, value], index) => (
        <div className="workflow-receipt-row" key={index}><span>{label}</span><b>{value}</b></div>
      ))}
    </div>
  );
}

function ModeOptions({ value, onChange, disabled = false }) {
  return (
    <div className="plan-option-list" role="radiogroup" aria-label="直播运行范围">
      {PLAN_MODES.map((item) => (
        <button type="button" key={item.key} role="radio" aria-checked={value === item.key}
          className={`plan-option ${value === item.key ? "chosen" : ""}`} disabled={disabled}
          onClick={() => onChange(item.key)}>
          <span className="plan-option-icon"><Icon name={item.icon} size={16} /></span>
          <span className="grow"><b>{item.label}</b><small>{item.desc}</small></span>
          {value === item.key && <Icon name="check" size={15} />}
        </button>
      ))}
    </div>
  );
}

function AccountPlanModal({ account, onClose, onRefresh, onOpenOnboarding, toast }) {
  const initialMode = PLAN_MODES.some((m) => m.key === account?.plan?.mode) ? account.plan.mode : "notify";
  const [mode, setMode] = useState(initialMode);
  const [daily, setDaily] = useState(account?.plan?.auto_daily_exp ?? account?.auto_daily_exp ?? true);
  const [runChoice, setRunChoice] = useState("keep");
  const [confirmed, setConfirmed] = useState(false);
  const [paused, setPaused] = useState(Boolean(account?.paused));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = Boolean(account?.running || account?.engine_active);
  const busyRef = useRef(false);

  const applyPlan = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError("");
    try {
      const result = await call("apply_account_plan", {
        mode, auto_daily_exp: daily,
        start_now: runChoice === "keep" ? null : runChoice === "start",
        confirm_interactions: confirmed,
      }, account.id);
      if (!result?.ok) {
        setError(result?.error || "计划未保存，请重试。");
        if (result?.saved) await onRefresh();
        return;
      }
      toast?.(result.message || "已保存运行计划");
      await onRefresh();
      onClose();
    } catch {
      setError("无法保存运行计划，请稍后重试。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const togglePause = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError("");
    try {
      const result = await call("set_account_paused", account.id, !paused);
      if (result?.ok === false) { setError(result?.error || "暂停状态修改失败"); return; }
      setPaused(!paused);
      await onRefresh();
    } catch { setError("无法确认暂停状态，请刷新账号计划。"); }
    finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal title={`账号计划 · ${account?.name || ""}`}
      desc="直播监控、每日签到与自动投币分别控制。切换查看账号不会改变这里或后台的运行状态。"
      wide className="workflow-modal" busy={busy} onClose={onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="btn primary" disabled={busy || (mode === "interact" && !confirmed)} onClick={applyPlan}>
          {busy ? "正在应用…" : "保存并应用"}
        </button>
      </>}>
      <ModeOptions value={mode} onChange={setMode} disabled={busy} />
      {mode === "interact" && (
        <label className="workflow-confirm-check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} />
          <span>我确认允许向此账号关注的直播间发送日常短句弹幕并佩戴粉丝牌。
            <small>文案示例：「晚上好」「加油」「打卡」。直播点赞不会因此自动开启。</small>
          </span>
        </label>
      )}
      <div className="workflow-setting-card">
        <div className="workflow-switch-row">
          <div className="grow"><b>每日签到</b><small>自动完成登录、观看与分享经验；自动投币沿用下方现有授权。</small></div>
          <Switch label="每日签到" checked={daily} disabled={busy} onChange={setDaily} />
        </div>
        <div className="workflow-switch-row">
          <div className="grow"><b>保存后的运行状态</b><small>默认保持现状，仅修改任务范围不会误停正在运行的账号。</small></div>
          <div className="scope-segment compact" role="group" aria-label="保存后的运行状态">
            {[["keep", "保持现状"], ["start", "立即启动"], ["stop", "停止运行"]].map(([key, label]) => (
              <button type="button" key={key} aria-pressed={runChoice === key}
                className={runChoice === key ? "active" : ""} disabled={busy}
                onClick={() => setRunChoice(key)}>{label}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="workflow-inline-note">
        当前自动投币：{account?.do_coin && daily ? `已授权每日最多 ${account.coin_target} 枚` : "已关闭"}（可在「设置 → 账号设置」单独授权或调低）。
      </div>
      <div className="workflow-pause-bar">
        <span className="grow">
          {paused ? "本账号自动任务已暂停。" : running ? "此账号直播监控正在运行。" : "此账号直播监控当前未运行。"}
          暂停时本号签到也一并暂停。
        </span>
        <button type="button" className="btn sm" onClick={togglePause} disabled={busy}>
          {paused ? "恢复本号自动任务" : "暂停本号自动任务"}
        </button>
      </div>
      <div className="workflow-link-row">
        <button type="button" className="link-btn" disabled={busy}
          onClick={() => onOpenOnboarding?.(account.id, { mode, auto_daily_exp: daily })}>打开首次配置向导 ›</button>
        <span className="workflow-hint">四步核对边界、范围、主播与启动</span>
      </div>
      {error && <div className="field-error" role="alert">{error}</div>}
    </Modal>
  );
}

function WatchCheckModal({ room, accountName, onClose, onActivity }) {
  const check = room?.updating ? null : room?.watch_diagnosis;
  const formatTime = (at) => new Date(at * 1000).toTimeString().slice(0, 8);
  return (
    <Modal title="看播进度核对" className="workflow-modal watch-check" onClose={onClose}
      desc={room ? `${accountName || "当前账号"} · ${room.name} · 房间 ${room.room}` : "当前账号已无该直播间的记录。"}
      actions={<>
        {room && <button type="button" className="btn" onClick={onActivity}>查看运行记录</button>}
        <button type="button" className="btn primary" onClick={onClose}>关闭</button>
      </>}>
      {check ? <>
        <div className="watch-check-result" role="status">
          <strong className={check.tone === "attention" ? "warn" : ""}>{check.title}</strong>
          <p>{check.advice}</p>
        </div>
        <dl className="workflow-receipt">
          {check.facts.map(({ label, value, at }) => (
            <div key={label} className="workflow-receipt-row tnum">
              <dt>{label}</dt><dd>{value}</dd>
              <dd>{at > 0 && <time title={window.absoluteTime(at)}>{formatTime(at)}</time>}</dd>
            </div>
          ))}
        </dl>
        <div className="workflow-inline-note">只读查看，随监控更新。各项时间可能不同，心跳成功不代表亲密度已到账。</div>
      </> : room && <p role="status">等待监控提供核对数据。</p>}
    </Modal>
  );
}

function RoomTaskPreviewModal({ roomId, taskType = "all", accountId, accountName, onClose, onOpenSafety, onRefresh, toast }) {
  const [preview, setPreview] = useState(null);
  const [chosen, setChosen] = useState({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const [scopeBusy, setScopeBusy] = useState(false);
  const genRef = useRef(0);
  const busyRef = useRef(false);

  const loadPreview = useCallback(async () => {
    const gen = ++genRef.current;
    setLoading(true); setError(""); setInvalidated(false);
    try {
      const result = await call("preview_room_tasks", roomId, taskType, accountId);
      if (gen !== genRef.current) return;
      if (!result?.ok) { setPreview(null); setError(result?.error || "暂时无法生成补做预览"); return; }
      setPreview(result);
      setChosen(Object.fromEntries((result.actions || []).map((item) => [item.key, Boolean(item.allowed && item.checked)])));
    } catch {
      if (gen === genRef.current) { setPreview(null); setError("无法连接后台预览服务，未执行任何操作。"); }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [roomId, taskType, accountId]);

  useEffect(() => { loadPreview(); return () => { genRef.current += 1; }; }, [loadPreview]);

  const runBusy = async (fn) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError("");
    try { await fn(); }
    catch { setError("操作未完成，请核对状态后重新预览，勿重复提交。"); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const confirm = () => runBusy(async () => {
    if (!preview?.token || invalidated || scopeBusy || loading) return;
    const options = { revive: Boolean(chosen.revive), danmaku: Boolean(chosen.danmaku), like: Boolean(chosen.like) };
    if (!options.revive && !options.danmaku && !options.like) return;
    setInvalidated(true);
    const result = await call("confirm_room_tasks", preview.token, options, accountId);
    if (result?.needs_preview) {
      setPreview((current) => current ? { ...current, token: null } : current);
      setChosen({ revive: false, danmaku: false, like: false });
      setError(result.error || "预览已失效，请重新预览后再确认。");
      return;
    }
    if (!result?.ok) { setError(result?.error || "补做未完成，请核对后重试。"); return; }
    toast?.(result.message || "所选互动已确认执行");
    await onRefresh();
    onClose();
  });

  const changeScope = (mode) => {
    if (scopeBusy || mode === preview?.room_watch_mode) return;
    setScopeBusy(true); setError("");
    call("set_member_watch_mode", roomId, mode, accountId)
      .then(async (result) => {
        if (result?.ok === false) { setError(result?.error || "范围修改失败"); return; }
        toast?.(result.message || "已更新房间范围");
        await onRefresh();
        await loadPreview();
      })
      .catch(() => setError("范围修改失败，请重试"))
      .finally(() => setScopeBusy(false));
  };

  const kind = preview?.blocked_kind || "";
  const watchOnly = preview && (preview.room_watch_mode === "watch" || preview.room_watch_mode === "notify");
  const selectedCount = (chosen.revive ? 1 : 0) + (chosen.danmaku ? 1 : 0) + (chosen.like ? 1 : 0);
  const locked = Boolean(kind) || invalidated || scopeBusy || loading;

  let mainAction = null;
  if (scopeBusy || loading) {
    mainAction = <button type="button" className="btn primary" disabled>正在生成预览…</button>;
  } else if (!preview) {
    mainAction = <button type="button" className="btn primary" disabled={busy} onClick={loadPreview}>重试预览</button>;
  } else if (invalidated) {
    mainAction = <button type="button" className="btn primary" disabled={busy || loading} onClick={loadPreview}>重新预览</button>;
  } else if (kind === "safety") {
    mainAction = <button type="button" className="btn primary" disabled={busy} onClick={() => onOpenSafety(accountId, roomId)}>查看原因与恢复</button>;
  } else if (kind === "inactive") {
    mainAction = (
      <button type="button" className="btn primary" disabled={busy || loading} onClick={() => runBusy(async () => {
        const res = await call("set_account_running", accountId, true);
        if (res?.ok === false) { setError(res?.error || "开启监控失败"); return; }
        await onRefresh();
        await loadPreview();
      })}>{busy ? "正在处理…" : "开启此账号直播监控"}</button>
    );
  } else if (kind === "paused") {
    mainAction = (
      <button type="button" className="btn primary" disabled={busy || loading} onClick={() => runBusy(async () => {
        const res = await call("set_account_paused", accountId, false);
        if (res?.ok === false) { setError(res?.error || "恢复失败"); return; }
        await onRefresh();
        await loadPreview();
      })}>恢复本账号自动任务</button>
    );
  } else if (kind === "offline" || kind === "other") {
    mainAction = <button type="button" className="btn primary" disabled={busy || loading} onClick={loadPreview}>{kind === "offline" ? "刷新直播状态" : "重新检查进度"}</button>;
  } else if (watchOnly) {
    mainAction = <button type="button" className="btn primary" disabled={busy} onClick={() => { toast?.("已按房间范围限制公开互动"); onClose(); }}>{preview.room_watch_mode === "notify" ? "保持只提醒" : "继续看播"}</button>;
  } else {
    mainAction = (
      <button type="button" className="btn primary" disabled={busy || loading || !preview.token || selectedCount === 0} onClick={confirm}>
        {busy ? "正在提交…" : "确认执行所选互动"}
      </button>
    );
  }

  return (
    <Modal title={`预览补做 · ${preview?.name || "直播间"}`}
      desc="先只读核对本次将执行的动作与文案，确认后才会写入。取消不会发送弹幕、点赞或扣费。"
      wide className="workflow-modal" busy={busy || scopeBusy} onClose={onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy || scopeBusy}>{locked ? "关闭" : "取消"}</button>
        {mainAction}
      </>}>
      <Receipt pairs={[
        ["执行账号", preview?.account_name || accountName || "当前账号"],
        ["直播间", `${preview?.name || ""} · 房间 ${preview?.room || roomId}`],
        ["当前状态", loading && !preview ? "读取中…" : kind === "inactive" ? "未监控" : preview?.live ? "直播中" : preview?.live_status == null ? "待更新" : "未开播"],
        ["观看进度", preview?.watch_text || "等待更新"],
      ]} />
      <div className="workflow-scope-block">
        <div className="workflow-scope-head">
          <span>房间范围</span>
          <small>只收窄权限，不会放大账号计划</small>
        </div>
        <ScopeSegment value={preview?.room_watch_mode || "account"} onChange={changeScope}
          disabled={busy || scopeBusy || loading || !preview} />
      </div>
      {preview?.blocked_reason && (
        <div className="notice" role="status"><Icon name="alert" size={14} /><span className="notice-body">{preview.blocked_reason}</span></div>
      )}
      {watchOnly && !preview?.blocked_reason && (
        <div className="notice neutral" role="status">
          <Icon name="info" size={14} />
          <span className="notice-body">此主播设为「{roomScopeLabel(preview.room_watch_mode)}」，公开互动已锁定。可在上方切回「按账号计划」后重新预览。</span>
        </div>
      )}
      {preview && (
        <div className="workflow-check-list">
          {(preview.actions || []).map((item) => (
            <label key={item.key} className={`workflow-check-row ${chosen[item.key] ? "checked" : ""} ${!item.allowed || locked ? "disabled" : ""}`}>
              <input type="checkbox" checked={Boolean(chosen[item.key])}
                disabled={!item.allowed || locked || busy}
                onChange={(e) => setChosen((cur) => ({ ...cur, [item.key]: e.target.checked }))} />
              <span className="grow">
                <b>{item.label}</b>
                <small>{item.allowed && !locked ? item.detail : (item.reason || item.detail)}</small>
              </span>
            </label>
          ))}
        </div>
      )}
      {preview?.auto_wear && !locked && (
        <div className="workflow-inline-note">发弹幕前将按账号设置佩戴该主播的粉丝牌。</div>
      )}
      {Array.isArray(preview?.message_preview) && preview.message_preview.length > 0 && (
        <div className="workflow-inline-note">弹幕文案示例：{preview.message_preview.slice(0, 4).map((m) => `「${m}」`).join("、")}（随机短句）</div>
      )}
      {error && <div className="field-error" role="alert">{error}</div>}
      {preview && (
        <div className="workflow-link-row">
          <button type="button" className="link-btn" disabled={busy || loading || scopeBusy} onClick={loadPreview}>仅核对进度（重新预览）</button>
          <span className="workflow-hint">已选 {selectedCount} 项 · 确认仅本次有效</span>
        </div>
      )}
    </Modal>
  );
}

function DailyPreviewModal({ onlyTask = null, accountId, accountName, onClose, onOpenCoin, onRefresh, toast }) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalidated, setInvalidated] = useState(false);
  const genRef = useRef(0);
  const busyRef = useRef(false);
  const onOpenCoinRef = useRef(onOpenCoin);
  onOpenCoinRef.current = onOpenCoin;

  const load = useCallback(async () => {
    const gen = ++genRef.current;
    setLoading(true); setError(""); setInvalidated(false);
    try {
      const result = await call("preview_daily", onlyTask, accountId);
      if (gen !== genRef.current) return;
      if (result?.use_coin_preview) { onOpenCoinRef.current?.(); return; }
      if (!result?.ok) { setPreview(null); setError(result?.error || "暂时无法生成签到预览"); return; }
      setPreview(result);
    } catch {
      if (gen === genRef.current) { setPreview(null); setError("无法读取签到预览，未执行任何操作。"); }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [onlyTask, accountId]);

  useEffect(() => { load(); return () => { genRef.current += 1; }; }, [load]);

  const confirm = async () => {
    if (busyRef.current || !preview?.token || invalidated) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      setInvalidated(true);
      const result = await call("confirm_daily_preview", preview.token, accountId);
      if (result?.needs_preview) {
        setPreview((p) => (p ? { ...p, token: null } : p));
        setError(result.error || "预览已失效，请重新预览。");
        return;
      }
      if (!result?.ok) { setError(result?.error || "签到未完成，请稍后核对进度。"); return; }
      toast?.(result.message || "签到已完成");
      await onRefresh();
      onClose();
    } catch {
      setError("网络请求异常，请刷新进度核对后再决定是否重试，切勿盲目重试。");
    } finally {
      busyRef.current = false; setBusy(false);
    }
  };

  const runRefresh = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const result = await call("refresh_daily", accountId);
      if (!result?.ok) { setError(result?.error || "核对进度失败，请稍后重试。"); return; }
      await onRefresh(); await load();
    } catch { setError("暂时无法核对签到进度。"); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const summary = preview?.summary || {};
  const done = Boolean(preview?.nothing_to_do);
  const blocked = Boolean(preview?.blocked_reason);
  const scopeLabel = onlyTask === "watch" ? "仅补做观看视频（+5 经验）"
    : onlyTask === "share" ? "仅补做分享视频（+5 经验）" : "每日登录、观看与分享（最多 +15 经验）";

  let actionsNode;
  if (done) {
    actionsNode = <button type="button" className="btn" onClick={onClose} disabled={busy}>关闭</button>;
  } else if (blocked && !invalidated) {
    actionsNode = <>
      <button type="button" className="btn" onClick={onClose} disabled={busy}>关闭</button>
      <button type="button" className="btn primary" disabled={busy || loading} onClick={runRefresh}>刷新并核对进度</button>
    </>;
  } else {
    actionsNode = <>
      <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
      {invalidated || (!loading && !preview) ? (
        <button type="button" className="btn primary" disabled={busy || loading} onClick={load}>重新预览</button>
      ) : (
        <button type="button" className="btn primary" disabled={busy || loading || !preview?.token} onClick={confirm}>
          {busy ? "正在执行…" : "确认执行本次签到"}
        </button>
      )}
    </>;
  }

  return (
    <Modal title="预览每日签到" desc="本次只执行下方核对过的基础经验任务，绝不包含投币，也不修改自动计划。"
      wide className="workflow-modal" busy={busy} onClose={onClose} actions={actionsNode}>
      <Receipt pairs={[
        ["执行账号", preview?.account_name || accountName || "当前账号"],
        ["本次内容", done ? "基础任务已完成" : blocked ? "等待进度核对" : scopeLabel],
        ["签到计划", `${summary.plan_progress ?? "—"} / ${summary.plan_target_exp ?? "—"} 计划经验`],
        ["平台实际", `${summary.earned_exp ?? "—"} / ${summary.platform_limit || 65} 经验`],
        ["本次投币", "0 枚（投币需在投币预览中单独授权）"],
      ]} />
      {loading && !preview && <div className="workflow-loading"><Icon name="refresh" size={14} className="spin" />正在只读核对今日任务与到账状态…</div>}
      {preview?.will_watch || preview?.will_share ? (
        <div className="workflow-candidate-box">
          <div className="workflow-candidate-head"><b>本次候选视频</b><span>执行时仅使用下方候选</span></div>
          {(preview.candidates || []).map((video) => (
            <div className="workflow-candidate-static" key={video.aid}>
              <span className="grow">{video.title}</span>
              <small>{video.author || "UP 主"} · {video.source === "oshi" ? "关注主播" : "热门"}</small>
            </div>
          ))}
        </div>
      ) : null}
      {done && <div className="notice neutral" role="status"><Icon name="check" size={14} /><span className="notice-body">所选任务今日已完成，本次不会提交任何写操作。</span></div>}
      {blocked && <div className="notice" role="status"><Icon name="alert" size={14} /><span className="notice-body">{preview.blocked_reason}</span></div>}
      {error && <div className="field-error" role="alert">{error}</div>}
    </Modal>
  );
}

function CoinPreviewModal({ accountId, accountName, onClose, onRefresh, toast }) {
  const [quantity, setQuantity] = useState(1);
  const [withLike, setWithLike] = useState(false);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitted, setSubmitted] = useState(null);
  const genRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(async (q, like) => {
    const gen = ++genRef.current;
    setLoading(true); setError(""); setNotice("");
    try {
      const result = await call("preview_coin", q, like, accountId);
      if (gen !== genRef.current) return;
      if (!result?.ok) { setPreview(null); setSelected([]); setError(result?.error || "暂时无法生成投币预览"); return; }
      setPreview(result);
      setSelected((result.candidates || []).slice(0, result.quantity).map((item) => item.aid));
    } catch {
      if (gen === genRef.current) { setPreview(null); setError("无法连接投币预览服务，未执行任何操作。"); }
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [accountId]);

  useEffect(() => { if (!submitted) load(quantity, withLike); }, [quantity, withLike, load, submitted]);

  const toggleCandidate = (aid) => {
    if (submitted || !preview) return;
    if (selected.includes(aid)) { setNotice(""); setSelected(selected.filter((id) => id !== aid)); return; }
    if (selected.length >= preview.quantity) {
      setNotice(`本次有效上限为 ${preview.quantity} 枚，请先取消一条已选视频再更换。`);
      return;
    }
    setNotice("");
    setSelected([...selected, aid]);
  };

  const confirm = async () => {
    if (busyRef.current || submitted || !preview?.token || loading) return;
    if (preview.requested_quantity !== quantity || preview.with_like !== withLike) {
      setError("投币条件尚未完成预览，请稍候或重新预览。"); return;
    }
    if (selected.length !== preview.quantity) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const result = await call("confirm_coin_preview", preview.token, selected, preview.quantity, accountId);
      if (!result?.ok) {
        setPreview(null); setSelected([]);
        setError(result?.error || "投币结果未确认，请先核对平台记录。");
        return;
      }
      setSubmitted(result);
      toast?.("投币已提交，待平台核对到账");
    } catch {
      setSubmitted({ message: "未收到提交结果" });
    } finally {
      busyRef.current = false; setBusy(false);
    }
  };

  const lockedControls = busy || Boolean(submitted);
  return (
    <Modal title="预览视频投币" desc="硬币是真实资产。投币独立于每日签到，每次数量、候选与点赞选项都需重新核对。"
      wide className="workflow-modal" busy={busy} onClose={onClose} actions={<>
        {submitted ? (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>稍后核对</button>
            <button type="button" className="btn primary" disabled={busy} onClick={async () => {
              if (busyRef.current) return;
              busyRef.current = true; setBusy(true);
              try {
                const result = await call("refresh_daily", accountId);
                if (!result?.ok) { setError(result?.error || "平台进度暂时不可用。"); return; }
                await onRefresh(); onClose();
              } catch { setError("核对失败，请稍后重试。"); }
              finally { busyRef.current = false; setBusy(false); }
            }}>刷新并核对到账</button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={busy}>{error ? "关闭" : "取消（不扣币）"}</button>
            {!preview && !loading ? (
              <button type="button" className="btn primary" disabled={busy} onClick={() => load(quantity, withLike)}>重新预览</button>
            ) : (
              <button type="button" className="btn primary"
                disabled={busy || loading || !preview?.token || selected.length !== preview.quantity}
                onClick={confirm}>
                {busy ? "正在提交…" : loading ? "正在预览…" : `确认投 ${preview?.quantity ?? quantity} 枚`}
              </button>
            )}
          </>
        )}
      </>}>
      <div className="workflow-coin-controls">
        <div className="workflow-coin-control-group" role="group" aria-label="本次投币数量">
          <span>本次数量</span>
          <div className="scope-segment compact">
            {[1, 2, 3, 4, 5].map((n) => (
              <button type="button" key={n} disabled={lockedControls}
                aria-pressed={quantity === n} className={quantity === n ? "active" : ""}
                onClick={() => setQuantity(n)}>{n} 枚</button>
            ))}
          </div>
        </div>
        <label className="workflow-inline-check">
          <input type="checkbox" checked={withLike} disabled={lockedControls}
            onChange={(e) => setWithLike(e.target.checked)} />同时点赞
        </label>
      </div>
      {preview && (
        <Receipt pairs={[
          ["执行账号", `${preview.account_name || accountName}（仅此账号）`],
          ["硬币余额", `${preview.balance} 枚`],
          ["今日已投", `${preview.coins_count} / 5 枚（剩余平台额度 ${preview.remaining_platform ?? Math.max(0, 5 - preview.coins_count)} 枚）`],
          ["本次有效上限", preview.quantity !== preview.requested_quantity
            ? `请求 ${preview.requested_quantity} 枚 → 实际可投 ${preview.quantity} 枚`
            : `${preview.quantity} 枚（预计 +${preview.quantity * 10} 经验）`],
        ]} />
      )}
      {loading && <div className="workflow-loading"><Icon name="refresh" size={14} className="spin" />正在按当前数量与点赞选项重新核对候选…</div>}
      {preview && !submitted && (
        <>
          <div className="workflow-candidate-head">
            <b>选择投币视频</b>
            <span>已选 {selected.length} / {preview.quantity} · 不自动替换候选</span>
          </div>
          <div className="workflow-candidate-list">
            {(preview.candidates || []).map((video) => {
              const checked = selected.includes(video.aid);
              return (
                <label key={video.aid} className={`workflow-candidate ${checked ? "checked" : ""}`}>
                  <input type="checkbox" checked={checked} disabled={lockedControls}
                    onChange={() => toggleCandidate(video.aid)} />
                  <span className="grow"><b>{video.title}</b><small>{video.author || "未知 UP 主"} · {video.source === "oshi" ? "关注/粉丝牌主播" : "热门候选"}</small></span>
                </label>
              );
            })}
          </div>
        </>
      )}
      {notice && <div className="workflow-inline-warn">{notice}</div>}
      {error && <div className="field-error" role="alert">{error}</div>}
      {submitted && (
        <div className="notice neutral" role="status">
          <Icon name="check" size={14} />
          <span className="notice-body"><b>{submitted.ok ? "已提交，尚未确认扣币与到账" : "提交结果未知，请先核对"}</b><small>{submitted.message}。请稍后核对平台经验，不要重复提交。</small></span>
        </div>
      )}
    </Modal>
  );
}

function AutoCoinAuthModal({ preview, onClose, onConfirm, busy }) {
  return (
    <Modal title="确认自动投币授权" desc="自动投币会在后台消耗真实硬币。授权只绑定当前账号与本次核对的额度。"
      wide className="workflow-modal" busy={busy} onClose={onClose} actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className="btn primary" disabled={busy || !preview?.token} onClick={onConfirm}>
          {busy ? "正在保存…" : `授权每日最多 ${preview?.new_max ?? 0} 枚`}
        </button>
      </>}>
      <Receipt pairs={[
        ["授权账号", `${preview?.account_name || "当前账号"}`],
        ["每日自动投币上限", `${preview?.old_max ?? 0} 枚 → ${preview?.new_max ?? 0} 枚`],
        ["选币偏好", preview?.prefer_medals ? "优先关注主播与粉丝牌主播" : "按平台候选选择"],
        ["同时点赞", preview?.coin_with_like ? "开启（投币时同时点赞）" : "关闭（只投币）"],
      ]} />
      <div className="notice"><Icon name="info" size={14} /><span className="notice-body">今日已投数量计入上限。若余额不足或候选不可用，当次会跳过或部分执行，不会突破此授权额度。调低或关闭额度无需此授权。</span></div>
    </Modal>
  );
}

function OnboardingModal({ accountId, accountName, initialMode = "notify", initialDaily = false, initialMembers = [], onClose, onRefresh, toast }) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState(PLAN_MODES.some((m) => m.key === initialMode) ? initialMode : "notify");
  const [daily, setDaily] = useState(Boolean(initialDaily));
  const [confirmed, setConfirmed] = useState(false);
  const [startNow, setStartNow] = useState(true);
  const existing = new Set(initialMembers.map((item) => Number(item.room)));
  const [draft, setDraft] = useState(() => {
    const map = new Map();
    for (const item of initialMembers || []) {
      const room = Number(item?.room);
      const uid = Number(item?.uid);
      if (room > 0 && uid > 0 && item?.name) map.set(room, { name: item.name, room, uid });
    }
    return Array.from(map.values());
  });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState([]);
  const [medals, setMedals] = useState({ open: false, loading: false, items: [], error: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const steps = ["边界", "范围与签到", "关注主播", "核对启动"];

  const addDraft = (member) => {
    const room = Number(member?.room || member?.room_id);
    const uid = Number(member?.uid);
    const name = String(member?.name || "").trim();
    if (!room || !uid || !name) { setError("该主播资料不完整，无法加入草稿。"); return; }
    if (draft.some((item) => item.room === room || item.name === name)) { setError(`「${name}」已在草稿中。`); return; }
    setError("");
    setDraft((current) => [...current, { name, uid, room }]);
    setMatches([]); setQuery("");
  };

  const searchAnchor = async () => {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true); setError(""); setMatches([]);
    try {
      const result = await call("resolve_member", term, accountId);
      if (!result?.ok) { setError(result?.error || "没有找到对应主播"); return; }
      if (result.member) addDraft(result.member);
      else if (result.candidates?.length) setMatches(result.candidates);
      else setError("没有找到对应主播。");
    } catch { setError("查找失败，请检查网络后重试"); }
    finally { setSearching(false); }
  };

  const toggleMedals = async () => {
    const nextOpen = !medals.open;
    setMedals((m) => ({ ...m, open: nextOpen }));
    if (!nextOpen || medals.items.length || medals.loading) return;
    setMedals((m) => ({ ...m, loading: true }));
    try {
      const result = await call("medals", accountId);
      setMedals({ open: true, loading: false, items: result?.medals || [], error: result?.ok === false ? result?.error : "" });
    } catch { setMedals({ open: true, loading: false, items: [], error: "读取粉丝牌失败" }); }
  };

  const cancel = async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await call("skip_onboarding", accountId); } catch {}
    finally { busyRef.current = false; setBusy(false); onClose(); }
  };

  const next = async () => {
    setError("");
    if (step === 1 && mode === "interact" && !confirmed) { setError("请勾选确认公开弹幕授权后再继续。"); return; }
    if (step < 3) { setStep(step + 1); return; }
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const result = await call("complete_onboarding", {
        mode, auto_daily_exp: daily, start_now: startNow, confirm_interactions: confirmed, members: draft,
      }, accountId);
      if (!result?.ok) { setError(result?.error || "保存失败，请核对后重试"); return; }
      toast?.(result.message || "首次配置已完成");
      await onRefresh();
      onClose();
    } catch { setError("保存请求失败，请稍后重试"); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const nextDisabled = busy || searching || (step === 1 && mode === "interact" && !confirmed);
  return (
    <Modal title={`首次配置 · ${accountName || "新账号"}`}
      desc={`第 ${step + 1} 步 / 共 4 步 · ${steps[step]}。本次修改在确认后生效，现有任务仍按原计划运行。`}
      wide className="workflow-modal" busy={busy} onClose={cancel} actions={<>
        <button type="button" className="btn ghost" onClick={cancel} disabled={busy}>稍后设置</button>
        {step > 0 && <button type="button" className="btn" onClick={() => { setError(""); setStep(step - 1); }} disabled={busy}>上一步</button>}
        <button type="button" className="btn primary" disabled={nextDisabled} onClick={next}>
          {busy ? "正在保存…" : step === 3 ? (startNow ? "确认并启动" : "确认保存") : "下一步"}
        </button>
      </>}>
      <div className="onboarding-steps" aria-label="首次配置进度">
        {steps.map((label, index) => (
          <div key={label} className={`onboarding-step ${index === step ? "active" : index < step ? "done" : ""}`}>
            <span className="num">{index < step ? "✓" : index + 1}</span><span>{label}</span>
          </div>
        ))}
      </div>
      {step === 0 && (
        <div className="workflow-onboard-intro">
          <p className="workflow-p">欢迎加入。新登录的账号默认只保留最克制的边界，后续每一步都由你明确确认后才会执行。</p>
          <Receipt pairs={[
            ["自动进入直播间", "默认关闭，需你在下一步选择"],
            ["弹幕 / 点亮牌子", "选择「观看与互动」并勾选授权后才会开启"],
            ["自动点赞 / 自动投币", "均保持关闭，需后续单独手动授权"],
            ["已有关注", "保留原关注与房间范围，可在此添加主播"],
          ]} />
        </div>
      )}
      {step === 1 && (
        <div>
          <ModeOptions value={mode} onChange={setMode} disabled={busy} />
          <div className="workflow-setting-card single">
            <div className="workflow-switch-row">
              <div className="grow"><b>每日签到</b><small>登录、观看与分享经验，最多 +15 经验，不包含投币。</small></div>
              <Switch label="开启每日签到" onChange={setDaily} checked={daily} disabled={busy} />
            </div>
          </div>
          {mode === "interact" && (
            <label className="workflow-confirm-check">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} />
              <span>我确认允许发送日常短句弹幕并佩戴粉丝牌。<small>未勾选时无法进入下一步。</small></span>
            </label>
          )}
        </div>
      )}
      {step === 2 && (
        <div>
          <form className="field-row workflow-tight-top" onSubmit={(e) => { e.preventDefault(); searchAnchor(); }}>
            <input className="input" value={query} onChange={(e) => { setQuery(e.target.value); setMatches([]); }}
              placeholder="输入主播昵称、房间号或链接" aria-label="查找主播加入草稿" disabled={busy || searching} />
            <button type="submit" className="btn" disabled={busy || searching || !query.trim()}>{searching ? "查找中…" : "查找加入"}</button>
            <button type="button" className="btn" onClick={toggleMedals} disabled={busy}>{medals.open ? "收起粉丝牌" : "从粉丝牌选"}</button>
          </form>
          {matches.length > 0 && (
            <div className="workflow-medal-box">
              <div className="workflow-inline-note">请选择要加入的主播</div>
              {matches.map((item) => (
                <button key={item.uid} type="button" className="workflow-medal-item"
                  disabled={!(item.room || item.room_id)} onClick={() => addDraft(item)}>
                  <span className="grow"><b>{item.name}</b><small>UID {item.uid} · {item.room || item.room_id || "未开通直播间"}</small></span>
                  <span className="link-btn">+ 加入</span>
                </button>
              ))}
            </div>
          )}
          {medals.open && (
            <div className="workflow-medal-box">
              {medals.loading ? <div className="workflow-inline-note">正在读取粉丝牌…</div>
                : medals.error ? <div className="field-error">{medals.error}</div>
                  : medals.items.map((item) => (
                    <button type="button" key={item.uid} className="workflow-medal-item" onClick={() => addDraft(item)}>
                      <span className="grow"><b>{item.name}</b><small>{item.medal_name} Lv.{item.level}</small></span>
                      <span className="link-btn">{draft.some((d) => Number(d.uid) === Number(item.uid)) ? "已加入" : "+ 加入"}</span>
                    </button>
                  ))}
            </div>
          )}
          <div className="workflow-candidate-head"><b>关注草稿（{draft.length}）</b><span>完成时写入此账号关注列表，不影响其他账号</span></div>
          <div className="workflow-draft-list">
            {draft.length ? draft.map((item) => (
              <div key={item.room} className="workflow-draft-item">
                <span className="grow"><b>{item.name}</b><small>房间 {item.room} · UID {item.uid}</small></span>
                <button type="button" className="btn ghost sm" disabled={busy || existing.has(item.room)}
                  onClick={() => setDraft(draft.filter((entry) => entry.room !== item.room))}>{existing.has(item.room) ? "已关注" : "移除"}</button>
              </div>
            )) : <div className="workflow-inline-note">尚未选择主播，也可以先保存账号计划，稍后在直播总览添加。</div>}
          </div>
        </div>
      )}
      {step === 3 && (
        <div>
          <Receipt pairs={[
            ["当前账号", accountName || accountId],
            ["关注主播", draft.length ? `${draft.map((d) => d.name).join("、")}（共 ${draft.length} 位）` : "暂不添加"],
            ["直播计划", planModeLabel(mode)],
            ["公开发言", mode === "interact" ? "允许日常短句弹幕与点亮粉丝牌" : "不发送弹幕或点亮"],
            ["每日签到", daily ? "开启登录、观看、分享（不投币）" : "关闭"],
            ["自动点赞 / 投币", "均关闭"],
          ]} />
          <div className="workflow-setting-card single">
            <div className="workflow-switch-row">
              <div className="grow"><b>保存后立即启动</b><small>{startNow ? "按上方范围开始后台计划。" : "仅保存配置，保持当前运行状态不变。"}</small></div>
              <Switch label="保存后立即启动" checked={startNow} onChange={setStartNow} disabled={busy} />
            </div>
          </div>
        </div>
      )}
      {error && <div className="field-error" role="alert">{error}</div>}
    </Modal>
  );
}

function ActivityPanel({ accounts = [], viewId, initialFilters = {}, onOpenRoom }) {
  const [accountFilter, setAccountFilter] = useState(initialFilters.accountId || "all");
  const [roomFilter, setRoomFilter] = useState(initialFilters.room ? String(initialFilters.room) : "");
  const [dayFilter, setDayFilter] = useState(initialFilters.day || "");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [partialWarn, setPartialWarn] = useState("");
  // Snapshot pushes replace the accounts array even when no account changed.
  const accountList = JSON.stringify(accounts.map(({ id, name }) => ({ id, name })));
  const [reload, setReload] = useState(0);

  useEffect(() => {
    setAccountFilter(initialFilters.accountId || "all");
    setRoomFilter(initialFilters.room ? String(initialFilters.room) : "");
    setDayFilter(initialFilters.day || "");
  }, [initialFilters]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const sources = JSON.parse(accountList);
      setLoading(true); setError(""); setPartialWarn("");
      const targets = accountFilter && accountFilter !== "all"
        ? [accountFilter]
        : sources.map((item) => item.id);
      if (!targets.length) { setEvents([]); setLoading(false); return; }
      try {
        const filters = {
          room: roomFilter.trim(), day: dayFilter, source: sourceFilter,
          status: statusFilter === "all" ? "all" : statusFilter,
        };
        const results = await Promise.all(targets.map((id) =>
          call("activity_log", filters, id).catch(() => ({ ok: false, error: "读取失败" }))
        ));
        if (cancelled) return;
        const failedNames = [];
        const merged = [];
        results.forEach((res, index) => {
          if (!res || res.ok === false) {
            failedNames.push(sources.find((a) => a.id === targets[index])?.name || targets[index]);
            return;
          }
          for (const item of res.events || []) merged.push({ ...item, account_id: item.account_id || targets[index] });
        });
        merged.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
        setEvents(merged.slice(0, 200));
        if (failedNames.length === targets.length) setError("运行记录读取失败，请稍后重试。");
        else if (failedNames.length) setPartialWarn(`部分账号记录暂不可读：${failedNames.join("、")}（已显示其余账号记录）`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [accountFilter, roomFilter, dayFilter, sourceFilter, statusFilter, accountList, reload]);

  const clearFilters = () => {
    setAccountFilter("all"); setRoomFilter(""); setDayFilter(""); setSourceFilter("all"); setStatusFilter("all");
  };
  const hasFilter = accountFilter !== "all" || roomFilter || dayFilter || sourceFilter !== "all" || statusFilter !== "all";
  const accountName = (id) => accounts.find((a) => a.id === id)?.name || (accounts.length === 1 ? accounts[0].name : "当前账号");
  const formatTs = (ts) => {
    if (!ts) return "—";
    const china = (ms) => new Date(ms + 8 * 3600000).toISOString();
    const stamp = china(ts * 1000);
    const day = stamp.slice(0, 10) === china(Date.now()).slice(0, 10) ? "今天" : stamp.slice(5, 10);
    return day + " " + stamp.slice(11, 16);
  };

  return (
    <div className="activity-panel">
      <section className="group card">
        <header className="group-head group-head-action">
          <span className="group-head-title">筛选运行记录</span>
          {hasFilter && <button type="button" className="link-btn" onClick={clearFilters}>清除筛选</button>}
        </header>
        <div className="workflow-activity-filters">
          <label><span>账号</span>
            <select className="input" value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}>
              <option value="all">全部账号</option>
              {accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label><span>房间号</span>
            <input className="input" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)} placeholder="全部房间" inputMode="numeric" />
          </label>
          <label><span>日期（北京时间）</span>
            <input type="date" className="input" value={dayFilter} onChange={(e) => setDayFilter(e.target.value)} />
          </label>
          <label><span>来源</span>
            <select className="input" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
              <option value="all">全部</option><option value="auto">自动</option><option value="manual">手动</option>
            </select>
          </label>
          <label><span>结果</span>
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">全部</option><option value="attention">需关注</option><option value="waiting">待确认</option><option value="confirmed">已确认</option>
            </select>
          </label>
        </div>
      </section>
      <div className="workflow-activity-summary">
        <span>「已确认」表示该操作或状态已核实。连接恢复后，经验和亲密度仍需单独核对。</span>
        <span className="spacer" />
        <span className="tnum">{loading ? "读取中…" : `显示 ${events.length} 条`}</span>
        <button type="button" className="link-btn" disabled={loading} onClick={() => setReload((n) => n + 1)}>刷新</button>
      </div>
      {error && <div className="banner" role="alert"><Icon name="alert" size={14} /><span>{error}</span></div>}
      {partialWarn && <div className="banner" role="status"><Icon name="alert" size={14} /><span>{partialWarn}</span></div>}
      {loading && !events.length ? (
        <div className="empty card"><Icon name="refresh" size={20} className="spin" /><span>正在整理本地运行记录…</span></div>
      ) : events.length ? (
        <section className={`card workflow-activity-card ${loading ? "refreshing" : ""}`} aria-label="运行记录列表">
          {events.map((item) => {
            const meta = item.attention
              ? { label: "需关注", cls: "warn" }
              : item.status === "confirmed"
                ? { label: "已确认", cls: "live" }
                : item.status === "waiting"
                  ? { label: "待确认", cls: "" }
                  : item.status === "failed"
                    ? { label: "未完成", cls: "warn" }
                    : { label: "记录", cls: "muted" };
            return (
              <article key={`${item.account_id}-${item.id}`} className={`workflow-activity-row ${item.attention ? "attention" : ""}`}>
                <div className="workflow-activity-time">
                  <b className="tnum">{formatTs(item.ts)}</b>
                  <span>{item.source === "manual" ? "手动" : "自动"} · {accountName(item.account_id)}</span>
                </div>
                <div className="workflow-activity-main">
                  <div className="workflow-activity-title">
                    <strong>{item.title}</strong>
                    {item.count > 1 && <span className="mini-tag">合并 {item.count} 次</span>}
                    <span className={`pill ${meta.cls}`}>{meta.label}</span>
                  </div>
                  {item.detail && <div className="workflow-activity-detail">{item.detail}</div>}
                  <div className="workflow-activity-meta">
                    <span>{item.room ? `${item.name ? `${item.name} · ` : ""}房间 ${item.room}` : "账号级事件"}</span>
                    {item.room && onOpenRoom && (
                      <button type="button" className="link-btn" onClick={() => onOpenRoom(item.room, item.account_id)}>查看房间 →</button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        <div className="empty card workflow-activity-empty">
          <Icon name="clock" size={24} />
          <strong>没有符合条件的运行记录</strong>
          <span>调整筛选条件，或等待后台产生运行记录。</span>
          {hasFilter && <button type="button" className="btn sm" onClick={clearFilters}>清除全部筛选</button>}
        </div>
      )}
    </div>
  );
}

Object.assign(window, {
  PLAN_MODES, planModeLabel, ROOM_SCOPE_OPTIONS, roomScopeLabel,
  ScopeSegment, AccountPlanModal, WatchCheckModal, RoomTaskPreviewModal, DailyPreviewModal,
  CoinPreviewModal, AutoCoinAuthModal, OnboardingModal, ActivityPanel,
});
