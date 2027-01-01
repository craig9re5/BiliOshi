/* Dialogs keep focus inside the active view and restore it on close. */

const { Icon } = window;
const { useEffect, useLayoutEffect, useRef, useState } = React;

function Modal({ title, desc, children, actions, onClose, wide, className = "", actionsClassName = "", busy = false }) {
  const element = useRef(null);
  const close = useRef(onClose);
  const busyRef = useRef(busy);
  close.current = onClose;
  busyRef.current = busy;
  useEffect(() => {
    const previous = document.activeElement;
    const node = element.current;
    const items = () => [...node.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]')];
    (node.querySelector("[autofocus]") || items()[0] || node).focus();
    const keydown = (event) => {
      if (event.key === "Escape") { event.preventDefault(); if (!busyRef.current) close.current?.(); }
      if (event.key !== "Tab") return;
      const controls = items();
      if (!controls.length) { event.preventDefault(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("keydown", keydown); previous?.focus?.(); };
  }, []);
  return (
    <div className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !busyRef.current) onClose?.(); }}>
      <section className={`modal ${wide ? "wide" : ""} ${className}`.trim()} role="dialog" aria-modal="true"
        aria-label={title} ref={element} tabIndex={-1}>
        <h3>{title}</h3>{desc && <p>{desc}</p>}{children}
        {actions && <div className={`modal-actions${actionsClassName ? ` ${actionsClassName}` : ""}`}>{actions}</div>}
      </section>
    </div>
  );
}

const QrModal = ({ qr, targetAccountName = "", onOpenSafety, onClose, onRetry }) => {
  const relogin = Boolean(qr.account_id);
  const targetName = targetAccountName || qr.account_name || qr.account || "";
  const safetyBlocked = qr.state === "confirmed" && Boolean(qr.safety_blocked);
  const messages = {
    starting: "正在生成二维码…",
    waiting: "等待扫码",
    scanned: "已扫码，在手机上确认登录",
    confirmed: safetyBlocked ? "登录已更新，但仍需完成安全验证后才能恢复" : "登录已确认",
    expired: "二维码已过期，刷新后重新扫描",
    error: qr.message || "无法连接登录服务，稍后重试"
  };
  return (
    <Modal
      title={qr.state === "confirmed"
        ? (safetyBlocked ? "登录已更新" : "已登录")
        : relogin
          ? (targetName ? `重新登录 · ${targetName}` : "重新登录")
          : "扫码登录 B 站"}
      desc={qr.state === "confirmed"
        ? (safetyBlocked ? "登录已更新，但仍需完成安全验证后才能恢复" : (qr.account || targetName))
        : relogin
          ? (targetName ? `仅更新「${targetName}」凭证` : "仅更新当前账号凭证")
          : "请使用哔哩哔哩客户端扫码"}
      onClose={onClose}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>{qr.state === "confirmed" ? (safetyBlocked ? "稍后处理" : "完成") : "取消"}</button>
        {safetyBlocked && (
          <button type="button" className="btn primary" onClick={() => {
            if (typeof onOpenSafety === "function") onOpenSafety(qr.account_id);
            else onClose?.();
          }}>
            查看安全详情
          </button>
        )}
        {qr.state !== "confirmed" && <button type="button" className="btn primary" onClick={onRetry} disabled={qr.state === "starting"}>
          刷新二维码</button>}
      </>}>
      <div className={`qr-wrap ${qr.state === "expired" ? "expired" : ""}`}>
        {qr.data_uri ? <img src={qr.data_uri} alt="B 站登录二维码" />
          : <span className="qr-placeholder"><Icon name={qr.state === "error" ? "alert" : "refresh"} size={24}
            className={qr.state === "starting" ? "spin" : ""} /></span>}
      </div>
      <div className="qr-hint" role="status">{messages[qr.state]}</div>
    </Modal>
  );
};

