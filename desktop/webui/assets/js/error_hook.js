window.__errs = [];
function __pushClientErr(text) {
  var msg = String(text || "").slice(0, 500);
  if (!msg) return;
  window.__errs.push(msg);
  window.__errs = window.__errs.slice(-20);
  if (typeof window.__reportClientError === "function") {
    window.__reportClientError(msg);
  }
}
window.addEventListener("error", function (event) {
  __pushClientErr(String(event.message) + " @ " + String(event.filename || "").split("/").pop() + ":" + event.lineno);
});
window.addEventListener("unhandledrejection", function (event) {
  __pushClientErr("rejection: " + String((event.reason && event.reason.message) || event.reason));
});
