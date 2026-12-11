// Free trial -> one-time unlock. No subscription, no ads.
// OFF unless the build sets window.GF_PAYWALL = true (store builds) or the URL has ?paywall=1 (preview).
//
// Apple 3.1.1: a non-subscription app may offer a time-based trial ONLY via a $0 Non-Consumable named
// "7-Day Trial", and BEFORE the trial starts the app must state its duration, what stops working when
// it ends, and the price to keep using it. So the trial never starts silently: the user taps
// "Start free trial" on a screen that says all three.
//
// The store itself is reached through window.GFStore (store-bridge.js, native builds only), looked up
// LAZILY on every use because the bridge loads after this file:
//   price() -> Promise<string>   owned() -> Promise<bool>   buy() / restore() -> Promise<bool>
//   hasTrialIAP (iOS)  trialStart() -> Promise<ms|null>   startTrial() -> Promise<ms>
// Android has no $0 trial product, so its trial date is local (first tap of "Start free trial").
(function () {
  var ON = window.GF_PAYWALL === true || /[?&]paywall=1/.test(location.search);
  var DAYS = window.GF_TRIAL_DAYS || 7;
  var KEY_START = "gf_trial_start", KEY_OWNED = "gf_unlocked";
  var FALLBACK_PRICE = window.GF_PRICE_LABEL || "$2.99";
  var trialStartMs = null;   // resolved start (store or local); null = trial not started

  function S() { return window.GFStore || null; }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function localStart() { var s = parseInt(get(KEY_START) || "0", 10); return s || null; }
  function daysLeft() { if (!trialStartMs) return DAYS; return Math.max(0, Math.ceil((trialStartMs + DAYS * 864e5 - Date.now()) / 864e5)); }
  function expired() { return !!trialStartMs && daysLeft() <= 0; }
  function unlockedOrTrial() { return unlocked() || (!!trialStartMs && !expired()); }
  function unlocked() { return get(KEY_OWNED) === "1"; }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function appName() { return window.GF_APP_NAME || "the app"; }
  function priceP() { var s = S(); return (s && s.price) ? s.price().then(function (p) { return p || FALLBACK_PRICE; }).catch(function () { return FALLBACK_PRICE; }) : Promise.resolve(FALLBACK_PRICE); }

  var FEATURES = [
    "Every game today and this week, across every major league",
    "The exact app to open, matched to the services you pay for",
    "NFL regional and streaming-exclusive warnings, in plain words",
    "Reminders before your teams play"
  ];

  function shell(id) {
    var old = document.getElementById("paywall"); if (old) old.remove();
    var bg = el("div", "pw-bg"); bg.id = "paywall";
    var box = el("div", "pw"); bg.appendChild(box);
    document.body.appendChild(bg);
    return { bg: bg, box: box, close: function () {
      bg.remove(); banner();
      if (window.__GF_FIRST_RUN && unlockedOrTrial()) { window.__GF_FIRST_RUN = false; if (window.GFOpenSettings) window.GFOpenSettings(); }
    } };
  }
  function featureList(box) { var ul = el("ul", "pw-list"); FEATURES.forEach(function (t) { ul.appendChild(el("li", null, t)); }); box.appendChild(ul); }
  function legal(box, text) {
    var l = el("div", "pw-legal");
    var base = window.GF_LEGAL_BASE || "";
    l.appendChild(document.createTextNode(text + " Not affiliated with any league, team, network or streaming service. "));
    if (base) { l.insertAdjacentHTML("beforeend", '<a href="' + base + 'terms.html" target="_blank" rel="noopener">Terms</a> · <a href="' + base + 'privacy.html" target="_blank" rel="noopener">Privacy</a>'); }
    box.appendChild(l);
  }

  // ---- 1) Before the trial: say duration, what locks, and the price (Apple 3.1.1).
  function introScreen() {
    var w = shell(); var box = w.box;
    box.appendChild(el("div", "pw-badge", DAYS + "-day free trial"));
    box.appendChild(el("h2", "pw-h", "Try " + appName() + " free for " + DAYS + " days"));
    var p = el("p", "pw-p", ""); box.appendChild(p);
    featureList(box);
    var start = el("button", "pw-buy", "Start " + DAYS + "-day free trial");
    var msg = el("div", "pw-msg", "");
    priceP().then(function (price) {
      p.textContent = "Free for " + DAYS + " days. After that, game listings and watch links lock until you unlock the app with a one-time purchase of " + price + ". No subscription, no automatic charge.";
    });
    start.onclick = function () {
      var s = S();
      if (s && s.hasTrialIAP && s.startTrial) {
        start.disabled = true; msg.textContent = "Opening the App Store…";
        s.startTrial().then(function (ms) { start.disabled = false; if (ms) { trialStartMs = ms; set(KEY_START, String(ms)); w.close(); } else msg.textContent = "Trial not started."; })
          .catch(function () { start.disabled = false; msg.textContent = "Couldn't reach the App Store. Try again."; });
      } else {
        trialStartMs = Date.now(); set(KEY_START, String(trialStartMs)); w.close();
      }
    };
    box.appendChild(start);
    var buyNow = el("button", "pw-link", "Already sure? Unlock now"); buyNow.onclick = function () { unlockScreen(); }; box.appendChild(buyNow);
    var restore = el("button", "pw-link", "Restore purchase"); restore.onclick = function () { doRestore(msg, w); }; box.appendChild(restore);
    box.appendChild(msg);
    legal(box, "The trial is free; nothing is charged when it ends.");
  }

  // ---- 2) Unlock (during the trial from the banner, or required once it ends).
  function unlockScreen() {
    var w = shell(); var box = w.box; var isExp = expired();
    box.appendChild(el("div", "pw-badge", isExp ? "Your free trial has ended" : (daysLeft() + " day" + (daysLeft() === 1 ? "" : "s") + " left in your free trial")));
    box.appendChild(el("h2", "pw-h", "Unlock " + appName()));
    box.appendChild(el("p", "pw-p", "One payment. No subscription, no ads, no account."));
    featureList(box);
    var buy = el("button", "pw-buy", "Unlock"); var priceSpan = el("span", "pw-price", ""); buy.appendChild(priceSpan);
    priceP().then(function (p) { priceSpan.textContent = " · " + p + " one-time"; });
    var msg = el("div", "pw-msg", "");
    buy.onclick = function () {
      var s = S();
      if (!s) { msg.textContent = "Purchases work in the App Store / Google Play version."; return; }
      buy.disabled = true; msg.textContent = "Opening the store…";
      s.buy().then(function (ok) { buy.disabled = false; if (ok) { set(KEY_OWNED, "1"); w.close(); } else msg.textContent = "Purchase not completed."; })
        .catch(function () { buy.disabled = false; msg.textContent = "Something went wrong. Try again."; });
    };
    box.appendChild(buy);
    var restore = el("button", "pw-link", "Restore purchase"); restore.onclick = function () { doRestore(msg, w); }; box.appendChild(restore);
    if (!isExp) { var later = el("button", "pw-link", "Keep using the free trial"); later.onclick = w.close; box.appendChild(later); }
    box.appendChild(msg);
    legal(box, "One-time purchase, charged to your App Store / Google Play account.");
  }

  function doRestore(msg, w) {
    var s = S();
    if (!s) { msg.textContent = "Restore works in the App Store / Google Play version."; return; }
    msg.textContent = "Checking…";
    s.restore().then(function (ok) { if (ok) { set(KEY_OWNED, "1"); w.close(); } else msg.textContent = "No previous purchase found on this account."; })
      .catch(function () { msg.textContent = "Couldn't reach the store. Try again."; });
  }

  // Slim bar under the header while the trial runs.
  function banner() {
    var c = document.getElementById("trialchip");
    if (unlocked() || !trialStartMs) { if (c) c.remove(); return; }
    if (!c) { c = el("button", "trialchip"); c.id = "trialchip"; var sh = document.querySelector(".subhead"); if (sh) sh.insertBefore(c, sh.firstChild); }
    var d = daysLeft(); c.innerHTML = "";
    c.appendChild(el("span", "tc-l", d > 0 ? ("Free trial · " + d + " day" + (d === 1 ? "" : "s") + " left") : "Your free trial has ended"));
    c.appendChild(el("span", "tc-r", "Unlock ›"));
    c.onclick = unlockScreen;
  }

  function decide() {
    if (unlocked()) { banner(); return; }
    if (!trialStartMs) { introScreen(); return; }
    banner();
    if (expired()) unlockScreen();
  }

  // Wait briefly for the native store bridge (it loads after this file), then resolve entitlement + trial.
  function boot() {
    var tries = 0;
    (function wait() {
      var s = S();
      if (!s && window.GF_NATIVE && tries++ < 20) { setTimeout(wait, 150); return; }
      if (!s) { trialStartMs = localStart(); decide(); return; }
      Promise.all([
        s.owned ? s.owned().catch(function () { return false; }) : false,
        (s.hasTrialIAP && s.trialStart) ? s.trialStart().catch(function () { return null; }) : null
      ]).then(function (r) {
        if (r[0]) set(KEY_OWNED, "1");
        trialStartMs = r[1] || localStart();
        decide();
      });
    })();
  }

  window.GFPaywall = { show: function () { trialStartMs ? unlockScreen() : introScreen(); }, daysLeft: daysLeft, unlocked: unlocked };
  if (!ON) return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && !unlocked() && expired() && !document.getElementById("paywall")) unlockScreen();
  });
})();