const AddMemberModal = ({ query, onQuery, result, loading, adding, onSearch, onAdd, onClose, onSyncMedals, targetAccountName = "" }) => {
  const [pickedUid, setPickedUid] = useState(null);
  const searchedQueryRef = useRef("");
  const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
  useEffect(() => {
    if (loading) searchedQueryRef.current = query.trim();
  }, [loading, query]);
  useEffect(() => {
    if (candidates.length) {
      const firstValid = candidates.find((item) => item.room) || candidates[0];
      setPickedUid(firstValid?.uid || null);
    } else {
      setPickedUid(null);
    }
  }, [result]);

  const trimmedQuery = query.trim();
  const queryMatchesResult = Boolean(
    result?.ok && (
      result.query !== undefined
        ? String(result.query).trim() === trimmedQuery
        : searchedQueryRef.current === trimmedQuery
    )
  );
  const picked = candidates.length
    ? (candidates.find((item) => item.uid === pickedUid) || null)
    : (result?.ok ? result.member : null);
  const canAdd = Boolean(picked && (picked.room || picked.room_id) && !loading && !adding);

  const submitAdd = (candidate = null) => {
    const target = candidate || picked;
    if (!target || !(target.room || target.room_id) || loading || adding) return;
    onAdd(candidates.length || candidate ? target : null);
  };

  return (
    <Modal title="添加主播" desc={targetAccountName ? `将添加到「${targetAccountName}」的监控列表` : "添加到当前账号的监控列表"} onClose={onClose} wide={candidates.length > 0}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>取消</button>
        <button type="button" className="btn primary" onClick={() => submitAdd()} disabled={!canAdd}>
          {adding ? "正在添加…" : "添加主播"}</button>
      </>}>
      <form className="field-row" onSubmit={(event) => {
        event.preventDefault();
        if (event.nativeEvent?.isComposing || loading || adding) return;
        if (canAdd && queryMatchesResult && !candidates.length) { submitAdd(); return; }
        if (trimmedQuery) {
          searchedQueryRef.current = trimmedQuery;
          onSearch();
        }
      }}>
        <input className="input" value={query} onChange={(event) => onQuery(event.target.value)}
          aria-label="主播搜索" placeholder="输入直播间号、UID、昵称或链接" autoFocus disabled={adding} />
        <button type="submit" className="btn" disabled={loading || adding || !trimmedQuery}>{loading ? "查找中…" : "查找"}</button>
      </form>
      {result?.ok && result.member && <div className="member-preview"><span className="account-avatar">{Array.from(result.member.name || "?")[0]}</span>
        <div><div className="account-name">{result.member.name}</div>
          <div className="account-meta">直播间 {result.member.room} · UID {result.member.uid}</div></div></div>}
      {candidates.length > 0 && (
        <div className="candidate-list" role="listbox" aria-label="匹配主播列表">
          {candidates.map((item) => {
            const active = item.uid === pickedUid;
            const hasRoom = Boolean(item.room || item.room_id);
            return (
              <button type="button" key={item.uid} role="option" aria-selected={active}
                className={`candidate-row ${active ? "selected" : ""} ${!hasRoom ? "no-room" : ""}`}
                onClick={() => setPickedUid(item.uid)}
                onDoubleClick={() => { if (hasRoom) submitAdd(item); }}>
                <span className="account-avatar small">{Array.from(item.name || "?")[0]}</span>
                <span className="candidate-main">
                  <span className="account-name">{item.name}</span>
                  <span className="account-meta">
                    {hasRoom ? `直播间 ${item.room || item.room_id}` : "未开通直播间"} · 粉丝 {item.fans || "未知"}
                  </span>
                </span>
                <span className={`pill ${item.live_status === "直播中" ? "live" : "muted"}`}>{item.live_status || "待更新"}</span>
              </button>
            );
          })}
        </div>
      )}
      {picked && !picked.room && !picked.room_id && (
        <div className="field-error" role="status">该用户尚未开通直播间，请选择其他主播。</div>
      )}
      {result && !result.ok && <div className="field-error" role="alert">{result.error}</div>}
      {onSyncMedals && <div className="field-note" style={{ marginTop: "12px", textAlign: "center" }}>
        <button type="button" className="link-btn" onClick={() => { onClose(); onSyncMedals(); }}>
          从已有粉丝牌批量同步 →
        </button>
      </div>}
    </Modal>
  );
};

