// GAME FINDER phone app. Pure vanilla JS, no build step. Reads data/games.json.
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = function (t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  // Public build (GitHub Pages) sets window.GF_PUBLIC and serves data/ beside index.html.
  var PUBLIC = !!window.GF_PUBLIC;
  /*BETS:BEGIN*/
  // Optional organizer module. Store builds (GF_BETS=0) strip every BETS block at build time.
  var BETS = (window.GF_BETS !== false);
  if (!BETS) { try { var _bt = document.querySelector('[data-v="bets"]'); if (_bt) _bt.style.display = "none"; } catch (e) {} }
  /*BETS:END*/
  var BASE = /\/app\//.test(location.pathname) ? "../" : "./";
  var DATA = BASE + "data/games.json";
  // Apply the configurable app name (config.js) to the title + header, so renaming is one-string.
  (function () { var n = window.GF_APP_NAME; if (!n) return; try { document.title = n; var h = document.getElementById("appName"); if (h) h.textContent = n; } catch (e) {} })();

  var store = {
    get services() { return load("gf_services", []); },
    set services(v) { save("gf_services", v); },
    get groups() { return load("gf_groups", []); },
    set groups(v) { save("gf_groups", v); },
    get leagues() { return load("gf_leagues", []); },
    set leagues(v) { save("gf_leagues", v); },
    get teams() { return load("gf_teams", []); },
    set teams(v) { save("gf_teams", v); },
    get fav() { return load("gf_fav", []); },
    set fav(v) { save("gf_fav", v); },
    get seen() { return load("gf_seen", false); },
    set seen(v) { save("gf_seen", v); },
    /*BETS:BEGIN*/get bets() { return load("gf_bets", []); },
    set bets(v) { save("gf_bets", v); },/*BETS:END*/
    get ageOk() { return load("gf_age_ok", false); },
    set ageOk(v) { save("gf_age_ok", v); }
  };
  function load(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var state = { view: "foryou", group: "All", mine: false, q: "", data: null, open: {}, titles: [], focus: null, showOther: false };
  var SVC = [];


  // Data: the live copy from our server (GF_DATA_BASE, set at build time) when reachable, else the
  // copy bundled in the app. Whichever is newer wins, so an offline first open still works.
  function getJSON(url, ms) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, ms || 8000) : null;
    return fetch(url, { cache: "no-store", signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (t) clearTimeout(t); if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function loadData() {
    var remote = window.GF_DATA_BASE ? getJSON(window.GF_DATA_BASE.replace(/\/?$/, "/") + "games.json", 8000).catch(function () { return null; }) : Promise.resolve(null);
    var local = getJSON(DATA, 8000).catch(function () { return null; });
    return Promise.all([remote, local]).then(function (r) {
      var a = r[0], b = r[1];
      if (a && b) return (a.generated || "") >= (b.generated || "") ? a : b;
      if (a || b) return a || b;
      throw new Error("no data");
    });
  }
  // Coming back to the app after a while: quietly pull the newest data.
  var lastLoad = Date.now();
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || !state.data || Date.now() - lastLoad < 15 * 60 * 1000) return;
    lastLoad = Date.now();
    loadData().then(function (d) {
      if ((d.generated || "") > (state.data.generated || "")) {
        state.data = d; SVC = d.services || [];
        if (window.GF_NATIVE) window.__GF_GAMES__ = d.games;
        render();
      }
    }).catch(function () {});
  });

  loadData().then(function (d) {
    state.data = d; SVC = d.services || [];
    if (window.GF_NATIVE) window.__GF_GAMES__ = d.games;   // let native.js schedule game reminders
    buildSettings(); buildGroups(); render();
    // First run: offer Setup, but never steal focus while the user is already typing a search.
    if (!store.seen) {
      store.seen = true; $("#welcome").hidden = false;
      // With the paywall on, the trial screen goes first and opens Setup when it closes.
      if (window.GF_PAYWALL === true || /[?&]paywall=1/.test(location.search)) window.__GF_FIRST_RUN = true;
      else if (!state.q && document.activeElement !== $("#q")) openSettings();
    }
  }).catch(function (e) {
    $("#list").innerHTML = '<div class="empty">Couldn\'t load the schedule.<br>Check your connection and reopen the app.</div>';
  });


  // ---- header controls
  $("#views").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.view = b.dataset.v; state.focus = null; syncSeg(); render(); window.scrollTo(0, 0);
  });
  function syncSeg() { [].forEach.call($("#views").children, function (b) { var on = b.dataset.v === state.view; b.classList.toggle("on", on); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", on ? "true" : "false"); }); }
  $("#q").addEventListener("input", function (e) { state.q = e.target.value.trim().toLowerCase(); render(); });
  $("#mineBtn").addEventListener("click", function () {
    state.mine = !state.mine; this.setAttribute("aria-pressed", state.mine); this.classList.toggle("on", state.mine); render();
  });
  $("#setBtn").addEventListener("click", openSettings);
  $("#doneBtn").addEventListener("click", function () { store.seen = true; $("#settings").close(); render(); });

  function buildGroups() {
    var groups = ["All"]; var seen = {};
    (state.data.games || []).forEach(function (g) { if (!seen[g.group]) { seen[g.group] = 1; groups.push(g.group); } });
    // Biggest US sports first, niche last (feed order is just whatever came back first).
    var ORDER = ["All", "Football", "Basketball", "Baseball", "Hockey", "Soccer", "Fights", "Racing", "Golf", "Tennis"];
    groups.sort(function (a, b) {
      var ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a === "Other") - (b === "Other") || a.localeCompare(b);
    });
    var box = $("#groups"); box.innerHTML = "";
    groups.forEach(function (gr) {
      var c = el("button", "chip" + (gr === state.group ? " on" : ""), gr);
      c.onclick = function () { state.group = gr; buildGroups(); render(); };
      box.appendChild(c);
    });
  }

  // ---- time helpers (local to the device)
  // ---- time zone layer ----
  // All times render in the user's chosen city's zone (or their device zone if "use my location"
  // is on / no city set). Dates are compared IN THAT ZONE, never UTC — that's the root-cause fix.
  function deviceTz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return "America/Los_Angeles"; } }
  function activeTz() { if (load("gf_use_location", false)) return deviceTz(); var c = load("gf_city", null); return (c && c.tz) || deviceTz(); }
  function ymdInTz(d, tz) { try { return d.toLocaleDateString("en-CA", { timeZone: tz }); } catch (e) { return d.toISOString().slice(0, 10); } }
  function tzShort(tz) { try { return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find(function (p) { return p.type === "timeZoneName"; }).value; } catch (e) { return ""; } }

  // Curated cities for search; plus the full IANA list from the browser as a fallback.
  var CITIES = [
    ["Los Angeles", "America/Los_Angeles"], ["San Francisco", "America/Los_Angeles"], ["San Diego", "America/Los_Angeles"],
    ["Seattle", "America/Los_Angeles"], ["Las Vegas", "America/Los_Angeles"], ["Portland", "America/Los_Angeles"],
    ["Denver", "America/Denver"], ["Phoenix", "America/Phoenix"], ["Salt Lake City", "America/Denver"],
    ["Chicago", "America/Chicago"], ["Dallas", "America/Chicago"], ["Houston", "America/Chicago"], ["Minneapolis", "America/Chicago"],
    ["Kansas City", "America/Chicago"], ["New Orleans", "America/Chicago"], ["Nashville", "America/Chicago"], ["St. Louis", "America/Chicago"],
    ["New York", "America/New_York"], ["Boston", "America/New_York"], ["Philadelphia", "America/New_York"], ["Washington DC", "America/New_York"],
    ["Miami", "America/New_York"], ["Atlanta", "America/New_York"], ["Detroit", "America/New_York"], ["Cleveland", "America/New_York"],
    ["Pittsburgh", "America/New_York"], ["Tampa", "America/New_York"], ["Charlotte", "America/New_York"], ["Orlando", "America/New_York"],
    ["Honolulu", "Pacific/Honolulu"], ["Anchorage", "America/Anchorage"],
    ["Toronto", "America/Toronto"], ["Montreal", "America/Toronto"], ["Vancouver", "America/Vancouver"], ["Mexico City", "America/Mexico_City"],
    ["London", "Europe/London"], ["Dublin", "Europe/Dublin"], ["Paris", "Europe/Paris"], ["Madrid", "Europe/Madrid"], ["Barcelona", "Europe/Madrid"],
    ["Lisbon", "Europe/Lisbon"], ["Rome", "Europe/Rome"], ["Milan", "Europe/Rome"], ["Berlin", "Europe/Berlin"], ["Munich", "Europe/Berlin"],
    ["Amsterdam", "Europe/Amsterdam"], ["Brussels", "Europe/Brussels"], ["Zurich", "Europe/Zurich"], ["Vienna", "Europe/Vienna"],
    ["Athens", "Europe/Athens"], ["Istanbul", "Europe/Istanbul"], ["Moscow", "Europe/Moscow"], ["Dubai", "Asia/Dubai"],
    ["Riyadh", "Asia/Riyadh"], ["Mumbai", "Asia/Kolkata"], ["Bangkok", "Asia/Bangkok"], ["Singapore", "Asia/Singapore"],
    ["Hong Kong", "Asia/Hong_Kong"], ["Shanghai", "Asia/Shanghai"], ["Tokyo", "Asia/Tokyo"], ["Seoul", "Asia/Seoul"],
    ["Sydney", "Australia/Sydney"], ["Melbourne", "Australia/Melbourne"], ["Auckland", "Pacific/Auckland"],
    ["São Paulo", "America/Sao_Paulo"], ["Buenos Aires", "America/Argentina/Buenos_Aires"], ["Bogotá", "America/Bogota"], ["Lima", "America/Lima"],
    ["Johannesburg", "Africa/Johannesburg"], ["Cairo", "Africa/Cairo"], ["Lagos", "Africa/Lagos"]
  ];

  function parse(s) { return s ? new Date(s) : null; }
  function fmtTime(d) { var tz = activeTz(); try { return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tz }) + " " + tzShort(tz); } catch (e) { return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } }
  // "Sun 10:00 AM PST" unless it's today ("10:00 AM PST") - a card must never hide WHICH day it is.
  function whenLabel(g) {
    var t = fmtTimeG(g), dk = fmtDayG(g);
    if (dk === "Today") return t;
    if (dk === "Tomorrow" || dk === "Yesterday") return dk + " · " + t;
    try { return new Date(g.start).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone: activeTz() }) + " · " + t; } catch (e) { return t; }
  }
  function fmtTimeG(g) { return g.time_tbd ? "Time TBD" : fmtTime(new Date(g.start)); }
  function dayKeyG(g) { return ymdInTz(new Date(g.start), activeTz()); }
  function dayKeyNow() { return ymdInTz(new Date(), activeTz()); }
  function fmtDayG(g) {
    var tz = activeTz(), gd = ymdInTz(new Date(g.start), tz), nd = ymdInTz(new Date(), tz);
    var diff = Math.round((Date.parse(gd + "T00:00:00Z") - Date.parse(nd + "T00:00:00Z")) / 864e5);
    if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow"; if (diff === -1) return "Yesterday";
    try { return new Date(g.start).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric", timeZone: tz }); }
    catch (e) { return new Date(g.start).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }); }
  }
  // Live for DISPLAY - guards against a game stuck "in" long after it actually ended (see live.js
  // isLive). Everything user-facing uses this, never the raw status, so stale data can't show LIVE.
  function liveNow(g) { return window.GFLive ? GFLive.isLive(g) : g.status === "in"; }
  // Does this game have a real US watch option (not just a "Network TBA" placeholder)? Games with
  // none are sunk into a collapsed "Other events" group so they don't flood Today/week.
  function hasListing(g) { return !!(g.watch && g.watch.some(function (w) { return w && !w.tba; })); }
  // Services that are free to use (so a button for them reads "free", not "subscription").
  var FREE_SVC = { antenna: 1, tubi: 1, pluto: 1, rokuchannel: 1, roku: 1, fandango: 1, youtube: 1, nwslplus: 1, freevee: 1, vix: 1, kanopy: 1 };
  // Weekday + 24h hour of a game in US Eastern (NFL windows are defined in ET).
  function etParts(iso) {
    try {
      var f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false });
      var o = {}; f.formatToParts(new Date(iso)).forEach(function (p) { o[p.type] = p.value; });
      return { wd: o.weekday, hr: parseInt(o.hour, 10) };
    } catch (e) { return {}; }
  }
  // A CBS/FOX Sunday-afternoon NFL game is REGIONAL: the network's stream app (Paramount+/Fox One)
  // only carries the ONE game picked for the viewer's market, so "watch in the app" misleads for
  // out-of-market games. National windows (SNF/MNF/TNF, NFL Net) play everywhere.
  function nflRegional(g, net) {
    if (g.league !== "nfl" || !/^(CBS|FOX)$/i.test(net || "")) return false;
    var p = etParts(g.start);
    return p.wd === "Sun" && typeof p.hr === "number" && p.hr >= 11 && p.hr < 19;  // ~1pm & 4pm ET windows
  }
  function nflNational(g, net) {
    if (g.league !== "nfl") return false;
    if (/\b(NBC|Peacock|ESPN|ABC|NFL Net|NFL Network)\b/i.test(net || "")) return true;
    if (/^(CBS|FOX)$/i.test(net || "")) return !nflRegional(g, net);   // CBS/FOX outside the Sunday windows = national/special
    return false;
  }
  // NFL streaming EXCLUSIVES (Prime TNF, Netflix games): NOT on cable or broadcast nationally — only the
  // one streaming service (+ NFL+ primetime on phone, + free local TV in the two teams' home markets).
  function nflExclusive(g, net) { return g.league === "nfl" && /\b(Prime|Amazon|Netflix)\b/i.test(net || ""); }
  // Readable short team label for compact spots (ticker): short name beats a cryptic college abbr
  // like "TOW"/"AMER". Falls back to name, then abbr.
  function tkName(t) { if (!t) return "?"; return String(t.short || t.name || t.abbr || "?").slice(0, 11); }
  // Fan-priority by sport/league so the games most people want lead every list. NFL first on any day,
  // then NBA/CFB, MLB/NHL, top soccer, college hoops; golf/racing/niche go last.
  var SPORT_PRI = { nfl: 0, nba: 10, cfb: 11, mlb: 20, nhl: 21,
    epl: 30, mls: 31, laliga: 32, seriea: 33, bundesliga: 34, ligue1: 35, ucl: 36, uel: 37, uecl: 37,
    "liga-mx": 38, ligamx: 38, efl: 39, champ: 39, mcbb: 50, wcbb: 51, wnba: 52 };
  function sportPri(g) {
    var k = (g.league || "").toLowerCase();
    if (k in SPORT_PRI) return SPORT_PRI[k];
    var grp = (g.group || "").toLowerCase();
    if (grp === "football") return 5;        // any other football
    if (grp === "soccer") return 40;         // other soccer leagues
    if (grp === "basketball") return 53;     // other hoops
    if (grp === "hockey" || grp === "baseball") return 25;
    if (grp === "golf" || grp === "racing") return 95;   // golf/racing near the bottom
    return 85;                               // tennis, fights, cricket, niche
  }
  function orderRank(g) { return liveNow(g) ? 0 : (g.status === "post" ? 2 : 1); }
  // Order: finished games sink; then fan-priority sport; then live-first within a sport; then time.
  function gameOrder(a, b) {
    var pa2 = (orderRank(a) === 2) ? 1 : 0, pb2 = (orderRank(b) === 2) ? 1 : 0;
    if (pa2 !== pb2) return pa2 - pb2;
    var pa = sportPri(a), pb = sportPri(b); if (pa !== pb) return pa - pb;
    var la = liveNow(a) ? 0 : 1, lb = liveNow(b) ? 0 : 1; if (la !== lb) return la - lb;
    var sa = a.start || "", sb = b.start || "";
    if (pa2) return sa < sb ? 1 : (sa > sb ? -1 : 0);   // past: recent first
    return sa < sb ? -1 : (sa > sb ? 1 : 0);            // soonest first
  }
  function inView(g) {
    var s = parse(g.start); if (!s) return state.view === "week";
    var now = new Date();
    if (liveNow(g)) return true; // live always shows in time views
    if (state.view === "live") return liveNow(g);
    // Today = starts today OR a multiday event already under way (started on/before today, not over).
    // Future multiday events (e.g. a test match days out) do NOT belong in Today.
    if (state.view === "today") return dayKeyG(g) === dayKeyNow() || (g.multiday && g.status !== "post" && dayKeyG(g) <= dayKeyNow());
    if (state.view === "week") return true;
    if (state.view === "weekend") {
      // Day-of-week in the CHOSEN city, not the device's own time zone.
      var d = new Date(dayKeyG(g) + "T12:00:00Z").getUTCDay(); // Fri(5) Sat(6) Sun(0)
      var ahead = (s - now) / 864e5;
      return (d === 5 || d === 6 || d === 0) && ahead > -1 && ahead < 7.5;
    }
    return true;
  }

  // Team ids repeat across sports, so a followed team is keyed "league:id".
  function teamKey(league, id) { return league + ":" + id; }
  function mineMatch(g) {
    if (store.groups.indexOf(g.group) >= 0) return true;
    if (store.leagues.indexOf(g.league) >= 0) return true;
    var tids = store.teams;
    if (g.home && tids.indexOf(teamKey(g.league, g.home.id)) >= 0) return true;
    if (g.away && tids.indexOf(teamKey(g.league, g.away.id)) >= 0) return true;
    return false;
  }
  function qMatch(g) {
    if (!state.q) return true;
    var hay = [g.name, g.short, g.league_name, g.home && g.home.name, g.away && g.away.name]
      .concat((g.watch || []).map(function (w) { return w.name; }))
      .join(" ").toLowerCase();
    return hay.indexOf(state.q) >= 0;
  }

  function titleMatch(t) {
    if (!state.q) return true;
    return (t.title + " " + (t.aka || "") + " " + (t.cast || "")).toLowerCase().indexOf(state.q) >= 0;
  }

  // ---- favorites (pinned teams / leagues / sports) ----
  function favList() {
    var tmap = allTeams(), out = [];
    store.groups.forEach(function (g) { out.push({ kind: "group", id: g, name: g }); });
    store.leagues.forEach(function (l) { var nm = l; (state.data.games || []).some(function (g) { if (g.league === l) { nm = g.league_name; return true; } }); out.push({ kind: "league", id: l, name: nm }); });
    store.teams.forEach(function (t) { out.push({ kind: "team", id: t, name: (tmap[t] && tmap[t].name) || t }); });
    return out;
  }
  function favGames(f) {
    return (state.data.games || []).filter(function (g) {
      if (f.kind === "group") return g.group === f.id;
      if (f.kind === "league") return g.league === f.id;
      return (g.home && teamKey(g.league, g.home.id) === f.id) || (g.away && teamKey(g.league, g.away.id) === f.id);
    }).filter(function (g) { return g.status !== "post" || g.status === "in"; })
      .sort(gameOrder);
  }
  function buildFavbar() {
    var bar = $("#favbar"); if (!bar) return; bar.innerHTML = "";
    if (state.view !== "foryou" && !state.focus) return;
    favList().forEach(function (f) {
      var c = el("div", "fav" + (state.focus && state.focus.id === f.id ? " on" : ""));
      c.innerHTML = '<span class="fx">★</span>';
      c.appendChild(document.createTextNode(f.name));
      c.onclick = function () { state.focus = f; render(); };
      bar.appendChild(c);
    });
    // (no "pin your teams" chip here - the For You card has the call to action)
  }

  var BIG = { nfl: 1, nba: 1, mlb: 1, nhl: 1, cfb: 1, epl: 1, ucl: 1, uel: 1, laliga: 1, seriea: 1, ufc: 1, mls: 1, wnba: 1 };

  function render() {
    var box = $("#list"); box.innerHTML = "";
    var owned = new Set(store.services);
    $("#groups").style.display = (state.view === "foryou" || state.focus) ? "none" : "";
    buildFavbar();

    // A pinned favorite's page: its upcoming games (soonest first) with watch + radio.
    if (state.focus) {
      var bb = el("div", "backbar");
      var back = el("button", null, "← For You"); back.onclick = function () { state.focus = null; render(); };
      bb.appendChild(back); bb.appendChild(el("span", "ttl", state.focus.name));
      box.appendChild(bb);
      var fg = favGames(state.focus);
      if (!fg.length) box.appendChild(el("div", "empty", "No upcoming games for " + state.focus.name + " this week."));
      else { var cd = null; fg.forEach(function (g) { var s = parse(g.start); var dk = liveNow(g) ? "LIVE" : (g.start ? fmtDayG(g) : ""); if (dk !== cd) { cd = dk; box.appendChild(el("div", "day", dk)); } box.appendChild(card(g, owned)); }); }
      setFoot(); return;
    }

    // Search works from ANY tab: a non-empty query shows matching games across all days.
    if (state.q) { renderSearch(owned); return; }
    tzBanner();
    /*BETS:BEGIN*/if (state.view === "bets" && !BETS) state.view = "foryou";/*BETS:END*/
    /*BETS:BEGIN*/if (state.view === "bets") { renderBets(owned); return; }/*BETS:END*/
    if (state.view === "foryou") { renderForYou(owned); return; }

    var games = (state.data.games || []).filter(function (g) {
      if (state.group !== "All" && g.group !== state.group) return false;
      if (state.mine && !mineMatch(g)) return false;
      if (!qMatch(g)) return false;
      return inView(g);
    });
    games.sort(function (a, b) {
      // Live games first (one group), then days in order; WITHIN each group, fan-priority sport then time.
      var da = liveNow(a) ? "0" : (dayKeyG(a) || "~"), db = liveNow(b) ? "0" : (dayKeyG(b) || "~");
      if (da !== db) return da < db ? -1 : 1;
      var pa = sportPri(a), pb = sportPri(b); if (pa !== pb) return pa - pb;
      return (a.start || "") < (b.start || "") ? -1 : 1;
    });
    if (!games.length) {
      if (!(state.q && titles.length))  // if titles already shown for the search, don't nag
        box.appendChild(el("div", "empty", state.mine ? "Nothing for your teams in this view. Tap Setup to follow more, or turn off My teams." : "No games in this view."));
      setFoot(); return;
    }
    var listed = games.filter(hasListing), other = games.filter(function (g) { return !hasListing(g); });
    var appendByDay = function (arr) {
      var curDay = null;
      arr.forEach(function (g) {
        var dk = liveNow(g) ? "LIVE" : (g.start ? fmtDayG(g) : "Scheduled");
        if (dk !== curDay) { curDay = dk; box.appendChild(el("div", "day", dk)); }
        box.appendChild(card(g, owned));
      });
    };
    appendByDay(listed);
    if (!listed.length && other.length) box.appendChild(el("div", "muted", "No games with a US listing in this view yet."));
    if (other.length) {
      var hdr = el("button", "otherhdr", (state.showOther ? "▾ " : "▸ ") + "Other events — no US listing yet (" + other.length + ")");
      hdr.onclick = function () { state.showOther = !state.showOther; render(); };
      box.appendChild(hdr);
      if (state.showOther) appendByDay(other);
    }
    setFoot();
  }

  function renderSearch(owned) {
    var box = $("#list");
    var games = (state.data.games || []).filter(qMatch);
    games.sort(gameOrder);
    if (games.length) {
      box.appendChild(el("div", "day", "Games", ));
      var curDay = null;
      games.forEach(function (g) {
        var s = parse(g.start);
        var dk = liveNow(g) ? "LIVE" : (g.start ? fmtDayG(g) : "Scheduled");
        if (dk !== curDay) { curDay = dk; box.appendChild(el("div", "day", dk)); }
        box.appendChild(card(g, owned));
      });
    }
    if (!games.length) box.appendChild(el("div", "empty", "Nothing matches “" + state.q + "”."));
    setFoot();
  }

  // Compact horizontal ticker of live games (your teams; or all live if you follow none).
  function renderLiveStrip(myLive) {
    var box = $("#list");
    var all = (state.data.games || []).filter(function (g) { return liveNow(g) && hasListing(g); });
    var strip = (myLive && myLive.length) ? myLive : all;
    if (!strip.length) return;
    strip = strip.slice().sort(function (a, b) { var pa = sportPri(a), pb = sportPri(b); return pa !== pb ? pa - pb : ((a.start || "") < (b.start || "") ? -1 : 1); });
    var wrap = el("div", "livestrip");
    strip.slice(0, 12).forEach(function (g) {
      var c = el("button", "livecard");
      c.appendChild(el("span", "lc-lg", g.league_name));
      var sc;
      if (g.home || g.away) {   // team sport
        var aw = tkName(g.away), hm = tkName(g.home);
        sc = g.score ? (aw + " " + g.score.away + " · " + g.score.home + " " + hm) : (aw + " · " + hm);
      } else {                  // individual sport (golf/racing/tennis): the event, not "? · ?"
        sc = (g.short || g.name || g.league_name || "").slice(0, 26);
      }
      c.appendChild(el("span", "lc-score", sc));
      c.appendChild(el("span", "lc-state", GFLive.liveLine(g)));
      c.onclick = function () { state.q = (g.home && g.home.name) || (g.away && g.away.name) || ""; $("#q").value = state.q; render(); };
      wrap.appendChild(c);
    });
    box.appendChild(el("div", "day", "🔴 Live now"));
    box.appendChild(wrap);
  }

  function renderForYou(owned) {
    var box = $("#list");
    var now = new Date();
    var mine = (state.data.games || []).filter(mineMatch).filter(function (g) { return g.status !== "post"; });
    mine.sort(gameOrder);

    function section(title, sub, games) {
      if (!games.length) return;
      var h = el("div", "day", title); if (sub) h.appendChild(el("span", "sub", sub)); box.appendChild(h);
      games.forEach(function (g) { box.appendChild(card(g, owned)); });
    }

    var live = mine.filter(function (g) { return liveNow(g); });
    renderLiveStrip(live);
    var today = mine.filter(function (g) { var s = parse(g.start); return !liveNow(g) && s && dayKeyG(g) === dayKeyNow(); });
    var week = mine.filter(function (g) { var s = parse(g.start); return g.status !== "in" && s && dayKeyG(g) !== dayKeyNow(); });

    if (!favList().length) {
      var fe = el("div", "foryou-empty");
      fe.appendChild(el("div", "fe-h", "Make it yours"));
      fe.appendChild(el("div", "fe-p", "Pick your teams and the services you pay for. Your games float to the top, with the exact app to open."));
      var feb = el("button", "fe-btn", "Pick my teams & services"); feb.onclick = openSettings; fe.appendChild(feb);
      box.appendChild(fe);
    }
    if (mine.length) {
      section("Up next today", null, today.slice(0, 8));
      section("This week for your teams", null, week.slice(0, 12));
    } else if (favList().length) {
      box.appendChild(el("div", "foryou-empty", "Nothing from your teams tonight. Here’s what’s big:"));
    }
    // Always offer "what's big" when the user has little of their own on.
    if (live.length + today.length < 3) {
      var big = (state.data.games || []).filter(function (g) { return BIG[g.league] && g.status !== "post" && !mineMatch(g); });
      big.sort(gameOrder);
      section("Big games", "popular right now", big.slice(0, 8));
    }
    if (!box.children.length) box.appendChild(el("div", "empty", "No games to show right now."));
    setFoot();
  }

  /*BETS:BEGIN*/
  // ============================ MY BETS (organizer only) ============================
  // GAME FINDER never places, changes or settles a bet. It shows the user's OWN bets next to
  // the game and links OUT to the book/market. Plain links, no affiliate tags. Read-only.
  function gameById(id) { return (state.data.games || []).filter(function (g) { return g.id === id; })[0]; }
  function betsForGame(id) { return store.bets.filter(function (b) { return b.gameId === id; }); }

  function renderBets(owned) {
    var box = $("#list");
    if (!store.ageOk) { box.appendChild(ageGate()); setFoot(); return; }
    var head = el("div", "day", "My Bets"); head.appendChild(el("span", "sub", "your bets, next to the game — we never place or handle bets")); box.appendChild(head);

    var actions = el("div", "betactions");
    var add = el("button", "betbtn", "+ Add a bet"); add.onclick = addBetSheet; actions.appendChild(add);
    var conn = el("button", "betbtn ghost", "Import a Polymarket wallet"); conn.onclick = connectSheet; actions.appendChild(conn);
    box.appendChild(actions);

    var bets = store.bets;
    if (!bets.length) { box.appendChild(el("div", "foryou-empty", "No bets yet. Add one by hand, or import a Polymarket wallet (public). Sportsbook and Kalshi bets have no public feed — add those by hand or via the share sheet.")); setFoot(); return; }
    var open = bets.filter(function (b) { return b.status !== "settled"; }), done = bets.filter(function (b) { return b.status === "settled"; });
    if (open.length) { box.appendChild(el("div", "day", "Open")); open.forEach(function (b) { box.appendChild(betCard(b, owned)); }); }
    if (done.length) { box.appendChild(el("div", "day", "Settled")); done.forEach(function (b) { box.appendChild(betCard(b, owned)); }); }
    setFoot();
  }

  function betCard(b, owned) {
    var c = el("div", "card bet-card");
    var g = b.gameId && gameById(b.gameId);
    var top = el("div", "bet-top");
    top.appendChild(el("span", "bet-book", b.book || b.source || "Bet"));
    if (b.source === "kalshi" || b.source === "polymarket") top.appendChild(el("span", "bet-src", b.source + " · read-only"));
    c.appendChild(top);

    c.appendChild(el("div", "bet-market", b.market || b.title || "Your bet"));
    var pos = el("div", "bet-pos");
    var pick = (b.pick ? b.pick + " " : "") + (b.entry ? "@ " + b.entry : "");
    pos.appendChild(el("span", "bet-pick", pick || "position"));
    if (b.current) { var up = priceNum2(b.current) >= priceNum2(b.entry); pos.appendChild(el("span", "bet-now " + (up ? "up" : "down"), "now " + b.current)); }
    c.appendChild(pos);

    if (g) {
      var gl = el("button", "bet-game");
      var title = (g.away && (g.away.short || g.away.name)) + " @ " + (g.home && (g.home.short || g.home.name));
      var score = g.score ? (" · " + (g.status_detail || "") + " " + g.score.away + "–" + g.score.home) : (liveNow(g) ? " · " + (g.status_detail || "LIVE") : "");
      gl.appendChild(el("div", "bg1", title + score));
      var why = GFRank.whyLine(g, owned, SVC);
      gl.appendChild(el("div", "bg2 c-" + why.color, "Watch: " + why.text.replace(/^On /, "")));
      gl.onclick = function () { state.view = "foryou"; state.focus = null; state.q = (g.home && g.home.name) || ""; $("#q").value = state.q; syncSeg(); render(); };
      c.appendChild(gl);
    } else if (b.gameText) {
      c.appendChild(el("div", "bet-gametext", b.gameText));
    }

    var row = el("div", "bet-row");
    var blink = safeUrl(b.link); if (blink) { var m = el("a", "betbtn sm"); m.href = blink; m.target = "_blank"; m.rel = "noopener"; m.textContent = "Manage bet →"; row.appendChild(m); }
    var ed = el("button", "betbtn sm ghost", b.status === "settled" ? "Reopen" : "Mark settled");
    ed.onclick = function () { var a = store.bets; a.forEach(function (x) { if (x.id === b.id) x.status = x.status === "settled" ? "open" : "settled"; }); store.bets = a; render(); };
    row.appendChild(ed);
    var del = el("button", "betbtn sm ghost", "Remove"); del.onclick = function () { store.bets = store.bets.filter(function (x) { return x.id !== b.id; }); render(); };
    row.appendChild(del);
    c.appendChild(row);
    return c;
  }
  function priceNum2(p) { if (!p) return 0; var m = String(p).match(/([0-9]+(\.[0-9]+)?)/); return m ? parseFloat(m[1]) : 0; }

  function ageGate() {
    var w = el("div", "foryou-empty");
    w.appendChild(el("div", "age-h", "Bets — 21+ (18+ where allowed)"));
    w.appendChild(el("div", null, "My Bets only displays bets you already made and links out to the book or market. It never takes, places, changes or settles a bet, and never handles money. You must meet the legal betting age where you are — 21+ in most US states, 18+ where the law allows."));
    w.appendChild(el("div", "muted", "We show plain links to the book — no affiliate codes, and we never take a cut of your bets."));
    w.appendChild(el("div", "muted", "If gambling stops being fun or feels out of control: call or text 1-800-GAMBLER (US) — free, confidential, 24/7."));
    var row = el("div", "bet-row");
    var ok = el("button", "betbtn", "I'm of legal age"); ok.onclick = function () { store.ageOk = true; render(); };
    var no = el("button", "betbtn ghost", "Not now"); no.onclick = function () { state.view = "foryou"; syncSeg(); render(); };
    row.appendChild(ok); row.appendChild(no); w.appendChild(row);
    return w;
  }

  function sheet(titleText, buildBody) {
    var back = el("div", "opensheet-bg"); var box = el("div", "opensheet betsheet");
    box.appendChild(el("h3", null, titleText));
    buildBody(box, function () { document.body.removeChild(back); });
    var cancel = el("button", "opencancel", "Close"); cancel.onclick = function () { document.body.removeChild(back); };
    box.appendChild(cancel);
    back.appendChild(box); back.onclick = function (e) { if (e.target === back) document.body.removeChild(back); };
    document.body.appendChild(back);
  }

  function field(box, label, ph) {
    var l = el("label", "betfield"); l.appendChild(el("span", null, label));
    var i = el("input"); i.placeholder = ph || ""; l.appendChild(i); box.appendChild(l); return i;
  }

  function addBetSheet() {
    sheet("Add a bet", function (box, close) {
      var book = field(box, "Book / market", "DraftKings, Kalshi, FanDuel…");
      var market = field(box, "What's the bet", "Dodgers to win NLCS");
      var pick = field(box, "Your pick", "YES / Dodgers / Over 8.5");
      var entry = field(box, "Entry price / odds", "58¢ or -110");
      var link = field(box, "Manage link (optional)", "paste the book/market URL");
      // link to a game
      var gl = el("label", "betfield"); gl.appendChild(el("span", null, "Link to a game (optional)"));
      var gsel = el("input"); gsel.placeholder = "type a team…"; gl.appendChild(gsel); box.appendChild(gl);
      var res = el("div", "chips wrap"); box.appendChild(res);
      var chosen = { id: null, text: "" };
      gsel.oninput = function () {
        res.innerHTML = ""; var q = gsel.value.trim().toLowerCase(); if (q.length < 2) return;
        (state.data.games || []).filter(function (g) { return g.status !== "post" && ((g.home && (g.home.name || "").toLowerCase().indexOf(q) >= 0) || (g.away && (g.away.name || "").toLowerCase().indexOf(q) >= 0)); }).slice(0, 6).forEach(function (g) {
          var t = (g.away && g.away.short) + " @ " + (g.home && g.home.short) + " · " + g.league_name;
          var ch = el("button", "chip", t); ch.onclick = function () { chosen = { id: g.id, text: t }; [].forEach.call(res.children, function (x) { x.classList.remove("on"); }); ch.classList.add("on"); };
          res.appendChild(ch);
        });
      };
      var save = el("button", "betbtn", "Save bet");
      save.onclick = function () {
        if (!market.value && !book.value) { close(); return; }
        var a = store.bets; a.unshift({ id: "b" + Date.now(), source: "manual", book: book.value, market: market.value, pick: pick.value, entry: entry.value, link: link.value, gameId: chosen.id, gameText: chosen.id ? "" : "", status: "open" });
        store.bets = a; close(); render();
      };
      box.appendChild(save);
    });
  }

  function connectSheet() {
    sheet("Connect your bets (read-only)", function (box, close) {
      box.appendChild(el("div", "muted", "We only READ public positions and link out. We never place or settle a bet, never ask for a password, and never store API keys."));
      // Polymarket: PUBLIC wallet address only, no credentials.
      box.appendChild(el("h4", null, "Polymarket"));
      var w = field(box, "Wallet address", "0x… (public, no password)");
      box.appendChild(el("div", "muted", "Public address only — paste the wallet, not a private key or seed phrase. Polymarket isn't available to users in some locations, including the US; only use it where it's legal for you."));
      var pbtn = el("button", "betbtn sm", "Import positions");
      pbtn.onclick = function () { importPolymarket(w.value.trim(), close); };
      box.appendChild(pbtn);
      // Kalshi / sportsbooks: no API-key field. Those have no public read-only feed we can use
      // safely, so positions are added by hand or via the phone share sheet.
      box.appendChild(el("h4", null, "Kalshi & sportsbooks"));
      box.appendChild(el("div", "muted", "DraftKings, FanDuel, Kalshi and the like have no public read-only feed, so add those by hand (Add a bet) or share a bet slip to Game Finder. We never ask for your login or an API key."));
    });
  }

  function importPolymarket(addr, close) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) { alert("Enter a valid 0x wallet address."); return; }
    fetch("https://data-api.polymarket.com/positions?user=" + addr + "&sizeThreshold=1", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (list) {
        if (!Array.isArray(list) || !list.length) { alert("No open positions found for that wallet (or the public API didn't return any)."); return; }
        var a = store.bets, n = 0;
        list.slice(0, 50).forEach(function (p) {
          var id = "pm:" + (p.conditionId || p.asset || Math.random());
          if (a.some(function (x) { return x.id === id; })) return;
          a.push({ id: id, source: "polymarket", book: "Polymarket", market: p.title || p.outcome || "Position",
            pick: p.outcome, entry: p.avgPrice != null ? (Math.round(p.avgPrice * 100) + "¢") : "", current: p.curPrice != null ? (Math.round(p.curPrice * 100) + "¢") : "",
            link: p.slug ? ("https://polymarket.com/event/" + p.slug) : "https://polymarket.com/", gameId: null, status: "open" });
          n++;
        });
        store.bets = a; close(); render();
        alert("Imported " + n + " Polymarket position(s).");
      })
      .catch(function () { alert("Couldn't reach Polymarket's public API from here (it may be blocked by the browser). You can still add these by hand."); });
  }
  /*BETS:END*/

  // Privacy/Terms links: the hosted site when GF_LEGAL_BASE is set, else the copies bundled with the app.
  function legalLinks() {
    var base = window.GF_LEGAL_BASE || "./", ext = !!window.GF_LEGAL_BASE ? ' target="_blank" rel="noopener"' : "";
    return '<a href="' + base + 'privacy.html"' + ext + ' style="color:var(--accent)">Privacy</a> · <a href="' + base + 'terms.html"' + ext + ' style="color:var(--accent)">Terms</a> · <a href="' + base + 'support.html"' + ext + ' style="color:var(--accent)">Support</a>';
  }
  function setFoot() {
    var d = state.data, when = d.generated ? new Date(d.generated).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    var ver = window.GF_VERSION || "dev";
    $("#foot").innerHTML = "Data checked " + when + " · no ads, no tracking · " + (PUBLIC ? legalLinks() : "on-device only") + ' · <span style="opacity:.6">' + ver + "</span>";
    staleBanner();
  }

  function teamBadge(t) {
    // Public/app-store build: colored abbreviation badge instead of a hotlinked logo image.
    var ab = (t && (t.abbr || t.short || t.name || "")).slice(0, 4).toUpperCase();
    var b = el("span", "badge", ab);
    var col = (t && t.color) || "#2a313c";
    b.style.background = col; b.style.color = contrastInk(col);
    return b;
  }
  function contrastInk(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "#fff";
    var n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? "#111" : "#fff";
  }
  function teamRow(t, league) {
    var r = el("div", "t");
    // Never show league/team logos (trademarks, third-party CDN): a team-colored abbreviation badge.
    r.appendChild(teamBadge(t));
    r.appendChild(el("span", "n", (t && (t.name || t.short)) || "TBD"));
    if (t && t.id && league) {
      var key = teamKey(league, t.id);
      var pinned = store.teams.indexOf(key) >= 0;
      var st = el("button", "star team" + (pinned ? " on" : ""), pinned ? "★" : "☆");
      st.title = pinned ? "Unpin" : "Pin this team";
      st.onclick = function (e) {
        e.stopPropagation();
        var a = store.teams, i = a.indexOf(key);
        if (i >= 0) a.splice(i, 1); else a.push(key);
        store.teams = a; this.classList.toggle("on");
        this.textContent = this.classList.contains("on") ? "★" : "☆";
        buildFavbar(); buildFollowedTeams();
      };
      r.appendChild(st);
    }
    return r;
  }

  function card(g, owned) {
    var c = el("div", "card" + (liveNow(g) ? " islive" : ""));
    if (g.home || g.away) {
      var ca = (g.away && g.away.color) || "#2a313c", ch = (g.home && g.home.color) || "#2a313c";
      if (/^#[0-9a-f]{6}$/i.test(ca) && /^#[0-9a-f]{6}$/i.test(ch)) c.style.setProperty("--stripe", "linear-gradient(90deg," + ca + " 0 50%," + ch + " 50% 100%)");
    }
    var meta = el("div", "meta");
    var s = parse(g.start);
    var live = liveNow(g);
    var time = el("span", "when", live ? "" : (g.start ? whenLabel(g) : ""));
    if (live) {
      meta.appendChild(el("span", "livepill", "LIVE"));           // pulsing pill (CSS)
      var ll = GFLive.liveLine(g); if (ll && !/^live$/i.test(ll.trim())) meta.appendChild(el("span", "livestate", ll));
    }
    else if (g.status === "post") meta.appendChild(el("span", "finalpill", g.status_detail || "Final"));
    else meta.appendChild(time);   // scheduled (or a stale "in" game past its window -> just its time)
    meta.appendChild(el("span", "lg", g.league_name));
    if (g.stale) meta.appendChild(el("span", "conf", "cached"));
    var star = el("button", "star" + (store.fav.indexOf(g.id) >= 0 ? " on" : ""), store.fav.indexOf(g.id) >= 0 ? "★" : "☆");
    star.onclick = function () { var f = store.fav, i = f.indexOf(g.id); if (i >= 0) f.splice(i, 1); else f.push(g.id); store.fav = f; this.classList.toggle("on"); this.textContent = this.classList.contains("on") ? "★" : "☆"; };
    meta.appendChild(star);
    c.appendChild(meta);

    if (g.home || g.away) {
      var tw = el("div", "teams");
      [g.away, g.home].forEach(function (t, i) {
        var row = teamRow(t, g.league);
        if (g.score) { row.appendChild(el("span", "s", i === 0 ? g.score.away : g.score.home)); }
        tw.appendChild(row);
      });
      c.appendChild(tw);
    } else {
      c.appendChild(el("div", "title", g.name || g.short));
    }
    if (g.note && (g.home || g.away)) c.appendChild(el("div", "muted", g.note));

    // WHERE TO WATCH
    var ranked = GFRank.rankWatch(g.watch, owned);
    var why = GFRank.whyLine(g, owned, SVC);
    var w = el("div", "why c-" + why.color, why.text); c.appendChild(w);

    var opts = el("div", "opts");
    var dividerPut = false, shown = {};
    function ensureDivider() { if (!dividerPut && opts.children.length) { opts.appendChild(el("span", "optdiv", "more ways to watch")); dividerPut = true; } }
    function firstStream(apps) { for (var i = 0; i < (apps || []).length; i++) { var a = apps[i]; if (a !== "antenna" && a !== "cable") return a; } return null; }
    function ownedOf(apps) { for (var i = 0; i < (apps || []).length; i++) if (owned.has(apps[i])) return apps[i]; return null; }
    // The big, primary "how to watch" button for one network. Names the exact app in plain words
    // ("📺 CBS → Watch in the Paramount+ app") so there's no guessing which of a network's apps to open.
    function netBtn(r, big) {
      if (r.tba) return watchBtn(r);
      var app = ownedOf(r.w.apps) || firstStream(r.w.apps);
      var color, sub, url = "", label;
      if (app) {
        shown[app] = 1;
        url = safeUrl(svcWeb(app));
        var isOwned = owned.has(app), isFree = FREE_SVC[app];
        color = isOwned ? "gold" : (isFree ? "green" : "orange");
        sub = isOwned ? "you have it" : (isFree ? "free" : "subscription");
        label = "📺 " + r.w.name + " → Watch in the " + svcName(app) + " app";
      } else {
        color = r.w.free_ota ? "green" : "orange";
        sub = r.w.free_ota ? "free with a TV antenna" : "check listings";
        label = "📺 " + r.w.name + (r.w.free_ota ? " → Free with a TV antenna" : "");
      }
      var a = el(url ? "a" : "span", "opt watchmain c-" + color + (big ? " big" : ""));
      if (url) { a.href = url; a.onclick = function (e) { e.preventDefault(); handleWatchTap(app, url); }; }
      if (big) {
        // Two-line primary button: network tag + the exact app in plain words.
        a.appendChild(el("span", "wm-net", r.w.name));
        var mainT = el("span", "wm-main");
        var noApp = !app && !r.w.free_ota;   // cable-only channel (e.g. Golf Channel): say so plainly
        mainT.appendChild(el("span", "wm-l1", app ? ("Watch in the " + svcName(app) + " app") : (r.w.free_ota ? "Free with a TV antenna" : "Cable, satellite or a live-TV app")));
        if (noApp) mainT.appendChild(el("span", "wm-l2", "no standalone app — see live-TV options below"));
        else if (sub) mainT.appendChild(el("span", "wm-l2", sub));
        a.appendChild(mainT);
      } else {
        a.appendChild(document.createTextNode(label.replace(/^📺 /, "")));
        if (sub) a.appendChild(el("small", null, sub));
      }
      return a;
    }
    // Regional vs national (NFL): a CBS/FOX Sunday-afternoon game only streams YOUR market's game in
    // Paramount+/Fox One, so warn and offer Sunday Ticket. (Per-market accuracy needs the weekly DMA
    // maps - a follow-up; until then every regional game is treated as "market unknown".)
    var topNet = (ranked[0] && ranked[0].w) ? ranked[0].w.name : "";
    var isExcl = ranked[0] && nflExclusive(g, topNet);
    var isReg = !isExcl && ranked[0] && nflRegional(g, topNet);
    var isNatl = !isExcl && ranked[0] && nflNational(g, topNet);
    if (isExcl) {
      var exTag = /Prime|Amazon/i.test(topNet) ? "Thursday Night Football" : (/Netflix/i.test(topNet) ? "NFL on Netflix" : "streaming exclusive");
      opts.appendChild(el("div", "warnline", "🔒 Only on " + topNet + " (" + exTag + "). This game is NOT on cable, satellite, or your other services."));
    }
    else if (isReg) opts.appendChild(el("div", "warnline", "⚠️ Regional game — your local " + topNet + " may show a DIFFERENT game in your area. " + topNet + "'s app only streams the one game picked for your market."));
    else if (isNatl) opts.appendChild(el("div", "freenote", "✅ National game — on everywhere."));
    ranked.forEach(function (r, i) {
      if (!r.tba && r.cat === "pay" && i > 0) ensureDivider();
      opts.appendChild(netBtn(r, i === 0));
    });
    // Exclusive: the only other legit routes are NFL+ (primetime, phone) and free local TV in-market.
    if (isExcl) opts.appendChild(el("div", "freenote", "Also: NFL+ (primetime, on your phone) · free on local broadcast TV only in the two teams' home markets."));
    // Regional: always offer NFL Sunday Ticket (YouTube TV) - the only way to watch an out-of-market game.
    if (isReg) {
      shown["sundayticket"] = 1;
      var stweb = safeUrl(svcWeb("sundayticket") || "https://tv.youtube.com/learn/nflsundayticket/");
      var st = el(stweb ? "a" : "span", "opt watchmain big alt c-orange");
      if (stweb) { st.href = stweb; st.onclick = function (e) { e.preventDefault(); handleWatchTap("sundayticket", stweb); }; }
      st.appendChild(el("span", "wm-net", "YouTube TV"));
      var stm = el("span", "wm-main"); stm.appendChild(el("span", "wm-l1", "Out of market? Sunday Ticket")); stm.appendChild(el("span", "wm-l2", "NFL Sunday Ticket carries every Sunday game"));
      st.appendChild(stm);
      opts.appendChild(st);
    }
    // If the top network is also free over the air (we named its stream app above), say so.
    var t0 = ranked[0];
    if (t0 && t0.w && t0.w.free_ota && firstStream(t0.w.apps) && !/antenna/i.test(why.text || "")) opts.appendChild(el("div", "freenote", "✅ Also free on " + t0.w.name + " with a TV antenna (if it's the game in your area)"));
    // Any OTHER apps these networks carry (deduped), as smaller tappable links.
    ranked.forEach(function (r) {
      if (r.tba) return;
      (r.w.apps || []).forEach(function (id) {
        if (id === "antenna" || id === "cable" || shown[id]) return;
        shown[id] = 1; ensureDivider(); opts.appendChild(svcBtn(id, owned));
      });
    });
    // Live-TV bundles that carry these channels (YouTube TV, Fubo, Sling, DIRECTV…).
    var bundleIds = {};
    ranked.forEach(function (r) { if (!r.tba) (r.w.bundles || []).forEach(function (b) { if (b !== "cable" && !owned.has(b) && !shown[b]) bundleIds[b] = 1; }); });
    var bl = Object.keys(bundleIds);
    if (bl.length) {
      ensureDivider();
      opts.appendChild(el("span", "bundlelbl", "or a live-TV bundle:"));
      bl.forEach(function (b) {
        var web = safeUrl(svcWeb(b));
        var a = el(web ? "a" : "span", "opt bundle");
        if (web) { a.href = web; a.onclick = function (e) { e.preventDefault(); handleWatchTap(b, web); }; }
        a.textContent = svcName(b);
        opts.appendChild(a);
      });
    }
    if (ranked.length) c.appendChild(opts);

    // LISTEN — radio is secondary to watch links (per Saint): one small muted line; the full station
    // list lives under "Details & sources". Never render it ahead of the watch options above.
    if ((g.listen || []).some(function (l) { return l.confidence !== "unverified"; })) {
      var line = el("div", "listen muted");
      line.textContent = "📻 Listen: radio available — see Details";
      c.appendChild(line);
    }

    /*BETS:BEGIN*/
    // Your bets on this game (organizer link; only if the user has any)
    var mybets = BETS ? betsForGame(g.id) : [];
    if (mybets.length) {
      var bl = el("button", "yourbets", "💰 Your bet" + (mybets.length > 1 ? "s" : "") + " on this game (" + mybets.length + ")");
      bl.onclick = function () { state.view = "bets"; state.focus = null; syncSeg(); render(); };
      c.appendChild(bl);
    }
    /*BETS:END*/

    var more = el("button", "more", "Details & sources");
    var det = null;
    function showDet() { det = detail(g, ranked); c.appendChild(det); more.textContent = "Hide details"; }
    more.onclick = function () {
      if (det) { det.remove(); det = null; delete state.open[g.id]; more.textContent = "Details & sources"; return; }
      state.open[g.id] = 1; showDet();
    };
    c.appendChild(more);
    // Keep a card's details open across a live re-render (polling every 45s rebuilds the list).
    if (state.open[g.id]) showDet();
    return c;
  }

  function svcName(id) { for (var i = 0; i < SVC.length; i++) if (SVC[i].id === id) return SVC[i].name; return id; }
  function svcWeb(id) { for (var i = 0; i < SVC.length; i++) if (SVC[i].id === id) return SVC[i].web; return ""; }

  // ---- Movies & TV title card ----
  function offerText(ro) {
    var o = ro.o, svc = svcName(o.service);
    if (ro.cat === "free") return svc + " · Free" + (o.needs_account ? " (free account)" : "");
    if (ro.cat === "have") return svc + " · Included (you have it)";
    if (o.offer === "flatrate") return svc + " · Subscription";
    return svc + " · " + (o.offer === "rent" ? "Rent" : "Buy") + (o.price ? " " + o.price : "");
  }
  function titleCard(t, owned) {
    var c = el("div", "card title-card");
    var head = el("div", "tc-head");
    if (t.poster) { var img = el("img", "poster"); img.src = t.poster; img.alt = ""; img.loading = "lazy"; head.appendChild(img); }
    var h = el("div", "tc-main");
    h.appendChild(el("div", "tc-title", t.title + (t.year ? " (" + t.year + ")" : "")));
    h.appendChild(el("div", "tc-sub", (t.type === "show" ? (t.seasons ? t.seasons + " seasons" : "TV series") : "Movie")));
    head.appendChild(h);
    c.appendChild(head);

    var ranked = GFRank.rankOffers(t, owned);
    if (!ranked.length) { c.appendChild(el("div", "why c-none", "No US availability found yet")); return c; }
    var top = ranked[0];
    var why = top.cat === "free" ? ("Free on " + svcName(top.o.service))
      : top.cat === "have" ? ("Included with your " + svcName(top.o.service))
      : ("Cheapest: " + offerText(top).replace(svcName(top.o.service) + " · ", svcName(top.o.service) + " "));
    c.appendChild(el("div", "why c-" + top.color, why));

    var opts = el("div", "opts"); var dividerPut = false;
    ranked.forEach(function (ro) {
      if (ro.cat === "pay" && !dividerPut && opts.children.length) { opts.appendChild(el("span", "optdiv", "pay / rent / buy")); dividerPut = true; }
      var b = el("button", "opt c-" + ro.color + (ro.o.confidence === "unverified" ? " unv" : ""));
      b.appendChild(document.createTextNode(svcName(ro.o.service)));
      var sub = ro.cat === "free" ? "Free" : ro.cat === "have" ? "included" : (ro.o.offer === "flatrate" ? "subscription" : ((ro.o.offer === "rent" ? "rent" : "buy") + (ro.o.price ? " " + ro.o.price : "")));
      b.appendChild(el("small", null, sub));
      b.onclick = function () { offerTap(t, ro, owned); };
      opts.appendChild(b);
    });
    c.appendChild(opts);

    var more = el("button", "more", "Details & sources"); var det = null;
    more.onclick = function () {
      if (det) { det.remove(); det = null; more.textContent = "Details & sources"; return; }
      det = titleDetail(t, ranked); c.appendChild(det); more.textContent = "Hide details";
    };
    c.appendChild(more);
    return c;
  }

  function titleDetail(t, ranked) {
    var d = el("div", "detail"); d.appendChild(el("h4", null, "Where to watch"));
    var ul = el("ul");
    ranked.forEach(function (ro) {
      var li = el("li");
      li.innerHTML = '<i class="dot ' + ro.color + '"></i> <b>' + esc(svcName(ro.o.service)) + "</b> · " + esc(offerText(ro).split(" · ").slice(1).join(" · ")) +
        (ro.o.seasons ? " · " + esc(GFRank.fmtSeasons(GFRank.seasonSet(ro.o.seasons, t.seasons))) : "") +
        ' <span class="conf ' + ro.o.confidence + '">' + ro.o.confidence + "</span>";
      if (ro.o.source) li.innerHTML += " · " + srcLink(ro.o.source);
      ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
  }

  function offerTap(t, ro, owned) {
    // Before leaving for a paid option, warn if the same seasons are on a service you have (or free).
    if (ro.cat === "pay") {
      var noWarn = load("gf_nowarn_title", {});
      var have = GFRank.alreadyHave(t, ro.o, owned);
      if (have && !noWarn[t.id]) { showHaveAlert(t, ro, have, owned); return; }
    }
    handleWatchTap(ro.o.service, svcWeb(ro.o.service) || "");
  }

  function showHaveAlert(t, ro, have, owned) {
    var back = el("div", "opensheet-bg"); var box = el("div", "opensheet");
    box.appendChild(el("h3", null, "Heads up"));
    var msg = t.title + " " + have.seasonsText + " is " + (have.free ? "free on " : "included with your ") + svcName(have.service) + ".";
    box.appendChild(el("div", "havemsg", msg));
    var watch = el("button", "openbtn"); watch.appendChild(el("div", "ob1", "Watch on " + svcName(have.service)));
    watch.appendChild(el("div", "ob2", have.free ? "Free" : "You already pay for this"));
    watch.onclick = function () { document.body.removeChild(back); handleWatchTap(have.service, svcWeb(have.service) || ""); };
    box.appendChild(watch);
    var cont = el("button", "openbtn"); cont.appendChild(el("div", "ob1", "Continue anyway"));
    cont.appendChild(el("div", "ob2", offerText(ro)));
    cont.onclick = function () { document.body.removeChild(back); handleWatchTap(ro.o.service, svcWeb(ro.o.service) || ""); };
    box.appendChild(cont);
    var rem = el("label", "rememberrow"); var chk = el("input"); chk.type = "checkbox";
    chk.onchange = function () { var m = load("gf_nowarn_title", {}); if (chk.checked) m[t.id] = 1; else delete m[t.id]; save("gf_nowarn_title", m); };
    rem.appendChild(chk); rem.appendChild(document.createTextNode(" Don't warn me for this title"));
    box.appendChild(rem);
    var cancel = el("button", "opencancel", "Cancel"); cancel.onclick = function () { document.body.removeChild(back); };
    box.appendChild(cancel);
    back.appendChild(box); back.onclick = function (e) { if (e.target === back) document.body.removeChild(back); };
    document.body.appendChild(back);
  }

  // A tappable button for one service app (the network's own stream, a pay app, etc.). Never a dead
  // chip: if the service has a web/app link it is a link; gold when the user has it, else orange.
  function svcBtn(id, owned) {
    var web = safeUrl(svcWeb(id)), have = owned.has(id);
    var a = el(web ? "a" : "span", "opt c-" + (have ? "gold" : "orange"));
    if (web) { a.href = web; a.onclick = function (e) { e.preventDefault(); handleWatchTap(id, web); }; }
    a.appendChild(document.createTextNode(svcName(id)));
    a.appendChild(el("small", null, have ? "you have it" : "subscription"));
    return a;
  }
  function watchBtn(r) {
    if (r.tba) { var t = el("span", "opt c-orange unv"); t.appendChild(document.createTextNode("Network TBA")); t.appendChild(el("small", null, "check listings")); return t; }
    var url = safeUrl(svcWeb(r.open) || (r.cat === "free" && r.w.free_evidence) || "");
    var a = el(url ? "a" : "span", "opt c-" + r.color + (r.w.confidence === "unverified" ? " unv" : ""));
    if (url) { a.href = url; a.onclick = function (e) { e.preventDefault(); handleWatchTap(r.open, url); }; }
    a.appendChild(document.createTextNode(r.w.name));
    var tag = r.cat === "free" ? r.freeNote : (r.open ? (r.viaBundle ? "via " : "") + svcName(r.open) : "");
    if (tag) a.appendChild(el("small", null, tag));
    return a;
  }

  // ---- "Open in app / browser" choice (phone) ----
  function svcObj(id) { for (var i = 0; i < SVC.length; i++) if (SVC[i].id === id) return SVC[i]; return null; }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
  function isAndroid() { return /android/i.test(navigator.userAgent); }
  function storeUrl(sv) {
    if (!sv) return "";
    if (isIOS()) return sv.ios_store || "";
    if (isAndroid()) return sv.play_pkg ? ("https://play.google.com/store/apps/details?id=" + sv.play_pkg)
      : ("https://play.google.com/store/search?q=" + encodeURIComponent(sv.name) + "&c=apps");
    return "";
  }
  function openInBrowser(web) { try { window.open(web, "_blank", "noopener"); } catch (e) { location.href = web; } }
  function openInApp(id, web) {
    var sv = svcObj(id), store = safeUrl(storeUrl(sv));
    if (!isIOS() && !isAndroid()) { openInBrowser(web); return; }   // desktop: just open the site
    // Universal link opens the app if installed; if we're still visible after 1.5s, go to the store.
    var opened = false, onhide = function () { opened = true; };
    document.addEventListener("visibilitychange", onhide);
    try { window.location.href = web; } catch (e) {}
    setTimeout(function () {
      document.removeEventListener("visibilitychange", onhide);
      if (!opened && document.visibilityState === "visible" && store) window.location.href = store;
    }, 1500);
  }
  function doOpen(choice, id, web) { if (choice === "browser") openInBrowser(web); else openInApp(id, web); }

  function handleWatchTap(id, web) {
    web = safeUrl(web);   // never navigate to a non-http(s) scheme from data
    var perSvc = load("gf_open_svc", {}), global = load("gf_open_default", "ask");
    var pref = (id && perSvc[id]) || global;
    if (pref === "app" || pref === "browser") { doOpen(pref, id, web); return; }
    openSheet(id, web);
  }

  function openSheet(id, web) {
    var sv = svcObj(id), name = sv ? sv.name : "this service";
    var back = el("div", "opensheet-bg");
    var box = el("div", "opensheet");
    box.appendChild(el("h3", null, "Open " + name));
    var mk = function (label, sub, choice) {
      var b = el("button", "openbtn"); b.appendChild(el("div", "ob1", label)); if (sub) b.appendChild(el("div", "ob2", sub));
      b.onclick = function () {
        if ($("#rememberChk").checked) {
          if (id) { var m = load("gf_open_svc", {}); m[id] = choice; save("gf_open_svc", m); }
          else save("gf_open_default", choice);
        }
        document.body.removeChild(back); doOpen(choice, id, web);
      };
      return b;
    };
    box.appendChild(mk("Open in app", "Launches the app · not installed? → app store", "app"));
    box.appendChild(mk("Open in browser", "Opens " + (sv && sv.web ? new URL(sv.web).hostname.replace(/^www\./, "") : "the website"), "browser"));
    var rem = el("label", "rememberrow");
    var chk = el("input"); chk.type = "checkbox"; chk.id = "rememberChk";
    rem.appendChild(chk); rem.appendChild(document.createTextNode(" Remember my choice"));
    box.appendChild(rem);
    var cancel = el("button", "opencancel", "Cancel"); cancel.onclick = function () { document.body.removeChild(back); };
    box.appendChild(cancel);
    back.appendChild(box);
    back.onclick = function (e) { if (e.target === back) document.body.removeChild(back); };
    document.body.appendChild(back);
  }

  // Plain-English trust labels (the data keeps its internal confidence values).
  var CONF_LABEL = { "confirmed": "Confirmed", "league-deal": "TV deal", "season": "Local TV", "unverified": "Not confirmed yet" };
  function confTag(c) { return ' <span class="conf ' + esc(c) + '">' + esc(CONF_LABEL[c] || c) + "</span>"; }
  function detail(g, ranked) {
    var d = el("div", "detail");
    d.appendChild(el("h4", null, "Where to watch"));
    var ul = el("ul");
    ranked.forEach(function (r) {
      var li = el("li");
      var sn = r.open ? svcName(r.open) : "";
      var tail = r.cat === "free" ? (" · " + esc(r.freeNote)) : (sn && sn !== r.w.name ? " → " + esc(sn) + (r.viaBundle ? " (bundle)" : "") : "");
      li.innerHTML = '<i class="dot ' + r.color + '"></i> <b>' + esc(r.w.name) + "</b>" + tail +
        (r.w.lang === "es" ? " · Spanish" : "") + confTag(r.w.confidence);
      if (/^https?:/.test(r.w.source || "")) li.innerHTML += ' · ' + srcLink(r.w.source);
      if (r.w.why) li.appendChild(el("div", "muted", r.w.why));
      ul.appendChild(li);
    });
    if (!ranked.length) ul.appendChild(el("li", "muted", "No confirmed US TV/stream listing yet."));
    d.appendChild(ul);

    // Radio: only listings we can stand behind (per-game or team flagship for the season).
    var listen = (g.listen || []).filter(function (l) { return l.confidence !== "unverified"; });
    if (listen.length) {
      d.appendChild(el("h4", null, "Where to listen"));
      var lu = el("ul");
      listen.forEach(function (l) {
        var li = el("li");
        var label = l.name + (l.team ? " (" + l.team + ")" : "") + (l.app ? " · " + l.app : "") + (l.lang === "es" ? " · Spanish" : "");
        var llink = safeUrl(l.link);
        li.innerHTML = llink ? '<a href="' + esc(llink) + '" target="_blank" rel="noopener">' + esc(label) + "</a>" : esc(label);
        li.innerHTML += ' <span class="conf ' + esc(l.confidence) + '">' + (l.kind === "team" ? "Team radio" : (l.confidence === "confirmed" ? "Confirmed" : "Season")) + "</span>";
        if (/^https?:/.test(l.source || "")) li.innerHTML += " · " + srcLink(l.source);
        lu.appendChild(li);
      });
      d.appendChild(lu);
    }
    var glink = safeUrl(g.link);
    if (glink && !/espn\.com/i.test(glink)) { var p = el("div"); p.style.marginTop = "8px"; p.innerHTML = '<a href="' + esc(glink) + '" target="_blank" rel="noopener">Game page ↗</a>'; d.appendChild(p); }
    return d;
  }

  function srcLink(s) {
    if (/^https?:/.test(s)) { try { var h = new URL(s).hostname.replace(/^www\./, ""); return '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(h) + "</a>"; } catch (e) {} }
    return '<span class="muted">' + esc(s) + "</span>";
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (m) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[m]; }); }
  // Only ever open absolute http(s) links. Blocks javascript:/data:/other schemes that could sneak
  // in through schedule data or a listen/game URL. Returns "" when not safe.
  function safeUrl(u) { u = String(u == null ? "" : u).trim(); return /^https?:\/\//i.test(u) ? u : ""; }

  // ---- settings
  window.GFOpenSettings = function () { openSettings(); };
  function openSettings() { var dlg = $("#settings"); if (!dlg.open) dlg.showModal(); }
  function buildSettings() {
    var box = $("#svcList"); box.innerHTML = "";
    SVC.forEach(function (sv) {
      var lab = el("label");
      var cb = el("input"); cb.type = "checkbox"; cb.checked = store.services.indexOf(sv.id) >= 0;
      cb.onchange = function () { var a = store.services, i = a.indexOf(sv.id); if (cb.checked && i < 0) a.push(sv.id); if (!cb.checked && i >= 0) a.splice(i, 1); store.services = a; render(); };
      lab.appendChild(cb); lab.appendChild(document.createTextNode(" " + sv.name));
      box.appendChild(lab);
    });
    buildTzSettings();
    buildOpenPrefs();
    // follow sports / leagues
    var groups = {}, leagues = {};
    (state.data.games || []).forEach(function (g) { groups[g.group] = 1; leagues[g.league] = g.league_name; });
    chipPicker($("#followGroups"), Object.keys(groups).sort(), function (x) { return x; }, "groups");
    chipPicker($("#followLeagues"), Object.keys(leagues).sort(function (a, b) { return leagues[a] < leagues[b] ? -1 : 1; }), function (x) { return leagues[x]; }, "leagues");
    buildFollowedTeams();
    $("#teamQ").addEventListener("input", teamSearch);
    var pb = $("#privacyBox");
    if (pb) pb.innerHTML = "Everything you pick — your services, teams and city — stays on this device only. No ads, no tracking, no account. " +
      "Not affiliated with, endorsed by, or sponsored by any league, team, network or streaming service; their names are used only to tell you where a game airs." +
      ' ' + legalLinks();
    var rb = $("#resetBtn");
    if (rb && !rb._wired) {
      rb._wired = 1;
      rb.onclick = function () {
        if (!confirm("Clear your services, teams and city on this device? This can't be undone.")) return;
        // Keep the trial/purchase records (gf_trial_start, gf_unlocked): resetting settings must not restart the free trial.
        try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf("gf_") === 0 && k !== "gf_trial_start" && k !== "gf_unlocked") localStorage.removeItem(k); }); } catch (e) {}
        location.reload();
      };
    }
  }
  function cityLabel(c) { return c.name + " · " + tzShort(c.tz); }
  function buildTzSettings() {
    var cur = $("#tzCurrent"); if (!cur) return;
    var useL = load("gf_use_location", false), city = load("gf_city", null);
    var tz = activeTz();
    cur.innerHTML = useL ? ("Using your device's time zone: <b>" + tz + " (" + tzShort(tz) + ")</b>")
      : (city ? ("Showing times in <b>" + esc(city.name) + " (" + tzShort(city.tz) + ")</b>") : ("Showing times in your device zone <b>" + tz + " (" + tzShort(tz) + ")</b> — pick a city to lock it."));
    $("#useLoc").checked = useL;
    $("#useLoc").onchange = function () { save("gf_use_location", this.checked); buildTzSettings(); tzBanner(); render(); };
    $("#cityQ").oninput = function () {
      var q = this.value.trim().toLowerCase(), box = $("#cityResults"); box.innerHTML = "";
      if (q.length < 2) return;
      var list = CITIES.filter(function (c) { return c[0].toLowerCase().indexOf(q) >= 0; });
      try { (Intl.supportedValuesOf ? Intl.supportedValuesOf("timeZone") : []).forEach(function (z) { if (z.toLowerCase().indexOf(q) >= 0 && !list.some(function (c) { return c[1] === z; })) list.push([z.split("/").pop().replace(/_/g, " "), z]); }); } catch (e) {}
      list.slice(0, 12).forEach(function (c) {
        var ch = el("button", "chip", c[0] + " · " + tzShort(c[1]));
        ch.onclick = function () { save("gf_city", { name: c[0], tz: c[1] }); save("gf_use_location", false); $("#cityQ").value = ""; box.innerHTML = ""; buildTzSettings(); tzBanner(); render(); };
        box.appendChild(ch);
      });
    };
  }

  // Travel reminder: location off + device zone differs from the saved city's zone.
  function tzBanner() {
    var b = $("#tzbanner"); if (!b) return;
    var useL = load("gf_use_location", false), city = load("gf_city", null);
    if (useL || !city) { b.hidden = true; return; }
    var dev = deviceTz();
    if (!dev || dev === city.tz || tzShort(dev) === tzShort(city.tz)) { b.hidden = true; return; }
    var devCity = (CITIES.filter(function (c) { return c[1] === dev; })[0] || [dev.split("/").pop().replace(/_/g, " ")])[0];
    b.hidden = false; b.innerHTML = "";
    b.appendChild(el("span", "tzmsg", "Looks like you're in " + devCity + " time. Switch from " + city.name + "?"));
    var sw = el("button", "tzbtn", "Switch"); sw.onclick = function () { save("gf_city", { name: devCity, tz: dev }); buildTzSettings(); tzBanner(); render(); };
    var keep = el("button", "tzbtn ghost", "Keep " + city.name); keep.onclick = function () { save("gf_tz_dismiss", dev); b.hidden = true; };
    if (load("gf_tz_dismiss", null) === dev) { b.hidden = true; return; }
    b.appendChild(sw); b.appendChild(keep);
  }

  // A clear warning when the schedule snapshot is old (cron refreshes every 15 min, so >3h means
  // the refresh is down or the viewer is offline on a cached copy). Keeps us from quietly showing
  // stale times/listings as if they were current.
  function staleBanner() {
    var b = $("#stalebanner"); if (!b) return;
    var gen = (state.data && state.data.generated) ? new Date(state.data.generated).getTime() : 0;
    var ageH = gen ? (Date.now() - gen) / 3600000 : 999;
    if (gen && ageH < 2) { b.hidden = true; b.innerHTML = ""; return; }
    var when = gen ? new Date(gen).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "an unknown time";
    b.hidden = false;
    b.textContent = "⚠ Schedule may be out of date — last updated " + when + ". Reopen when you're back online to refresh.";
  }

  function buildOpenPrefs() {
    var box = $("#openDefault"); if (!box) return; box.innerHTML = "";
    var cur = load("gf_open_default", "ask");
    [["ask", "Always ask"], ["app", "Open in app"], ["browser", "Open in browser"]].forEach(function (o) {
      var b = el("button", cur === o[0] ? "on" : "", o[1]);
      b.onclick = function () { save("gf_open_default", o[0]); buildOpenPrefs(); };
      box.appendChild(b);
    });
    // per-service overrides: only for services Saint follows/has, that are real apps
    var ov = $("#openOverrides"); ov.innerHTML = "";
    var map = load("gf_open_svc", {});
    var ids = store.services.slice();
    if (!ids.length) return;
    ov.appendChild(el("div", "muted", "Per-service (optional):"));
    ids.forEach(function (id) {
      var sv = svcObj(id); if (!sv || (!sv.web && !sv.ios_store)) return;
      var row = el("div", "ovr"); row.appendChild(el("span", "nm", sv.name));
      var sel = el("select");
      [["", "use default"], ["app", "app"], ["browser", "browser"]].forEach(function (o) {
        var op = el("option", null, o[1]); op.value = o[0]; if ((map[id] || "") === o[0]) op.selected = true; sel.appendChild(op);
      });
      sel.onchange = function () { var m = load("gf_open_svc", {}); if (sel.value) m[id] = sel.value; else delete m[id]; save("gf_open_svc", m); };
      row.appendChild(sel); ov.appendChild(row);
    });
  }
  function chipPicker(box, keys, label, storeKey) {
    box.innerHTML = "";
    keys.forEach(function (k) {
      var on = store[storeKey].indexOf(k) >= 0;
      var c = el("button", "chip" + (on ? " on" : ""), label(k));
      c.onclick = function () { var a = store[storeKey], i = a.indexOf(k); if (i >= 0) a.splice(i, 1); else a.push(k); store[storeKey] = a; c.classList.toggle("on"); render(); };
      box.appendChild(c);
    });
  }
  function allTeams() {
    var m = {};
    (state.data.games || []).forEach(function (g) {
      [g.home, g.away].forEach(function (t) { if (t && t.id && t.name) { var k = teamKey(g.league, t.id); m[k] = { id: k, name: t.name, lg: g.league_name }; } });
    });
    return m;
  }
  function buildFollowedTeams() {
    var box = $("#followTeams"), m = allTeams(); box.innerHTML = "";
    store.teams.forEach(function (id) {
      var t = m[id]; var c = el("button", "chip on", (t ? t.name : id) + " ✕");
      c.onclick = function () { var a = store.teams, i = a.indexOf(id); if (i >= 0) a.splice(i, 1); store.teams = a; buildFollowedTeams(); render(); };
      box.appendChild(c);
    });
  }
  function teamSearch() {
    var q = $("#teamQ").value.trim().toLowerCase(), box = $("#teamResults"); box.innerHTML = "";
    if (q.length < 2) return;
    var m = allTeams(), out = [];
    for (var id in m) if (m[id].name.toLowerCase().indexOf(q) >= 0) out.push(m[id]);
    out.slice(0, 20).forEach(function (t) {
      var on = store.teams.indexOf(t.id) >= 0;
      var c = el("button", "chip" + (on ? " on" : ""), t.name + " · " + t.lg);
      c.onclick = function () { var a = store.teams; if (a.indexOf(t.id) < 0) { a.push(t.id); store.teams = a; } buildFollowedTeams(); render(); };
      box.appendChild(c);
    });
  }

  syncSeg();

  // --- live score polling: refresh only the live/soon leagues' scoreboards every ~45s ---
  function liveRerender() { var y = window.scrollY; render(); window.scrollTo(0, y); }
  function pollLive() {
    if (!state.data || document.visibilityState !== "visible") return;
    if (document.querySelector(".opensheet-bg")) return;    // don't re-render under a popup
    try { if (window.GFLive) GFLive.refreshLive(state.data.games, liveRerender); } catch (e) {}
  }
  setInterval(pollLive, 45000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") pollLive(); });
  setTimeout(pollLive, 3000);

  // --- app auto-update: keep the saved copy (instant open), check often, swap in safely ---
  function updatedToast() {
    var b = el("div", null, "Updated ✓"); b.id = "gfupd";
    b.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99;background:#3fb68b;color:#062b1d;font-weight:700;padding:10px 18px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.5);font-size:14px";
    document.body.appendChild(b); setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 2500);
  }
  function safeToSwap() {
    // never yank the page mid-popup or while typing
    if (document.querySelector(".opensheet-bg")) return false;
    var dlg = $("#settings"); if (dlg && dlg.open) return false;
    var a = document.activeElement; if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return false;
    return true;
  }
  // Native (Capacitor) builds serve locally and don't need/benefit from a service worker — skip it.
  if (window.GF_DEV_NOSW && "serviceWorker" in navigator) { navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.update(); }); }); }
  if (!window.GF_NATIVE && !window.GF_DEV_NOSW && "serviceWorker" in navigator) {
    try { if (sessionStorage.getItem("gf_updated")) { sessionStorage.removeItem("gf_updated"); setTimeout(updatedToast, 400); } } catch (e) {}
    var swReg = null, pendingSwap = false, reloading = false;
    var hadController = !!navigator.serviceWorker.controller;   // false on a first visit
    var applyUpdate = function () {
      if (!swReg || !swReg.waiting) return;
      if (!safeToSwap()) { pendingSwap = true; return; }   // defer until safe
      pendingSwap = false;
      try { sessionStorage.setItem("gf_updated", "1"); } catch (e) {}
      swReg.waiting.postMessage({ type: "skipWaiting" });
    };
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      // Only reload on a real UPDATE. On a first visit clients.claim fires this too - reloading
      // then would wipe the welcome/Setup the user is filling in.
      if (!hadController || reloading) return; reloading = true; location.reload();
    });
    var reg = navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
    reg.then(function (r) {
      swReg = r;
      if (r.waiting && navigator.serviceWorker.controller) applyUpdate();  // one was already ready
      r.addEventListener("updatefound", function () {
        var nw = r.installing; if (!nw) return;
        nw.addEventListener("statechange", function () {
          if (nw.state === "installed" && navigator.serviceWorker.controller) applyUpdate();  // update (not first install)
        });
      });
      r.update().catch(function () {});
      setInterval(function () { r.update().catch(function () {}); }, 5 * 60 * 1000);   // every 5 min
    }).catch(function () {});
    var recheck = function () { if (document.visibilityState === "visible" && swReg) { swReg.update().catch(function () {}); if (pendingSwap) applyUpdate(); } };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
  }
})();
