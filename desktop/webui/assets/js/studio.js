/* BiliOshi JSX {"code_sha256":"fe0737d698660fcb91dae5fe1e9d6cf39781da17d69d915da2bcecd6220b1981","compiler_sha256":"2623a9e22809915ce789b4461154e277ddce520d5a4320c14d44332a5d0dcea0","pipeline_sha256":"38ef510e7adae30e369b652f15eb1f93f974ca68daef2928f8b826127cbf0bc2","schema":1,"source":"studio.jsx","source_sha256":"d75ededea7df18c629bd9c96756ab8b9b5a8a35c614e508c688766e92c958a10"} */
(function () {
"use strict";
/* Studio shell, explicit-action previews, onboarding and activity history. */

const {
  useState,
  useEffect,
  useRef
} = React;
const {
  Icon,
  Modal,
  Switch,
  Pulse,
  call,
  relativeTime,
  absoluteTime
} = window;
const STUDIO_MODES = [{
  key: "notify",
  label: "仅开播提醒",
  desc: "检测开播并提醒，不进入直播间。",
  icon: "bell"
}, {
  key: "watch",
  label: "自动观看",
  desc: "开播后看播，不发弹幕或点赞。",
  icon: "eye"
}, {
  key: "interact",
  label: "观看与互动",
  desc: "观看并按需发日常弹幕点亮牌子；点赞仍需手动确认。",
  icon: "chat"
}];
const studioModeLabel = mode => (STUDIO_MODES.find(item => item.key === mode) || STUDIO_MODES[0]).label;
function BrandMarkButton({
  onClick
}) {
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "brandButton",
    onClick: onClick,
    "aria-label": "BiliOshi \u76F4\u64AD\u603B\u89C8",
    title: "BiliOshi"
  }, /*#__PURE__*/React.createElement("span", {
    className: "brand-mark"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 36
  })));
}
function accountNameOf(accounts, viewId) {
  return accounts.find(item => item.id === viewId)?.name || (accounts.length ? accounts[0].name : "未登录");
}
function StudioHeader({
  page,
  onPage,
  accounts,
  viewId,
  accountAvatar,
  accountAvatars,
  pendingDaily,
  planLabel,
  planActionLabel,
  onOpenPlan,
  onViewAccount,
  onRefreshStatus,
  refreshing,
  onOpenSettings,
  onAddAccount,
  onOpenOnboarding,
  onQuit,
  windowControls
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const outside = event => {
      if (!rootRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const escape = event => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        rootRef.current?.querySelector(".accountPick")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);
  const navItems = [["monitor", "直播总览"], ["daily", "每日签到"], ["growth", "成长记录"], ["account", "账号管理"]];
  const avatar = accountAvatar || accountAvatars[viewId] || "";
  return /*#__PURE__*/React.createElement("header", {
    className: "mast studio-mast pywebview-drag-region"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-mast-inner"
  }, /*#__PURE__*/React.createElement(BrandMarkButton, {
    onClick: () => onPage("monitor")
  }), /*#__PURE__*/React.createElement("nav", {
    className: "studio-nav",
    "aria-label": "\u4E3B\u5BFC\u822A"
  }, navItems.map(([key, label]) => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: key,
    className: `navitem ${page === key ? "active" : ""}`,
    "aria-current": page === key ? "page" : undefined,
    onClick: () => onPage(key)
  }, label, key === "daily" && pendingDaily && /*#__PURE__*/React.createElement("i", {
    className: "pending-dot",
    "aria-label": "\u6709\u4EFB\u52A1\u5F85\u786E\u8BA4"
  })))), /*#__PURE__*/React.createElement("div", {
    className: "userTools"
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "top-plan-btn",
    onClick: onOpenPlan,
    title: `${planActionLabel} · 查看或调整当前账号的后台任务`,
    "aria-label": planActionLabel
  }, /*#__PURE__*/React.createElement(Icon, {
    name: planLabel === "全部已暂停" ? "play" : "pause",
    size: 13
  }), /*#__PURE__*/React.createElement("span", null, planActionLabel)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "top-icon-btn",
    onClick: onRefreshStatus,
    disabled: refreshing,
    "aria-label": "\u5237\u65B0\u72B6\u6001",
    title: "\u5237\u65B0\u72B6\u6001"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 15,
    className: refreshing ? "spin" : ""
  })), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: `top-icon-btn ${page === "automation" ? "active" : ""}`,
    onClick: onOpenSettings,
    "aria-label": "\u8BBE\u7F6E",
    title: "\u8BBE\u7F6E",
    "aria-current": page === "automation" ? "page" : undefined
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "sliders",
    size: 16
  })), /*#__PURE__*/React.createElement("i", {
    className: "top-hair",
    "aria-hidden": "true"
  }), /*#__PURE__*/React.createElement("div", {
    className: "account-menu-wrap",
    ref: rootRef
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "accountPick",
    "aria-label": `切换账号 · ${accountNameOf(accounts, viewId)}`,
    "aria-haspopup": "menu",
    "aria-expanded": menuOpen,
    "aria-controls": "studio-account-menu",
    onClick: () => setMenuOpen(value => !value)
  }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
    account: accounts.find(item => item.id === viewId),
    size: "sm",
    image: avatar
  }), /*#__PURE__*/React.createElement("span", {
    className: "account-pick-name"
  }, accountNameOf(accounts, viewId)), /*#__PURE__*/React.createElement(Icon, {
    name: "chevron",
    size: 13
  })), menuOpen && /*#__PURE__*/React.createElement("div", {
    className: "menu studio-account-menu",
    id: "studio-account-menu",
    role: "menu",
    "aria-label": "\u5207\u6362\u8D26\u53F7"
  }, accounts.map(item => {
    const selected = item.id === viewId;
    return /*#__PURE__*/React.createElement("button", {
      type: "button",
      role: "menuitemradio",
      "aria-checked": selected,
      key: item.id,
      className: `studio-account-option ${selected ? "selected" : ""}`,
      onClick: () => {
        setMenuOpen(false);
        onViewAccount(item.id);
      }
    }, /*#__PURE__*/React.createElement(window.AccountAvatar, {
      account: item,
      size: "sm",
      image: accountAvatars[item.id]
    }), /*#__PURE__*/React.createElement("span", {
      className: "grow"
    }, /*#__PURE__*/React.createElement("b", null, item.name), /*#__PURE__*/React.createElement("small", null, item.plan?.mode_label || window.accountStateLabel(item).label)), selected ? /*#__PURE__*/React.createElement(Icon, {
      name: "check",
      size: 14
    }) : item.safety?.blocked ? /*#__PURE__*/React.createElement("span", {
      className: "pill warn"
    }, "\u5F02\u5E38") : null);
  }), !accounts.length && /*#__PURE__*/React.createElement("div", {
    className: "menu-empty"
  }, "\u5C1A\u672A\u6DFB\u52A0 B \u7AD9\u8D26\u53F7"), /*#__PURE__*/React.createElement("hr", null), /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "menuitem",
    className: "studio-menu-item",
    onClick: () => {
      setMenuOpen(false);
      onAddAccount();
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "plus",
    size: 14
  }), "\u6DFB\u52A0\u8D26\u53F7"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "menuitem",
    className: "studio-menu-item",
    onClick: () => {
      setMenuOpen(false);
      onPage("account");
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "user",
    size: 14
  }), "\u7BA1\u7406\u8D26\u53F7"), viewId && /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "menuitem",
    className: "studio-menu-item",
    onClick: () => {
      setMenuOpen(false);
      onOpenOnboarding(viewId);
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "sparkles",
    size: 14
  }), "\u9996\u6B21\u914D\u7F6E\u5411\u5BFC"), /*#__PURE__*/React.createElement("hr", null), /*#__PURE__*/React.createElement("button", {
    type: "button",
    role: "menuitem",
    className: "studio-menu-item",
    onClick: () => {
      setMenuOpen(false);
      onQuit();
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "power",
    size: 14
  }), "\u9000\u51FA\u5E94\u7528"))), windowControls)));
}
function Receipt({
  pairs
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "studio-receipt"
  }, pairs.map(([label, value], index) => /*#__PURE__*/React.createElement("div", {
    key: index,
    className: "studio-receipt-row"
  }, /*#__PURE__*/React.createElement("span", null, label), /*#__PURE__*/React.createElement("b", null, value))));
}
function AccountPlanModal({
  account,
  plan,
  onClose,
  onSubmit,
  onSetPaused,
  busy
}) {
  const initialMode = plan?.mode || (account.auto_watch !== false ? "watch" : "notify");
  const [mode, setMode] = useState(initialMode === "off" ? "notify" : initialMode);
  const [daily, setDaily] = useState(plan?.auto_daily_exp ?? account.auto_daily_exp ?? true);
  const [startNow, setStartNow] = useState(Boolean(account.engine_active || account.running));
  const [confirmed, setConfirmed] = useState(false);
  const running = Boolean(account.engine_active || account.running);
  const allPaused = Boolean(account.paused || plan?.paused);
  const canSubmit = !busy && (mode !== "interact" || confirmed);
  return /*#__PURE__*/React.createElement(Modal, {
    title: `管理「${account.name}」的后台任务`,
    desc: "\u76F4\u64AD\u76D1\u63A7\u3001\u6BCF\u65E5\u7B7E\u5230\u548C\u81EA\u52A8\u6295\u5E01\u5206\u522B\u63A7\u5236\uFF1B\u5207\u6362\u67E5\u770B\u8D26\u53F7\u4E0D\u4F1A\u6539\u53D8\u5B83\u4EEC\u3002",
    wide: true,
    className: "plan-modal",
    onClose: busy ? () => {} : onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: () => onSubmit({
        mode,
        auto_daily_exp: daily,
        start_now: startNow,
        confirm_interactions: confirmed
      }),
      disabled: !canSubmit
    }, busy ? "正在应用…" : "保存并应用"))
  }, /*#__PURE__*/React.createElement("div", {
    className: "plan-option-list",
    role: "radiogroup",
    "aria-label": "\u76F4\u64AD\u8FD0\u884C\u8303\u56F4"
  }, STUDIO_MODES.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.key,
    role: "radio",
    "aria-checked": mode === item.key,
    className: `plan-option ${mode === item.key ? "chosen" : ""}`,
    onClick: () => setMode(item.key)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.icon,
    size: 18
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.label), /*#__PURE__*/React.createElement("small", null, item.desc)), mode === item.key && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 15
  })))), mode === "interact" && /*#__PURE__*/React.createElement("label", {
    className: "studio-confirm-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: confirmed,
    onChange: event => setConfirmed(event.target.checked)
  }), /*#__PURE__*/React.createElement("span", null, "\u6211\u786E\u8BA4\u5141\u8BB8\u5411\u5173\u6CE8\u76F4\u64AD\u95F4\u53D1\u9001\u65E5\u5E38\u77ED\u53E5\u5F39\u5E55\u5E76\u4F69\u6234\u7C89\u4E1D\u724C\u3002", /*#__PURE__*/React.createElement("small", null, "\u6587\u6848\u793A\u4F8B\uFF1A\u665A\u4E0A\u597D\u3001\u52A0\u6CB9\u3001\u6253\u5361\u3002\u76F4\u64AD\u70B9\u8D5E\u4ECD\u9700\u624B\u52A8\u786E\u8BA4\u3002"))), /*#__PURE__*/React.createElement("div", {
    className: "studio-plan-switches"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-switch-row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "\u6BCF\u65E5\u7B7E\u5230"), /*#__PURE__*/React.createElement("small", null, "\u767B\u5F55\u3001\u89C2\u770B\u4E0E\u5206\u4EAB\u7ECF\u9A8C\uFF1B\u81EA\u52A8\u6295\u5E01\u4FDD\u6301\u73B0\u6709\u6388\u6743\u8BBE\u7F6E\u3002")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u6BCF\u65E5\u7B7E\u5230",
    checked: daily,
    onChange: setDaily
  })), /*#__PURE__*/React.createElement("div", {
    className: "studio-switch-row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "\u6309\u6B64\u8BA1\u5212\u8FD0\u884C\u76F4\u64AD\u68C0\u6D4B"), /*#__PURE__*/React.createElement("small", null, startNow ? "保存后立即运行开播检测与所选范围。" : "只保存配置，保持当前运行或停止状态不变。")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u4FDD\u5B58\u540E\u7ACB\u5373\u8FD0\u884C\u76F4\u64AD\u68C0\u6D4B",
    checked: startNow,
    onChange: setStartNow
  }))), /*#__PURE__*/React.createElement("div", {
    className: "studio-inline-note"
  }, "\u5F53\u524D\u81EA\u52A8\u6295\u5E01\uFF1A", account.do_coin && daily ? `已授权每日最多 ${account.coin_target} 枚` : "已关闭", "\u3002\u6295\u5E01\u8303\u56F4\u8BF7\u5728\u8BBE\u7F6E\u4E2D\u5355\u72EC\u6388\u6743\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "between studio-plan-pause-row"
  }, /*#__PURE__*/React.createElement("span", null, running ? "此账号当前正在运行。" : "此账号直播引擎当前未运行。"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    disabled: busy,
    onClick: () => onSetPaused(account.id, !allPaused)
  }, allPaused ? "恢复本号自动任务" : "暂停本号全部自动任务")));
}
function CoinPreviewModal({
  accountId,
  accountName,
  onClose,
  onDone,
  onRefreshDaily
}) {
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
    setLoading(true);
    setError("");
    setNotice("");
    setSubmitted(null);
    try {
      const result = await call("preview_coin", nextQuantity, nextLike, accountId);
      if (requestId !== generation.current) return;
      if (!result?.ok) {
        setPreview(null);
        setError(result?.error || "暂时无法生成投币预览");
        return;
      }
      setPreview(result);
      setSelected(result.candidates.slice(0, result.quantity).map(item => item.aid));
    } catch {
      if (requestId === generation.current) {
        setPreview(null);
        setError("无法连接预览服务，未执行任何操作");
      }
    } finally {
      if (requestId === generation.current) setLoading(false);
    }
  };
  useEffect(() => {
    loadPreview(1, false);
    return () => {
      generation.current += 1;
    };
  }, [accountId]);
  const toggleCandidate = aid => {
    if (selected.includes(aid)) {
      setSelected(selected.filter(id => id !== aid));
      return;
    }
    if (selected.length >= (preview?.quantity || 1)) {
      setNotice(`本次上限为 ${preview.quantity} 枚，请先取消一个已选视频再更换候选。`);
      return;
    }
    setNotice("");
    setSelected([...selected, aid]);
  };
  const confirm = async () => {
    if (busy || dirty || selected.length !== preview?.quantity) return;
    setBusy(true);
    setError("");
    try {
      const result = await call("confirm_coin_preview", preview.token, selected, quantity, accountId);
      if (!result?.ok) {
        setError(result?.error || "投币未完成，请核对平台记录");
        return;
      }
      setSubmitted(result);
      onDone?.();
    } catch {
      setError("无法连接执行服务，请刷新后核对余额，勿重复点击");
    } finally {
      setBusy(false);
    }
  };
  const ready = Boolean(preview && !loading && !dirty && !submitted);
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u9009\u62E9\u6295\u5E01\u5BF9\u8C61\u4E0E\u4E0A\u9650",
    desc: "\u5148\u53EA\u8BFB\u6838\u5BF9\u5019\u9009\u4E0E\u4F59\u989D\uFF0C\u786E\u8BA4\u540E\u624D\u63D0\u4EA4\uFF1B\u672C\u6B21\u6388\u6743\u4E00\u6B21\u6027\u6709\u6548\u3002",
    wide: true,
    className: "coin-preview-modal",
    onClose: busy ? () => {} : onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, submitted ? "关闭" : "取消"), submitted ? /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: async () => {
        setBusy(true);
        try {
          await onRefreshDaily();
        } finally {
          setBusy(false);
          onClose();
        }
      }
    }, "\u5237\u65B0\u5E76\u6838\u5BF9\u5230\u8D26") : dirty ? /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: loading || busy,
      onClick: () => loadPreview()
    }, "\u6309\u65B0\u6761\u4EF6\u91CD\u65B0\u9884\u89C8") : /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: !ready || busy || selected.length !== preview.quantity,
      onClick: confirm
    }, busy ? "正在提交…" : `确认投 ${quantity} 枚给所选 ${quantity} 条视频`))
  }, /*#__PURE__*/React.createElement("div", {
    className: "coin-control-row"
  }, /*#__PURE__*/React.createElement("label", null, "\u672C\u6B21\u6295\u5E01\u6570\u91CF", /*#__PURE__*/React.createElement("select", {
    className: "input compact-select",
    value: quantity,
    disabled: busy || Boolean(submitted),
    onChange: event => setQuantity(Number(event.target.value))
  }, [1, 2, 3, 4, 5].map(value => /*#__PURE__*/React.createElement("option", {
    key: value,
    value: value
  }, value, " \u679A")))), /*#__PURE__*/React.createElement("label", {
    className: "studio-inline-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: withLike,
    disabled: busy || Boolean(submitted),
    onChange: event => setWithLike(event.target.checked)
  }), "\u540C\u65F6\u7ED9\u89C6\u9891\u70B9\u8D5E")), loading && /*#__PURE__*/React.createElement("div", {
    className: "preview-loading"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 15,
    className: "spin"
  }), "\u6B63\u5728\u53EA\u8BFB\u67E5\u8BE2\u5019\u9009\u89C6\u9891\u4E0E\u4ECA\u65E5\u6295\u5E01\u8FDB\u5EA6\u2026"), dirty && !loading && /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note"
  }, "\u6570\u91CF\u6216\u70B9\u8D5E\u9009\u9879\u5DF2\u4FEE\u6539\u3002\u4E3A\u907F\u514D\u6267\u884C\u65E7\u6388\u6743\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u5019\u9009\u9884\u89C8\u3002"), preview && /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["执行账号", `${accountName}（投币仅此账号）`], ["硬币余额", `${preview.balance} 枚（确认前只读快照）`], ["今日已投", `${preview.coins_count} / 5 枚 · 平台经验上限 65`], ["本次授权上限", `${preview.quantity} 枚 · 预计 +${preview.quantity * 10} 经验（以到账为准）`]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "candidate-pick-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u5019\u9009\u89C6\u9891"), /*#__PURE__*/React.createElement("small", null, "\u5DF2\u9009 ", selected.length, " / ", preview.quantity, " \xB7 \u53EA\u4ECE\u4E0B\u65B9\u52FE\u9009\u5217\u8868\u4E2D\u6295\u5E01\uFF0C\u4E0D\u81EA\u52A8\u66FF\u6362")), /*#__PURE__*/React.createElement("div", {
    className: "studio-candidate-list"
  }, preview.candidates.map(video => {
    const checked = selected.includes(video.aid);
    return /*#__PURE__*/React.createElement("label", {
      key: video.aid,
      className: `studio-candidate ${checked ? "checked" : ""}`
    }, /*#__PURE__*/React.createElement("input", {
      type: "checkbox",
      checked: checked,
      disabled: busy || Boolean(submitted),
      onChange: () => toggleCandidate(video.aid)
    }), /*#__PURE__*/React.createElement("span", {
      className: "grow"
    }, /*#__PURE__*/React.createElement("b", null, video.title), /*#__PURE__*/React.createElement("small", null, video.author || "未知 UP 主", " \xB7 ", video.source === "oshi" ? "关注/粉丝牌主播" : "热门候选")));
  })), /*#__PURE__*/React.createElement("p", {
    className: "studio-muted-note"
  }, "\u82E5\u786E\u8BA4\u524D\u4F59\u989D\u6216\u4ECA\u65E5\u5DF2\u6295\u53D1\u751F\u53D8\u5316\uFF0C\u672C\u6B21\u6388\u6743\u4F1A\u81EA\u52A8\u4F5C\u5E9F\u5E76\u8981\u6C42\u91CD\u65B0\u9884\u89C8\uFF0C\u4E0D\u4F1A\u4E34\u65F6\u66FF\u6362\u89C6\u9891\u3002")), notice && /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note"
  }, notice), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error), submitted && /*#__PURE__*/React.createElement("div", {
    className: "studio-success-box",
    role: "status"
  }, /*#__PURE__*/React.createElement("b", null, "\u5DF2\u63D0\u4EA4\uFF0C\u5C1A\u672A\u786E\u8BA4\u6263\u5E01"), /*#__PURE__*/React.createElement("span", null, submitted.message)));
}
function DailyPreviewModal({
  preview,
  accountName,
  onClose,
  onConfirm,
  onRefreshDaily,
  busy
}) {
  const summary = preview?.summary || {};
  const onlyTask = preview?.only_task;
  const scopeLabel = onlyTask === "watch" ? "仅补做观看视频（+5 经验）" : onlyTask === "share" ? "仅补做分享视频（+5 经验）" : "每日登录、观看与分享（最多 +15 经验）";
  const done = Boolean(preview?.nothing_to_do || preview?.blocked_reason);
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u786E\u8BA4\u672C\u6B21\u6BCF\u65E5\u7B7E\u5230",
    desc: "\u672C\u6B21\u53EA\u6267\u884C\u4E0B\u65B9\u5217\u51FA\u7684\u57FA\u7840\u4EFB\u52A1\uFF0C\u4E0D\u5305\u542B\u6295\u5E01\uFF0C\u4E5F\u4E0D\u4F1A\u4FEE\u6539\u81EA\u52A8\u8BA1\u5212\u3002",
    wide: true,
    className: "daily-preview-modal",
    onClose: busy ? () => {} : onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, done ? "关闭" : "取消"), preview?.blocked_reason && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy,
      onClick: onRefreshDaily
    }, "\u5237\u65B0\u5E76\u6838\u5BF9\u8FDB\u5EA6"), !done && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || !preview?.token,
      onClick: () => onConfirm(preview.token)
    }, busy ? "正在执行…" : "确认执行本次签到"))
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["执行账号", `${preview?.account_name || accountName || "当前账号"}`], ["本次内容", scopeLabel], ["计划进度", `${summary.plan_progress ?? "—"} / ${summary.plan_target_exp ?? "—"} 计划经验`], ["实际记录", `${summary.earned_exp ?? "—"} 经验 · 平台上限 ${summary.platform_limit || 65}`], ["本次投币", "0 枚（投币需在投币预览中单独授权）"]]
  }), preview?.will_watch || preview?.will_share ? /*#__PURE__*/React.createElement("div", {
    className: "preview-section"
  }, /*#__PURE__*/React.createElement("div", {
    className: "candidate-pick-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u5C06\u4F7F\u7528\u7684\u5019\u9009\u89C6\u9891"), /*#__PURE__*/React.createElement("small", null, "\u6267\u884C\u65F6\u53EA\u4F7F\u7528\u4EE5\u4E0B\u9884\u89C8\u89C6\u9891\uFF0C\u4E0D\u4E34\u65F6\u66FF\u6362")), /*#__PURE__*/React.createElement("div", {
    className: "preview-video-list"
  }, (preview.candidates || []).map(video => /*#__PURE__*/React.createElement("div", {
    key: video.aid,
    className: "preview-video-item"
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, video.title), /*#__PURE__*/React.createElement("small", null, video.author || "UP 主"))))) : null, preview?.nothing_to_do && /*#__PURE__*/React.createElement("div", {
    className: "studio-success-box",
    role: "status"
  }, /*#__PURE__*/React.createElement("b", null, "\u6240\u9009\u4EFB\u52A1\u4ECA\u65E5\u5DF2\u5B8C\u6210"), /*#__PURE__*/React.createElement("span", null, "\u65E0\u9700\u91CD\u590D\u6267\u884C\uFF0C\u672C\u6B21\u4E0D\u4F1A\u63D0\u4EA4\u4EFB\u4F55\u5199\u64CD\u4F5C\u3002")), preview?.blocked_reason && /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note",
    role: "status"
  }, preview.blocked_reason));
}
function RoomTaskPreviewModal({
  preview,
  onClose,
  onConfirm,
  onCheckOnly,
  onContinueWatch,
  onOpenSafety,
  onResumeAccount,
  onEditScope,
  busy
}) {
  const allowedMap = Object.fromEntries((preview?.actions || []).map(item => [item.key, item.allowed]));
  const [chosen, setChosen] = useState(() => Object.fromEntries((preview?.actions || []).map(item => [item.key, Boolean(item.allowed && item.checked)])));
  const [error, setError] = useState("");
  const watchOnly = preview?.room_watch_mode === "watch" || preview?.room_watch_mode === "notify";
  const selectedCount = Object.values(chosen).filter(Boolean).length;
  const blockedKind = preview?.blocked_kind || (preview?.blocked_reason ? "other" : "");
  const toggle = key => {
    if (!allowedMap[key] || busy) return;
    setError("");
    setChosen(current => ({
      ...current,
      [key]: !current[key]
    }));
  };
  const submit = () => {
    if (!selectedCount) {
      setError("请至少勾选一项要执行的公开互动。");
      return;
    }
    onConfirm(preview.token, {
      revive: Boolean(chosen.revive),
      danmaku: Boolean(chosen.danmaku),
      like: Boolean(chosen.like)
    });
  };
  let primaryAction = null;
  if (blockedKind === "safety") {
    primaryAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onOpenSafety,
      disabled: busy
    }, "\u67E5\u770B\u539F\u56E0\u4E0E\u6062\u590D");
  } else if (blockedKind === "inactive" || blockedKind === "paused") {
    primaryAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onResumeAccount,
      disabled: busy
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "play",
      size: 13
    }), blockedKind === "paused" ? "恢复账号运行" : "开启直播监控");
  } else if (!preview?.blocked_reason && watchOnly) {
    primaryAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      onClick: onContinueWatch,
      disabled: busy
    }, "\u7EE7\u7EED\u770B\u64AD");
  } else if (!preview?.blocked_reason) {
    primaryAction = /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || !preview?.token || selectedCount === 0,
      onClick: submit
    }, busy ? "正在执行…" : `确认执行所选互动 (${selectedCount})`);
  }
  return /*#__PURE__*/React.createElement(Modal, {
    title: `补做前确认 · ${preview?.name || "直播间"}`,
    desc: "\u516C\u5F00\u4E92\u52A8\u4F1A\u771F\u5B9E\u53D1\u9001\u5230\u76F4\u64AD\u95F4\u3002\u53EA\u6709\u4F60\u52FE\u9009\u4E14\u670D\u52A1\u7AEF\u590D\u6838\u5141\u8BB8\u7684\u9879\u76EE\u624D\u4F1A\u6267\u884C\u3002",
    wide: true,
    className: "room-preview-modal",
    onClose: busy ? () => {} : onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onCheckOnly,
      disabled: busy
    }, /*#__PURE__*/React.createElement(Icon, {
      name: "refresh",
      size: 13
    }), "\u4EC5\u6838\u5BF9\u8FDB\u5EA6"), primaryAction)
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["直播间", `${preview?.name || ""} · 房间 ${preview?.room || "—"}`], ["当前开播", preview?.live ? "直播中" : preview?.live_status == null ? "待更新" : "未开播"], ["观看直播", preview?.watch_text || "等待更新"], ["粉丝牌佩戴", preview?.auto_wear ? "发弹幕前按账号设置佩戴对应粉丝牌" : "不自动佩戴粉丝牌"]]
  }), watchOnly && /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note"
  }, "\u6B64\u4E3B\u64AD\u5F53\u524D\u8BBE\u4E3A\u300C", preview.room_watch_mode === "notify" ? "只提醒" : "只看播", "\u300D\uFF0C\u516C\u5F00\u4E92\u52A8\u5DF2\u9501\u5B9A\u3002", /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "link-btn",
    onClick: onEditScope
  }, "\u8C03\u6574\u623F\u95F4\u8303\u56F4")), preview?.blocked_reason && /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note",
    role: "status"
  }, preview.blocked_reason), /*#__PURE__*/React.createElement("div", {
    className: "room-action-check-list"
  }, (preview?.actions || []).map(item => /*#__PURE__*/React.createElement("label", {
    key: item.key,
    className: `studio-task-check ${chosen[item.key] ? "checked" : ""} ${!item.allowed ? "disabled" : ""}`
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: Boolean(chosen[item.key]),
    disabled: !item.allowed || busy || Boolean(preview?.blocked_reason),
    onChange: () => toggle(item.key)
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.label), /*#__PURE__*/React.createElement("small", null, item.allowed ? item.detail : `${item.detail} · ${item.reason || "当前不可执行"}`))))), Array.isArray(preview?.message_preview) && preview.message_preview.length > 0 && /*#__PURE__*/React.createElement("div", {
    className: "studio-muted-note"
  }, "\u5F39\u5E55\u6587\u6848\u793A\u4F8B\uFF1A", preview.message_preview.slice(0, 4).map(msg => `「${msg}」`).join("、"), "\uFF08\u968F\u673A\u77ED\u53E5\uFF0C\u4E0D\u4F7F\u7528\u52A8\u6001\u5185\u5BB9\uFF09"), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error));
}
function AutoCoinAuthModal({
  preview,
  onClose,
  onConfirm,
  busy
}) {
  return /*#__PURE__*/React.createElement(Modal, {
    title: "\u786E\u8BA4\u81EA\u52A8\u6295\u5E01\u6388\u6743",
    desc: "\u81EA\u52A8\u6295\u5E01\u4F1A\u6D88\u8017\u771F\u5B9E\u786C\u5E01\u3002\u6388\u6743\u53EA\u7ED1\u5B9A\u5F53\u524D\u8D26\u53F7\u4E0E\u4E0B\u65B9\u989D\u5EA6\uFF0C\u968F\u65F6\u53EF\u4EE5\u5173\u95ED\u6216\u8C03\u4F4E\u3002",
    wide: true,
    className: "auto-coin-modal",
    onClose: busy ? () => {} : onClose,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: onClose,
      disabled: busy
    }, "\u53D6\u6D88"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || !preview?.token,
      onClick: onConfirm
    }, busy ? "正在授权…" : `授权每日最多 ${preview?.new_max || 0} 枚`))
  }, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["授权账号", preview?.account_name || "当前账号"], ["每日自动投币上限", `${preview?.old_max ?? 0} 枚 → ${preview?.new_max ?? 0} 枚`], ["选币偏好", preview?.prefer_medals ? "优先关注主播与粉丝牌主播" : "按平台候选选择"], ["同时点赞", preview?.coin_with_like ? "开启（投币时同时给视频点赞）" : "关闭（只投币，不额外点赞）"]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "studio-warning-note"
  }, "\u4ECA\u65E5\u5DF2\u6295\u6570\u91CF\u8BA1\u5165\u4E0A\u9650\u3002\u82E5\u786C\u5E01\u4E0D\u8DB3\u6216\u5019\u9009\u4E0D\u53EF\u7528\uFF0C\u5F53\u6B21\u4F1A\u8DF3\u8FC7\u6216\u90E8\u5206\u6267\u884C\uFF0C\u4E0D\u4F1A\u7A81\u7834\u4E0A\u9650\u3002"));
}
function OnboardingModal({
  accountId,
  accountName,
  initialMembers = [],
  initialMode = "notify",
  initialDaily = false,
  onCancel,
  onComplete,
  busy
}) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState(initialMode === "off" ? "notify" : initialMode);
  const [daily, setDaily] = useState(Boolean(initialDaily));
  const [confirmed, setConfirmed] = useState(false);
  const [startNow, setStartNow] = useState(true);
  const [draft, setDraft] = useState(() => {
    const map = new Map();
    for (const item of initialMembers || []) if (item?.room) map.set(Number(item.room), {
      name: item.name,
      uid: Number(item.uid),
      room: Number(item.room)
    });
    return Array.from(map.values());
  });
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(null);
  const [medals, setMedals] = useState({
    open: false,
    loading: false,
    items: [],
    error: ""
  });
  const [error, setError] = useState("");
  const steps = ["边界说明", "自动化范围", "关注主播", "核对并启动"];
  const addDraft = member => {
    const room = Number(member?.room || member?.room_id);
    const uid = Number(member?.uid);
    const name = String(member?.name || "").trim();
    if (!room || !uid || !name) {
      setError("该用户未开通直播间或资料不完整，无法加入。");
      return;
    }
    if (draft.some(item => item.room === room || item.name === name)) {
      setError(`「${name}」已在草稿列表中。`);
      return;
    }
    setError("");
    setDraft([...draft, {
      name,
      uid,
      room
    }]);
  };
  const searchAnchor = async () => {
    const term = query.trim();
    if (!term || searching) return;
    setSearching(true);
    setError("");
    setFound(null);
    try {
      const result = await call("resolve_member", term, accountId);
      if (!result?.ok) {
        setError(result?.error || "没有找到对应主播");
        return;
      }
      if (Array.isArray(result.candidates) && result.candidates.length) setFound(result.candidates);else if (result.member) addDraft(result.member);
    } catch {
      setError("查找失败，请检查网络后重试");
    } finally {
      setSearching(false);
    }
  };
  const loadMedals = async () => {
    setMedals(current => ({
      ...current,
      open: !current.open
    }));
    if (medals.open || medals.items.length || medals.loading) return;
    setMedals(current => ({
      ...current,
      loading: true,
      error: ""
    }));
    try {
      const result = await call("medals", accountId);
      if (!result?.ok) {
        setMedals({
          open: true,
          loading: false,
          items: [],
          error: result?.error || "暂时无法读取粉丝牌"
        });
        return;
      }
      setMedals({
        open: true,
        loading: false,
        items: result.medals || [],
        error: ""
      });
    } catch {
      setMedals({
        open: true,
        loading: false,
        items: [],
        error: "暂时无法读取粉丝牌"
      });
    }
  };
  const next = () => {
    setError("");
    if (step === 1 && mode === "interact" && !confirmed) {
      setError("选择「观看与互动」前，请勾选确认公开弹幕授权。");
      return;
    }
    if (step < 3) setStep(step + 1);else onComplete({
      mode,
      auto_daily_exp: daily,
      start_now: startNow,
      confirm_interactions: confirmed,
      members: draft
    });
  };
  return /*#__PURE__*/React.createElement(Modal, {
    title: `首次配置 · ${accountName || "新账号"}`,
    desc: `第 ${step + 1} 步 / 共 4 步 · ${steps[step]}。完成前不会自动发送互动或投币。`,
    wide: true,
    className: "onboarding-modal",
    onClose: busy ? () => {} : onCancel,
    actions: /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn ghost",
      onClick: onCancel,
      disabled: busy
    }, "\u7A0D\u540E\u518D\u8BBE\u7F6E"), /*#__PURE__*/React.createElement("span", {
      className: "spacer"
    }), step > 0 && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn",
      onClick: () => setStep(step - 1),
      disabled: busy
    }, "\u4E0A\u4E00\u6B65"), /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "btn primary",
      disabled: busy || step === 1 && mode === "interact" && !confirmed,
      onClick: next
    }, busy ? "正在保存…" : step === 3 ? startNow ? "确认并启动" : "确认保存计划" : "下一步"))
  }, /*#__PURE__*/React.createElement("div", {
    className: "onboarding-dots",
    "aria-hidden": "true"
  }, steps.map((_label, index) => /*#__PURE__*/React.createElement("i", {
    key: index,
    className: index <= step ? "on" : ""
  }))), step === 0 && /*#__PURE__*/React.createElement("div", {
    className: "onboarding-intro"
  }, /*#__PURE__*/React.createElement("div", {
    className: "onboarding-mark"
  }, /*#__PURE__*/React.createElement(Pulse, {
    size: 44
  })), /*#__PURE__*/React.createElement("h4", null, "\u5148\u51B3\u5B9A\u8FB9\u754C\uFF0C\u518D\u8BA9\u8F6F\u4EF6\u66FF\u4F60\u8FD0\u884C"), /*#__PURE__*/React.createElement("p", null, "\u65B0\u767B\u5F55\u7684\u8D26\u53F7\u9ED8\u8BA4\u53EA\u5F00\u542F\u5F00\u64AD\u63D0\u9192\uFF1A\u4E0D\u8FDB\u5165\u76F4\u64AD\u95F4\u3001\u4E0D\u53D1\u5F39\u5E55\u3001\u4E0D\u6295\u5E01\u3002\u63A5\u4E0B\u6765\u56DB\u6B65\u7531\u4F60\u9010\u9879\u786E\u8BA4\u3002"), /*#__PURE__*/React.createElement("div", {
    className: "studio-receipt"
  }, /*#__PURE__*/React.createElement("div", {
    className: "studio-receipt-row"
  }, /*#__PURE__*/React.createElement("span", null, "\u767B\u5F55\u540E\u81EA\u52A8\u770B\u64AD"), /*#__PURE__*/React.createElement("b", null, "\u5426\uFF0C\u9700\u4F60\u9009\u62E9\u5F00\u542F")), /*#__PURE__*/React.createElement("div", {
    className: "studio-receipt-row"
  }, /*#__PURE__*/React.createElement("span", null, "\u81EA\u52A8\u5F39\u5E55 / \u70B9\u8D5E"), /*#__PURE__*/React.createElement("b", null, "\u9700\u660E\u786E\u6388\u6743")), /*#__PURE__*/React.createElement("div", {
    className: "studio-receipt-row"
  }, /*#__PURE__*/React.createElement("span", null, "\u81EA\u52A8\u6295\u5E01"), /*#__PURE__*/React.createElement("b", null, "\u9ED8\u8BA4\u5173\u95ED\uFF0C\u4E4B\u540E\u5355\u72EC\u6388\u6743")))), step === 1 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "plan-option-list",
    role: "radiogroup",
    "aria-label": "\u9996\u6B21\u8FD0\u884C\u8303\u56F4"
  }, STUDIO_MODES.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.key,
    role: "radio",
    "aria-checked": mode === item.key,
    className: `plan-option ${mode === item.key ? "chosen" : ""}`,
    onClick: () => setMode(item.key)
  }, /*#__PURE__*/React.createElement(Icon, {
    name: item.icon,
    size: 18
  }), /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.label), /*#__PURE__*/React.createElement("small", null, item.desc)), mode === item.key && /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 15
  })))), /*#__PURE__*/React.createElement("div", {
    className: "studio-switch-row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "\u6BCF\u65E5\u7B7E\u5230"), /*#__PURE__*/React.createElement("small", null, "\u6BCF\u5929\u81EA\u52A8\u5B8C\u6210\u767B\u5F55\u3001\u89C2\u770B\u548C\u5206\u4EAB\uFF08\u6700\u591A +15 \u7ECF\u9A8C\uFF09\uFF0C\u4E0D\u6295\u5E01\u3002")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u5F00\u542F\u6BCF\u65E5\u7B7E\u5230",
    checked: daily,
    onChange: setDaily
  })), mode === "interact" && /*#__PURE__*/React.createElement("label", {
    className: "studio-confirm-check"
  }, /*#__PURE__*/React.createElement("input", {
    type: "checkbox",
    checked: confirmed,
    onChange: event => setConfirmed(event.target.checked)
  }), /*#__PURE__*/React.createElement("span", null, "\u6211\u786E\u8BA4\u5141\u8BB8\u5411\u5173\u6CE8\u76F4\u64AD\u95F4\u53D1\u9001\u65E5\u5E38\u77ED\u53E5\u5F39\u5E55\u5E76\u4F69\u6234\u7C89\u4E1D\u724C\u3002", /*#__PURE__*/React.createElement("small", null, "\u76F4\u64AD\u70B9\u8D5E\u4E0D\u81EA\u52A8\u5F00\u542F\uFF0C\u4ECD\u9700\u624B\u52A8\u786E\u8BA4\u3002")))), step === 2 && /*#__PURE__*/React.createElement("div", {
    className: "onboarding-members"
  }, /*#__PURE__*/React.createElement("form", {
    className: "field-row",
    onSubmit: event => {
      event.preventDefault();
      searchAnchor();
    }
  }, /*#__PURE__*/React.createElement("input", {
    className: "input",
    value: query,
    onChange: event => setQuery(event.target.value),
    placeholder: "\u8F93\u5165\u4E3B\u64AD\u6635\u79F0\u3001\u623F\u95F4\u53F7\u6216\u94FE\u63A5",
    "aria-label": "\u67E5\u627E\u4E3B\u64AD\u52A0\u5165\u8349\u7A3F",
    disabled: searching
  }), /*#__PURE__*/React.createElement("button", {
    type: "submit",
    className: "btn",
    disabled: searching || !query.trim()
  }, searching ? "查找中…" : "查找并加入"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn",
    onClick: loadMedals
  }, "\u7C89\u4E1D\u724C")), found && /*#__PURE__*/React.createElement("div", {
    className: "onboarding-found-list"
  }, found.map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.uid,
    className: "btn sm",
    disabled: !item.room,
    onClick: () => {
      addDraft(item);
      setFound(null);
    }
  }, "+ ", item.name, "\uFF08", item.room ? `房间 ${item.room}` : "无直播间", "\uFF09"))), medals.open && /*#__PURE__*/React.createElement("div", {
    className: "onboarding-medal-box"
  }, medals.loading ? /*#__PURE__*/React.createElement("span", {
    className: "studio-muted-note"
  }, "\u6B63\u5728\u8BFB\u53D6\u7C89\u4E1D\u724C\u2026") : medals.error ? /*#__PURE__*/React.createElement("span", {
    className: "field-error"
  }, medals.error) : medals.items.slice(0, 20).map(item => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: item.uid,
    className: "onboarding-medal-item",
    onClick: () => addDraft(item)
  }, /*#__PURE__*/React.createElement("span", null, item.name || item.medal_name), /*#__PURE__*/React.createElement("small", null, item.medal_name, " Lv.", item.level), /*#__PURE__*/React.createElement("b", null, "+ \u52A0\u5165")))), /*#__PURE__*/React.createElement("div", {
    className: "candidate-pick-head"
  }, /*#__PURE__*/React.createElement("b", null, "\u5173\u6CE8\u8349\u7A3F (", draft.length, ")"), /*#__PURE__*/React.createElement("small", null, "\u5B8C\u6210\u914D\u7F6E\u65F6\u52A0\u5165\u5173\u6CE8\u5217\u8868\uFF1B\u672A\u6DFB\u52A0\u4E5F\u53EF\u5148\u542F\u52A8\u7A7A\u8BA1\u5212")), /*#__PURE__*/React.createElement("div", {
    className: "onboarding-draft-list"
  }, draft.length ? draft.map(item => /*#__PURE__*/React.createElement("div", {
    key: item.room,
    className: "onboarding-draft-item"
  }, /*#__PURE__*/React.createElement("span", {
    className: "grow"
  }, /*#__PURE__*/React.createElement("b", null, item.name), /*#__PURE__*/React.createElement("small", null, "\u623F\u95F4 ", item.room, " \xB7 UID ", item.uid)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn ghost sm",
    onClick: () => setDraft(draft.filter(entry => entry.room !== item.room))
  }, "\u79FB\u9664"))) : /*#__PURE__*/React.createElement("div", {
    className: "studio-muted-note"
  }, "\u5C1A\u672A\u9009\u62E9\u4E3B\u64AD\u3002\u4F60\u53EF\u4EE5\u5148\u53EA\u5F00\u542F\u8D26\u53F7\u8BA1\u5212\uFF0C\u7A0D\u540E\u518D\u6DFB\u52A0\u4E3B\u64AD\u3002"))), step === 3 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement(Receipt, {
    pairs: [["当前账号", accountName || accountId], ["关注主播", draft.length ? `${draft.map(item => item.name).join("、")}（共 ${draft.length} 位）` : "暂不添加"], ["直播计划", studioModeLabel(mode)], ["公开发言", mode === "interact" ? "允许按需发送日常短句并点亮粉丝牌" : "不发送"], ["每日签到", daily ? "开启登录、观看、分享（不投币）" : "关闭"], ["自动点赞 / 投币", "均关闭"]]
  }), /*#__PURE__*/React.createElement("div", {
    className: "studio-switch-row"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("b", null, "\u4FDD\u5B58\u540E\u7ACB\u5373\u542F\u52A8"), /*#__PURE__*/React.createElement("small", null, startNow ? "按上方范围开始后台计划。" : "仅保存配置，保持当前运行状态。")), /*#__PURE__*/React.createElement(Switch, {
    label: "\u4FDD\u5B58\u540E\u7ACB\u5373\u542F\u52A8",
    checked: startNow,
    onChange: setStartNow
  })), /*#__PURE__*/React.createElement("div", {
    className: "studio-inline-note"
  }, "\u5173\u95ED\u7A97\u53E3\u540E\u7A0B\u5E8F\u4F1A\u7559\u5728\u7CFB\u7EDF\u6258\u76D8\u6309\u6B64\u8BA1\u5212\u8FD0\u884C\u3002\u968F\u65F6\u53EF\u5728\u9876\u90E8\u300C\u8BA1\u5212\u300D\u6216\u8BBE\u7F6E\u4E2D\u6682\u505C\u672C\u53F7\u5168\u90E8\u81EA\u52A8\u4EFB\u52A1\u3002")), error && /*#__PURE__*/React.createElement("div", {
    className: "field-error",
    role: "alert"
  }, error));
}
function ActivityPanel({
  viewId,
  accounts = [],
  initialFilters = {},
  onBack,
  onOpenRoom
}) {
  const [accountFilter, setAccountFilter] = useState(initialFilters.accountId || viewId || "all");
  const [roomFilter, setRoomFilter] = useState(initialFilters.room ? String(initialFilters.room) : "");
  const [dayFilter, setDayFilter] = useState(initialFilters.day || "");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const seq = useRef(0);
  useEffect(() => {
    setAccountFilter(initialFilters.accountId || viewId || "all");
  }, [viewId]);
  useEffect(() => {
    if (initialFilters.room) setRoomFilter(String(initialFilters.room));
    if (initialFilters.day) setDayFilter(initialFilters.day);
  }, [initialFilters.room, initialFilters.day]);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const currentSeq = ++seq.current;
      setLoading(true);
      setError("");
      const targets = accountFilter && accountFilter !== "all" ? [accountFilter] : accounts.length ? accounts.map(item => item.id) : [viewId].filter(Boolean);
      if (!targets.length) {
        setEvents([]);
        setLoading(false);
        return;
      }
      try {
        const filters = {
          room: roomFilter.trim(),
          day: dayFilter,
          source: sourceFilter,
          status: statusFilter
        };
        const results = await Promise.all(targets.map(id => call("activity_log", filters, id)));
        if (cancelled || currentSeq !== seq.current) return;
        const failed = results.find(item => item && item.ok === false);
        if (failed) {
          setError(failed.error || "运行记录读取失败");
          setEvents([]);
          return;
        }
        const merged = results.flatMap((result, index) => (result.events || []).map(item => ({
          ...item,
          account_id: item.account_id || targets[index]
        })));
        merged.sort((a, b) => (b.ts || 0) - (a.ts || 0));
        setEvents(merged.slice(0, 160));
      } catch {
        if (!cancelled) setError("暂时无法读取运行记录");
      } finally {
        if (!cancelled && currentSeq === seq.current) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountFilter, roomFilter, dayFilter, sourceFilter, statusFilter, accounts, viewId]);
  const statusMeta = {
    confirmed: {
      label: "已确认",
      cls: "live"
    },
    waiting: {
      label: "待确认",
      cls: ""
    },
    failed: {
      label: "未完成",
      cls: "warn"
    }
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "activity-panel"
  }, /*#__PURE__*/React.createElement("div", {
    className: "activity-head"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h2", {
    className: "sr-only"
  }, "\u8FD0\u884C\u8BB0\u5F55"), /*#__PURE__*/React.createElement("p", null, "\u672C\u5730\u8BB0\u5F55\u533A\u5206\u300C\u5DF2\u63D0\u4EA4\u5F85\u786E\u8BA4\u300D\u4E0E\u300C\u5E73\u53F0\u5DF2\u786E\u8BA4\u300D\uFF0C\u4E0D\u4F1A\u628A\u63D0\u4EA4\u7B49\u540C\u4E8E\u5230\u8D26\u3002")), onBack && /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "btn sm",
    onClick: onBack
  }, "\u8FD4\u56DE")), /*#__PURE__*/React.createElement("div", {
    className: "activity-filters"
  }, /*#__PURE__*/React.createElement("label", null, "\u8D26\u53F7", /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: accountFilter,
    onChange: e => setAccountFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8\u8D26\u53F7"), accounts.map(item => /*#__PURE__*/React.createElement("option", {
    key: item.id,
    value: item.id
  }, item.name)), accountFilter !== "all" && !accounts.some(item => item.id === accountFilter) && /*#__PURE__*/React.createElement("option", {
    value: accountFilter
  }, "\u5F53\u524D\u8D26\u53F7"))), /*#__PURE__*/React.createElement("label", null, "\u623F\u95F4\u53F7", /*#__PURE__*/React.createElement("input", {
    className: "input",
    value: roomFilter,
    onChange: e => setRoomFilter(e.target.value),
    placeholder: "\u5168\u90E8\u623F\u95F4",
    inputMode: "numeric"
  })), /*#__PURE__*/React.createElement("label", null, "\u65E5\u671F", /*#__PURE__*/React.createElement("input", {
    type: "date",
    className: "input",
    value: dayFilter,
    onChange: e => setDayFilter(e.target.value)
  })), /*#__PURE__*/React.createElement("label", null, "\u6765\u6E90", /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: sourceFilter,
    onChange: e => setSourceFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8\u6765\u6E90"), /*#__PURE__*/React.createElement("option", {
    value: "auto"
  }, "\u81EA\u52A8"), /*#__PURE__*/React.createElement("option", {
    value: "manual"
  }, "\u624B\u52A8"))), /*#__PURE__*/React.createElement("label", null, "\u7ED3\u679C", /*#__PURE__*/React.createElement("select", {
    className: "input",
    value: statusFilter,
    onChange: e => setStatusFilter(e.target.value)
  }, /*#__PURE__*/React.createElement("option", {
    value: "all"
  }, "\u5168\u90E8\u7ED3\u679C"), /*#__PURE__*/React.createElement("option", {
    value: "attention"
  }, "\u9700\u5173\u6CE8"), /*#__PURE__*/React.createElement("option", {
    value: "waiting"
  }, "\u5F85\u786E\u8BA4"), /*#__PURE__*/React.createElement("option", {
    value: "confirmed"
  }, "\u5DF2\u786E\u8BA4")))), error && /*#__PURE__*/React.createElement("div", {
    className: "banner",
    role: "alert"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "alert",
    size: 14
  }), /*#__PURE__*/React.createElement("span", null, error)), loading ? /*#__PURE__*/React.createElement("div", {
    className: "empty card"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "refresh",
    size: 20,
    className: "spin"
  }), /*#__PURE__*/React.createElement("span", null, "\u6B63\u5728\u6574\u7406\u672C\u5730\u8BB0\u5F55\u2026")) : events.length ? /*#__PURE__*/React.createElement("div", {
    className: "activity-list card"
  }, events.map(item => {
    const meta = statusMeta[item.status] || {
      label: item.attention ? "需关注" : "记录",
      cls: item.attention ? "warn" : "muted"
    };
    const accName = accountNameOf(accounts, item.account_id);
    return /*#__PURE__*/React.createElement("article", {
      key: `${item.account_id}-${item.id}`,
      className: `activity-row ${item.attention ? "attention" : ""}`
    }, /*#__PURE__*/React.createElement("div", {
      className: "activity-time"
    }, /*#__PURE__*/React.createElement("time", null, absoluteTime(item.ts)), /*#__PURE__*/React.createElement("span", null, item.source === "manual" ? "手动" : "自动", " \xB7 ", accName)), /*#__PURE__*/React.createElement("div", {
      className: "activity-body"
    }, /*#__PURE__*/React.createElement("div", {
      className: "activity-title-row"
    }, /*#__PURE__*/React.createElement("strong", null, item.title), item.count > 1 && /*#__PURE__*/React.createElement("span", {
      className: "mini-tag"
    }, "\u5408\u5E76 ", item.count, " \u6B21"), /*#__PURE__*/React.createElement("span", {
      className: `pill ${item.attention ? "warn" : meta.cls}`
    }, item.attention ? "需关注" : meta.label)), item.detail && /*#__PURE__*/React.createElement("p", null, item.detail), /*#__PURE__*/React.createElement("div", {
      className: "activity-meta-row"
    }, /*#__PURE__*/React.createElement("span", null, item.room ? `房间 ${item.room}${item.name ? ` · ${item.name}` : ""}` : "账号级记录"), item.room && onOpenRoom && /*#__PURE__*/React.createElement("button", {
      type: "button",
      className: "link-btn",
      onClick: () => onOpenRoom(item.room, item.account_id)
    }, "\u67E5\u770B\u623F\u95F4 \u2192"))));
  })) : /*#__PURE__*/React.createElement("div", {
    className: "empty card"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "list",
    size: 24
  }), /*#__PURE__*/React.createElement("strong", null, "\u6CA1\u6709\u7B26\u5408\u6761\u4EF6\u7684\u8FD0\u884C\u8BB0\u5F55"), /*#__PURE__*/React.createElement("span", null, "\u8C03\u6574\u7B5B\u9009\u6761\u4EF6\uFF0C\u6216\u7B49\u5F85\u540E\u53F0\u4EA7\u751F\u7B2C\u4E00\u6761\u8FD0\u884C\u8BB0\u5F55\u3002")));
}
Object.assign(window, {
  BrandMarkButton,
  StudioHeader,
  AccountPlanModal,
  CoinPreviewModal,
  DailyPreviewModal,
  RoomTaskPreviewModal,
  AutoCoinAuthModal,
  OnboardingModal,
  ActivityPanel,
  studioModeLabel,
  Receipt
});
})();