const MedalsModal = ({ accountName, data, selected, onToggle, onSetSelection, onImport, onClose, loading, importing, error, onRetry }) => {
  const [filter, setFilter] = useState("");
  const keyword = filter.trim().toLowerCase();
  const importable = data.filter((item) => !item.watched);
  const visible = keyword
    ? data.filter((medal) => [medal.name, medal.medal_name, medal.uid, medal.room]
        .some((field) => String(field || "").toLowerCase().includes(keyword)))
    : data;
  const visibleImportable = visible.filter((item) => !item.watched);
  const allVisibleSelected = visibleImportable.length > 0 && visibleImportable.every((item) => selected.has(item.uid));

  const toggleAllVisible = () => {
    if (typeof onSetSelection === "function") {
      onSetSelection((current) => {
        const next = new Set(current);
        for (const item of visibleImportable) {
          if (allVisibleSelected) next.delete(item.uid);
          else next.add(item.uid);
        }
        return next;
      });
      return;
    }
    for (const item of visibleImportable) {
      if (allVisibleSelected === selected.has(item.uid)) onToggle(item.uid);
    }
  };

  return (
    <Modal title="同步粉丝牌" desc={`勾选「${accountName}」要加入监控的主播`} wide busy={importing} onClose={onClose}
      actions={<>
        <button type="button" className="btn" onClick={onClose} disabled={importing}>取消</button>
        <button type="button" className="btn primary" onClick={onImport} disabled={loading || importing || selected.size === 0 || Boolean(error)}>
          {importing ? "正在导入…" : selected.size ? `导入 ${selected.size} 位主播` : "导入主播"}</button>
      </>}>
      {!loading && !error && data.length > 0 && (
        <div className="medal-toolbar">
          <div className="medal-summary">
            <span>共 {data.length} 枚粉丝牌 · 可导入 {importable.length} 位</span>
            {visibleImportable.length > 0 && (
              <button type="button" className="link-btn" disabled={importing} onClick={toggleAllVisible}>
                {allVisibleSelected ? "取消全选" : (keyword ? "全选筛选结果" : "全选未添加")}
              </button>
            )}
          </div>
          {data.length >= 6 && (
            <div className="search-box">
              <Icon name="search" size={13} />
              <input className="search-input" value={filter} onChange={(e) => setFilter(e.target.value)}
                aria-label="筛选粉丝牌或主播" placeholder="搜索主播名称或粉丝牌…" disabled={importing} />
              {filter && (
                <button type="button" className="search-clear" aria-label="清除搜索" onClick={() => setFilter("")}>
                  <Icon name="close" size={11} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <div className="medal-list">
        {loading ? <div className="field-note">正在读取粉丝牌…</div>
          : error ? <div className="field-note"><p>{error}</p><button type="button" className="btn sm" onClick={onRetry}>重试</button></div>
          : !data.length ? <div className="field-note">暂无可同步的粉丝牌</div>
          : !visible.length ? <div className="field-note">没有匹配的粉丝牌</div>
          : visible.map((medal) => <label key={medal.uid} className={`medal-row ${medal.watched ? "watched" : ""}`}>
            <input type="checkbox" checked={selected.has(medal.uid)} disabled={medal.watched || importing}
              onChange={() => onToggle(medal.uid)} />
            <span className="account-avatar small">{Array.from(medal.name || medal.medal_name || "?")[0]}</span>
            <span className="medal-main">
              <span className="account-name">{medal.name || medal.medal_name}</span>
              <span className="account-meta">{medal.medal_name}{medal.watched ? " · 已添加" : ""}</span>
            </span>
            <span className="medal-level">Lv.{medal.level}</span>
          </label>)}
      </div>
    </Modal>
  );
};

const ConfirmModal = ({ title, desc, confirmLabel, danger, onConfirm, onClose, busy, body }) => (
  <Modal title={title} desc={desc} onClose={onClose} busy={busy} className="confirm-modal" actions={<>
    <button type="button" className="btn" onClick={onClose} disabled={busy}>取消</button>
    <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={onConfirm} disabled={busy}>
      {busy ? "正在处理…" : confirmLabel}</button>
  </>}>
    {body}
  </Modal>
);

const RoomMenu = ({ canDirectControl, menu, room, onClose, onOpen, onAction, onRemove, onCheckOnly, onOpenActivity, onSetRoomScope, scopeBusy = false }) => {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const isOverflow = menu?.mode === "overflow";
  const [coords, setCoords] = useState({ left: menu?.x ?? 8, top: menu?.y ?? 8, origin: isOverflow ? "top right" : "top left", ready: false });

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !menu) return;
    const rect = node.getBoundingClientRect();
    const pad = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = menu.x ?? pad;
    let top = menu.y ?? pad;
    let originX = "left";
    let originY = "top";

    if (menu.anchorRect) {
      const anchor = menu.anchorRect;
      left = anchor.right - rect.width;
      originX = "right";
      if (left < pad) {
        left = Math.min(anchor.left, vw - rect.width - pad);
        originX = "left";
      }
      if (anchor.bottom + 6 + rect.height <= vh - pad) {
        top = anchor.bottom + 6;
        originY = "top";
      } else {
        top = anchor.top - rect.height - 6;
        originY = "bottom";
      }
    } else {
      if (left + rect.width > vw - pad) {
        left -= rect.width;
        originX = "right";
      }
      if (top + rect.height > vh - pad) {
        top -= rect.height;
        originY = "bottom";
      }
    }
    setCoords({
      left: Math.max(pad, Math.min(left, vw - rect.width - pad)),
      top: Math.max(pad, Math.min(top, vh - rect.height - pad)),
      origin: `${originY} ${originX}`,
      ready: true,
    });
  }, [menu?.x, menu?.y, menu?.mode, menu?.room, menu?.anchorRect]);

  useEffect(() => {
    const previous = document.activeElement;
    const node = ref.current;
    const items = () => Array.from(node?.querySelectorAll('[role="menuitem"]:not([disabled])') || []);
    const focusTimer = window.setTimeout(() => {
      (menu?.fromKeyboard ? (items()[0] || node) : node)?.focus({ preventScroll: true });
    }, 0);
    const close = (event) => {
      if (!node?.contains(event.target)) closeRef.current();
    };
    const dismiss = () => closeRef.current();
    const key = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        previous?.focus?.();
        return;
      }
      if (event.key === "Tab") {
        closeRef.current();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const enabled = items();
      if (!enabled.length) return;
      event.preventDefault();
      const idx = enabled.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0
        : event.key === "End" ? enabled.length - 1
          : idx < 0 ? (event.key === "ArrowUp" ? enabled.length - 1 : 0)
            : (idx + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length;
      enabled[next]?.focus();
    };
    const scroller = document.querySelector(".rooms");
    document.addEventListener("pointerdown", close);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    scroller?.addEventListener("scroll", dismiss, { passive: true });
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("resize", dismiss);
      scroller?.removeEventListener("scroll", dismiss);
    };
  }, []);
  if (!room) return null;
  const invoke = (fn) => { onClose(); fn(); };
  const pending = Boolean(room.operation?.pending);
  const actions = isOverflow
    ? [
      { key: "wear", icon: "medal", label: "佩戴粉丝牌",
        disabled: !canDirectControl || Boolean(room.actions.wear) || pending,
        title: !canDirectControl ? "需切为主控账号后操作" : room.actions.wear,
        run: () => onAction("wear", room.room) },
      ...(onCheckOnly ? [{
        key: "check", icon: "check", label: "仅核对进度",
        disabled: pending,
        title: "只读核对看播连接、任务进度与今日亲密度",
        run: () => onCheckOnly(room.room),
      }] : []),
      ...(onOpenActivity ? [{
        key: "activity", icon: "clock", label: "查看此房间记录",
        disabled: false,
        title: "查看此直播间的运行记录",
        run: () => onOpenActivity({ room: room.room }),
      }] : []),
    ]
    : [
      { key: "open", icon: "external", label: "打开直播间",
        disabled: Boolean(room.actions.open), title: room.actions.open,
        run: () => onOpen(room.room) },
      { key: "reconnect", icon: "reconnect", label: "重新连接",
        disabled: !canDirectControl || Boolean(room.actions.reconnect) || pending,
        title: !canDirectControl ? "需切为主控账号后操作" : room.actions.reconnect,
        run: () => onAction("reconnect", room.room) },
      { key: "wear", icon: "medal", label: "佩戴粉丝牌",
        disabled: !canDirectControl || Boolean(room.actions.wear) || pending,
        title: !canDirectControl ? "需切为主控账号后操作" : room.actions.wear,
        run: () => onAction("wear", room.room) },
      ...(onCheckOnly ? [{
        key: "check", icon: "check", label: "仅核对进度",
        disabled: pending,
        title: "只读核对看播连接、任务进度与今日亲密度",
        run: () => onCheckOnly(room.room),
      }] : []),
      ...(onOpenActivity ? [{
        key: "activity", icon: "clock", label: "查看此房间记录",
        disabled: false,
        title: "查看此直播间的运行记录",
        run: () => onOpenActivity({ room: room.room }),
      }] : []),
    ];
  const scopeOptions = [
    { key: "account", label: "跟随" },
    { key: "notify", label: "仅提醒" },
    { key: "watch", label: "仅观看" },
  ];
  const currentScope = room.watchMode || "account";
  return <div className={`room-menu${isOverflow ? " overflow" : ""}${coords.ready ? " ready" : ""}`} role="menu" aria-label="直播间操作"
    ref={ref} tabIndex={-1}
    style={{
      left: coords.left,
      top: coords.top,
      "--menu-origin": coords.origin,
    }}>
    {!isOverflow && <div className="room-menu-head"><span className="room-menu-title">{room.name}</span></div>}
    {actions.map((item) => (
      <button type="button" key={item.key} className="room-menu-item" role="menuitem"
        disabled={item.disabled} title={item.title || ""} onClick={() => invoke(item.run)}>
        <Icon name={item.icon} size={14} /><span>{item.label}</span>
      </button>
    ))}
    {onSetRoomScope && (
      <>
        <hr className="menu-divider" />
        <div className="room-menu-scope" role="group" aria-label="房间监控范围">
          <div className="room-menu-scope-label">房间范围（仅可设得更保守）</div>
          <div className="room-menu-scope-seg">
            {scopeOptions.map((opt) => (
              <button type="button" key={opt.key}
                className={currentScope === opt.key ? "active" : ""}
                aria-pressed={currentScope === opt.key}
                disabled={pending || scopeBusy}
                onClick={(event) => {
                  event.stopPropagation();
                  onSetRoomScope(room.room, opt.key);
                }}>
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </>
    )}
    <hr className="menu-divider" />
    <button type="button" className="room-menu-item destructive-text" role="menuitem"
      onClick={() => invoke(() => onRemove(room))}>
      <Icon name="trash" size={14} /><span>移除主播</span>
    </button>
  </div>;
};

function useModalDialog(onClose, busy = false) {
  const dialogRef = useRef(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    const preferred = dialog.querySelector(".modal-actions .btn.primary:not(:disabled), [data-modal-autofocus]:not(:disabled)");
    if (preferred && !preferred.matches(":focus")) {
      preferred.focus({ preventScroll: true });
    }

    const handleCancel = (event) => {
      if (busyRef.current) event.preventDefault();
    };
    const handleClose = () => {
      dialog.returnValue = "";
      closeRef.current();
    };
    dialog.addEventListener("cancel", handleCancel);
    dialog.addEventListener("close", handleClose);

    // Fallback for engines without <dialog closedby="any"> light-dismiss support.
    let cleanupOutside = null;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e) => { pressedOutside = e.target === dialog && outside(e); };
      const onUp = (e) => { if (pressedOutside && e.target === dialog && outside(e) && !busyRef.current) dialog.close(); };
      dialog.addEventListener("pointerdown", onDown);
      dialog.addEventListener("pointerup", onUp);
      cleanupOutside = () => {
        dialog.removeEventListener("pointerdown", onDown);
        dialog.removeEventListener("pointerup", onUp);
      };
    }

    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      dialog.removeEventListener("close", handleClose);
      cleanupOutside?.();
      if (dialog.open) dialog.close();
    };
  }, []);

  return dialogRef;
}

const MULTI_ACCOUNT_MODE_LABELS = {
  single: "单账号模式",
  multi: "多账号模式",
  concurrent: "多账号并行",
  exclusive: "单号独享",
  legacy: "兼容单账号",
};

const DiagnosticModal = ({
  preview, loading, anonymize, includeState, onChangeAnonymize, onChangeIncludeState,
  exporting, exported, statusText, onExport, onCopySummary, onOpenExports, onClose
}) => {
  const dialogRef = useModalDialog(onClose, Boolean(exporting));

  const errors = exported?.recent_errors || preview?.recent_errors || [];
  const env = preview?.environment || {};
  const errCount = preview?.recent_error_count ?? errors.length;
  const sizeKb = exported?.size_bytes ? `${Math.max(1, Math.round(exported.size_bytes / 1024))} KB` : "";
  const modeLabel = env.multi_account_mode
    ? (MULTI_ACCOUNT_MODE_LABELS[env.multi_account_mode] || "多账号模式")
    : "";

  return (
    <dialog ref={dialogRef} className="modal wide diag-dialog" closedby={exporting ? "none" : "any"} aria-labelledby="diag-dialog-title">
      <div className="diag-head">
        <div>
          <h3 id="diag-dialog-title">导出诊断包</h3>
          <p className="diag-sub">已自动移除登录凭证与隐私路径。</p>
        </div>
        {env.app_version && <span className="version-pill">v{env.app_version}</span>}
      </div>

      <div className="diag-summary-bar">
        {loading ? (
          <span>正在扫描最近日志…</span>
        ) : errCount > 0 ? (
          <span className="diag-warn"><Icon name="alert" size={13} />近期发现 {errCount} 条告警或错误</span>
        ) : (
          <span className="diag-ok"><Icon name="check" size={13} />近期无异常错误</span>
        )}
        {env.account_count > 0 && (
          <span className="diag-meta">{env.account_count} 个账号{modeLabel ? ` · ${modeLabel}` : ""}</span>
        )}
      </div>

      {errors.length > 0 && (
        <details className="diag-details" open={errCount > 0}>
          <summary>最近错误节选（已脱敏，展示最新 {Math.min(errors.length, 12)} 条）</summary>
          <pre className="diag-preview">{errors.slice(-12).join("\n")}</pre>
        </details>
      )}

      <form className="diag-form" onSubmit={(event) => { event.preventDefault(); onExport(); }}>
        <fieldset className="diag-fieldset">
          <legend>包含内容</legend>
          <label className="diag-check" htmlFor="diag-anonymize">
            <input type="checkbox" id="diag-anonymize" name="anonymize" autoFocus
              checked={anonymize} disabled={exporting} onChange={(e) => onChangeAnonymize(e.target.checked)} />
            <span>隐藏 UID、账号名、主播名与房间号（推荐）</span>
          </label>
          <label className="diag-check" htmlFor="diag-include-state">
            <input type="checkbox" id="diag-include-state" name="include_state"
              checked={includeState} disabled={exporting} onChange={(e) => onChangeIncludeState(e.target.checked)} />
            <span>包含运行设置、监控状态与最近记录</span>
          </label>
        </fieldset>

        <div className="diag-status-region" role="status" aria-live="polite">
          {exported?.ok && (
            <div className="diag-result">
              <div className="diag-result-main">
                <strong><Icon name="check" size={13} />已导出：{exported.filename}（{sizeKb}）</strong>
                <span className="diag-path" title={exported.zip_path}>{exported.zip_path}</span>
              </div>
              <button type="button" className="btn sm" onClick={onOpenExports}>
                <Icon name="folder" size={13} />打开所在文件夹
              </button>
            </div>
          )}
          {!exported?.ok && statusText && <div className="diag-feedback">{statusText}</div>}
          {exported?.ok && statusText && <div className="diag-feedback ok">{statusText}</div>}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => dialogRef.current?.close()} disabled={exporting}>关闭</button>
          <button type="button" className="btn" onClick={onCopySummary}
            disabled={loading || (!exported?.summary_markdown && !preview?.summary_markdown)}>
            <Icon name="copy" size={13} />复制摘要
          </button>
          <button type="submit" className="btn primary" disabled={exporting}>
            <Icon name="download" size={13} />{exporting ? "正在打包…" : exported ? "重新导出 (.zip)" : "导出诊断包 (.zip)"}
          </button>
        </div>
      </form>
    </dialog>
  );
};

const formatCountdown = (targetSec, nowSec) => {
  const diff = Math.max(0, Math.floor((targetSec || 0) - nowSec));
  if (diff <= 0) return "即将执行";
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    return `约 ${hours} 小时 ${mins % 60} 分钟后`;
  }
  if (mins > 0) return `${mins} 分 ${String(secs).padStart(2, "0")} 秒后`;
  return `${secs} 秒后`;
};

const SafetyModal = ({
  hold,
  account,
  isActive = true,
  probeState,
  busy,
  onCheck,
  onResume,
  onOpenLink,
  onScan,
  onClose,
}) => {
  const info = hold || {};
  const lastProbe = probeState?.result || info.last_probe || null;
  const checking = Boolean(probeState?.loading);
  const dialogRef = useModalDialog(onClose, Boolean(busy || checking));

  const maxTarget = Math.max(
    info.blocked ? (info.until || 0) : 0,
    info.next_probe_at || 0,
    info.probation_until || 0
  );
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const hasCountdown = maxTarget > nowSec;

  useEffect(() => {
    if (!hasCountdown) return undefined;
    const timer = window.setInterval(() => {
      const current = Math.floor(Date.now() / 1000);
      setNowSec(current);
      if (current >= maxTarget) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasCountdown, maxTarget]);

  const cooldown = Boolean(info.blocked && info.until && info.until > nowSec);
  const needsLogin = info.kind === "auth" || info.kind === "credentials";
  const canAct = Boolean(isActive || account?.id);
  const checks = Array.isArray(lastProbe?.checks) ? lastProbe.checks : [];
  const steps = Array.isArray(info.steps) ? info.steps : [];
  const roomId = info.operation?.room || "";
  const locationParts = [info.room_label, info.operation_label].filter(Boolean);

  return (
    <dialog ref={dialogRef} className="modal wide safety-dialog" closedby={busy || checking ? "none" : "any"} aria-labelledby="safety-dialog-title">
      <div className="safety-modal-head">
        <div className="safety-modal-title">
          <Icon name="shield" size={16} />
          <div>
            <h3 id="safety-dialog-title">{info.kind_label || "账号保护暂停"}</h3>
            <p className="safety-modal-sub">
              {account?.name ? `${account.name} · ` : ""}
              {info.since ? `触发于 ${absoluteTime(info.since)}` : "已暂停部分操作以保护账号"}
            </p>
          </div>
        </div>
      </div>

      <div className="safety-reason-box">
        <strong>{info.reason || "检测到平台验证或操作受限，已暂停自动化操作。"}</strong>
      </div>

      {steps.length > 0 && (
        <div className="safety-steps">
          <div className="safety-section-label">建议步骤</div>
          <ol>
            {steps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </div>
      )}

      {cooldown && (
        <div className="workflow-inline-note">
          冷却保护中，最早于 {absoluteTime(info.until)} 自动恢复（{formatCountdown(info.until, nowSec)}）。
        </div>
      )}

      {lastProbe && (
        <div className={`safety-probe-box ${lastProbe.passed ? "ok" : "fail"}`} role="status" aria-live="polite">
          <div className="safety-probe-summary">
            <Icon name={lastProbe.passed ? "check" : "alert"} size={13} />
            <span>{lastProbe.summary || (lastProbe.passed ? "账号状态检测通过" : "账号状态检测未通过")}</span>
            {lastProbe.at && <small>{absoluteTime(lastProbe.at)}</small>}
          </div>
          {checks.length > 0 && (
            <ul className="safety-probe-checks">
              {checks.map((item, idx) => (
                <li key={idx} className={item.ok ? "ok" : "fail"}>
                  <Icon name={item.ok ? "check" : "alert"} size={12} />
                  <strong>{item.name}</strong>
                  <span>{item.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <details className="info-disclosure safety-tech">
        <summary><Icon name="info" size={12} /><span>更多详情与手动操作</span></summary>
        <div className="info-disclosure-body">
          <div className="safety-meta-grid">
            {info.scope_label && (
              <div className="safety-meta-item">
                <span>保护范围</span>
                <strong>{info.scope_label}</strong>
              </div>
            )}
            {locationParts.length > 0 && (
              <div className="safety-meta-item">
                <span>触发位置</span>
                <strong>{locationParts.join(" · ")}</strong>
              </div>
            )}
            {!cooldown && info.next_probe_at && (
              <div className="safety-meta-item">
                <span>下次自动检测</span>
                <strong>
                  {absoluteTime(info.next_probe_at)}（{formatCountdown(info.next_probe_at, nowSec)}）
                  {typeof info.auto_recover_remaining === "number" && ` · 今日自动恢复剩余 ${info.auto_recover_remaining} 次`}
                </strong>
              </div>
            )}
            {info.pace_multiplier > 1 && (
              <div className="safety-meta-item">
                <span>今日保护降速</span>
                <strong>
                  互动间隔放慢至 {info.pace_multiplier}×
                  {info.probation_until > nowSec ? `（观察期剩余 ${formatCountdown(info.probation_until, nowSec).replace("后", "")}）` : ""}
                </strong>
              </div>
            )}
            {!cooldown && !info.next_probe_at && (info.kind === "uncertain" || info.kind === "review") && (
              <div className="safety-meta-item">
                <span>自动检测状态</span>
                <strong>已达本轮自动检测或今日恢复上限，请人工确认后恢复</strong>
              </div>
            )}
          </div>
          {((info.code !== undefined && info.code !== null) || (info.raw_message && info.raw_message !== info.reason)) && (
            <div className="safety-tech-body">
              {info.code !== undefined && info.code !== null && <div>返回代码：{info.code}</div>}
              {info.raw_message && info.raw_message !== info.reason && <div>平台返回：{info.raw_message}</div>}
            </div>
          )}
          <div className="safety-links-row">
            {roomId && (
              <button type="button" className="btn sm" onClick={() => onOpenLink("live", roomId)} disabled={busy || checking}>
                打开对应直播间
              </button>
            )}
            <button type="button" className="btn sm" onClick={() => onOpenLink("live", null)} disabled={busy || checking}>
              打开 B 站直播首页
            </button>
            <button type="button" className="btn sm" onClick={() => onOpenLink("security", null)} disabled={busy || checking}>
              账号安全中心
            </button>
            {canAct && !needsLogin && !cooldown && (
              <button type="button" className="btn sm" onClick={onResume} disabled={busy || checking}>
                {busy ? "处理中…" : "确认已处理并恢复"}
              </button>
            )}
          </div>
        </div>
      </details>

      <div className="modal-actions">
        <button type="button" className="btn" autoFocus={!(canAct && (needsLogin || !cooldown))} onClick={() => dialogRef.current?.close()} disabled={busy || checking}>
          关闭
        </button>
        {canAct && needsLogin && (
          <button type="button" className="btn primary" autoFocus onClick={() => { onClose(); onScan(account?.id || ""); }} disabled={busy}>
            重新扫码登录
          </button>
        )}
        {canAct && !needsLogin && !cooldown && (
          <button type="button" className="btn primary" autoFocus onClick={() => onCheck(true)} disabled={busy || checking}>
            <Icon name="refresh" size={13} className={checking ? "spin" : ""} />
            {checking ? "检测中…" : "检测并自动恢复"}
          </button>
        )}
        {!canAct && (
          <button type="button" className="btn primary" autoFocus onClick={() => dialogRef.current?.close()}>
            知道了
          </button>
        )}
      </div>
    </dialog>
  );
};

Object.assign(window, { Modal, QrModal, AddMemberModal, MedalsModal, ConfirmModal, RoomMenu, DiagnosticModal, SafetyModal });
