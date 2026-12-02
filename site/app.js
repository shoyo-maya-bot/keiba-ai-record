// 成績ページ: data.json（Actions で predictions/ と results/ から作る）を読んで表とグラフを描く。外部への通信はしない。
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var HIST = "https://github.com/shoyo-maya-bot/keiba-ai-record/commits/main/predictions/";
  var LABEL = { before: "発走前", after: "後から登録", unknown: "要確認" };
  var tip = document.getElementById("tip");

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function pct(n, d) { return d ? Math.round((n / d) * 100) + "%" : "—"; }
  function yen(n) { return n.toLocaleString() + "円"; }
  function md(date) { var p = date.split("-"); return Number(p[1]) + "/" + Number(p[2]); }
  function hhmm(iso) { return iso ? iso.slice(5, 10).replace("-", "/") + " " + iso.slice(11, 16) : "—"; }

  // ツールチップ（マウスは追従、タッチはタップで出して、ほかを触るまで残す）
  var pinned = false;
  function showTip(evt, lines) {
    tip.textContent = "";
    lines.forEach(function (l, i) { tip.appendChild(h("div", l, i ? "" : "tip-title")); });
    tip.hidden = false;
    var x = evt.clientX + 14, y = evt.clientY + 14, w = tip.offsetWidth, hh = tip.offsetHeight;
    if (x + w > window.innerWidth - 8) x = Math.max(8, evt.clientX - w - 14);
    if (y + hh > window.innerHeight - 8) y = Math.max(8, evt.clientY - hh - 14);
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTip() { tip.hidden = true; pinned = false; }
  function bindTip(target, lines, onShow) {
    target.addEventListener("pointermove", function (e) { if (e.pointerType === "touch") return; onShow && onShow(); showTip(e, lines()); });
    target.addEventListener("pointerdown", function (e) { if (e.pointerType !== "touch") return; onShow && onShow(); showTip(e, lines()); pinned = true; e.stopPropagation(); });
  }
  document.addEventListener("pointerdown", function () { if (pinned) hideTip(); });

  function tile(parent, label, value, detail) {
    var t = h("div", null, "tile");
    t.appendChild(h("div", label, "label"));
    t.appendChild(h("div", value, "value"));
    if (detail) t.appendChild(h("div", detail, "detail"));
    parent.appendChild(t);
  }

  function frame(box, n, yMax, yTicks, fmt) {
    var W = Math.max(300, Math.round(box.clientWidth || 900)), H = W < 560 ? 240 : 300, m = { t: 22, r: 12, b: 34, l: 44 };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true" });
    box.appendChild(svg);
    var defs = el("defs", {}, svg);
    var pat = el("pattern", { id: box.id + "-hatch", patternUnits: "userSpaceOnUse", width: 6, height: 6, patternTransform: "rotate(45)" }, defs);
    el("line", { x1: 0, y1: 0, x2: 0, y2: 6, "class": "hatch" }, pat);
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var y = function (v) { return m.t + ih - (v / yMax) * ih; };
    yTicks.forEach(function (v) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), "class": v === 0 ? "base" : "grid" }, svg);
      var t = el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, svg); t.textContent = fmt(v);
    });
    return { svg: svg, W: W, H: H, m: m, iw: iw, ih: ih, y: y, step: iw / n, hatch: "url(#" + box.id + "-hatch)" };
  }

  function xLabels(f, days, cx) {
    var every = Math.ceil(days.length / (f.W < 560 ? 4 : 10));
    days.forEach(function (d, i) {
      if (i % every && i !== days.length - 1) return;
      var t = el("text", { x: cx(i), y: f.H - 12, "text-anchor": "middle" }, f.svg); t.textContent = md(d.date);
    });
  }

  // 「後から登録・要確認」の日の帯（グラフの背景）
  function shadeNotBefore(f, days) {
    var runs = [], start = null;
    days.forEach(function (d, i) {
      var nb = d.publication !== "before";
      if (nb && start === null) start = i;
      if ((!nb || i === days.length - 1) && start !== null) { runs.push([start, nb ? i : i - 1]); start = null; }
    });
    runs.forEach(function (r) {
      var x = f.m.l + f.step * r[0], w = f.step * (r[1] - r[0] + 1);
      var band = el("rect", { x: x, y: f.m.t, width: w, height: f.ih, "class": "band" });
      f.svg.insertBefore(band, f.svg.firstChild.nextSibling);
      if (w > 90) { var t = el("text", { x: x + 6, y: f.m.t - 6 }, f.svg); t.textContent = "後から登録した期間"; }
    });
  }

  function roiChart(box, days) {
    var cost = 0, pay = 0, pts = [];
    days.forEach(function (d) { cost += d.cost; pay += d.payout; if (cost) pts.push({ d: d, v: (pay / cost) * 100, day: d.cost ? (d.payout / d.cost) * 100 : null }); });
    if (!pts.length) { box.textContent = "まだ買い目の記録がありません"; return; }
    var max = Math.max(120, Math.ceil(Math.max.apply(null, pts.map(function (p) { return p.v; })) / 20) * 20);
    var ticks = []; for (var v = 0; v <= max; v += max > 200 ? 50 : 20) ticks.push(v);
    var f = frame(box, pts.length, max, ticks, function (v) { return v + "%"; });
    var cx = function (i) { return f.m.l + f.step * (i + 0.5); };
    shadeNotBefore(f, pts.map(function (p) { return p.d; }));
    el("line", { x1: f.m.l, x2: f.W - f.m.r, y1: f.y(100), y2: f.y(100), "class": "ref" }, f.svg);
    var rt = el("text", { x: f.W - f.m.r, y: f.y(100) - 6, "text-anchor": "end" }, f.svg); rt.textContent = "100%＝収支トントン";
    el("path", { d: pts.map(function (p, i) { return (i ? "L" : "M") + cx(i) + " " + f.y(p.v); }).join(" "), "class": "line" }, f.svg);
    var last = pts[pts.length - 1];
    var lb = el("text", { x: cx(pts.length - 1), y: f.y(last.v) - 12, "text-anchor": "end", "class": "lbl" }, f.svg); lb.textContent = Math.round(last.v) + "%";
    var cross = el("line", { y1: f.m.t, y2: f.m.t + f.ih, "class": "cross", visibility: "hidden" }, f.svg);
    var dot = el("circle", { r: 5, "class": "dot", visibility: "hidden" }, f.svg);
    pts.forEach(function (p, i) {
      var r = el("rect", { x: f.m.l + f.step * i, y: f.m.t, width: f.step, height: f.ih, "class": "hit" }, f.svg);
      bindTip(r, function () {
        return [p.d.date + "（" + LABEL[p.d.publication] + "）", "累計 " + Math.round(p.v) + "%", "この日 " + (p.day == null ? "—" : Math.round(p.day) + "%") + "・" + p.d.tickets + " 点・的中 " + p.d.ticket_hits];
      }, function () {
        cross.setAttribute("x1", cx(i)); cross.setAttribute("x2", cx(i)); cross.setAttribute("visibility", "visible");
        dot.setAttribute("cx", cx(i)); dot.setAttribute("cy", f.y(p.v)); dot.setAttribute("visibility", "visible");
      });
    });
    f.svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "touch") return; cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); hideTip(); });
    xLabels(f, pts.map(function (p) { return p.d; }), cx);
  }

  function winChart(box, days) {
    var rows = days.filter(function (d) { return d.races; });
    if (!rows.length) { box.textContent = "まだ記録がありません"; return; }
    var max = Math.max(50, Math.ceil(Math.max.apply(null, rows.map(function (d) { return (d.honmei_wins / d.races) * 100; })) / 10) * 10);
    var ticks = []; for (var v = 0; v <= max; v += 10) ticks.push(v);
    var f = frame(box, rows.length, max, ticks, function (v) { return v + "%"; });
    var cx = function (i) { return f.m.l + f.step * (i + 0.5); };
    var bw = Math.max(4, Math.min(28, f.step - 4)), base = f.y(0);
    rows.forEach(function (d, i) {
      var v = (d.honmei_wins / d.races) * 100, top = f.y(v), x = cx(i) - bw / 2, hgt = base - top, r = Math.min(4, bw / 2, hgt);
      if (hgt > 0) {
        var path = "M" + x + " " + base + "V" + (top + r) + "Q" + x + " " + top + " " + (x + r) + " " + top + "H" + (x + bw - r) + "Q" + (x + bw) + " " + top + " " + (x + bw) + " " + (top + r) + "V" + base + "Z";
        var b = el("path", { d: path, "class": d.publication === "before" ? "bar" : "bar hatched" }, f.svg);
        if (d.publication !== "before") b.style.fill = f.hatch;
      } else {
        el("line", { x1: x, x2: x + bw, y1: base - 1, y2: base - 1, "class": "zero" }, f.svg);
      }
      var hit = el("rect", { x: f.m.l + f.step * i, y: f.m.t, width: f.step, height: f.ih, "class": "hit" }, f.svg);
      bindTip(hit, function () { return [d.date + "（" + LABEL[d.publication] + "）", "勝率 " + Math.round(v) + "%（" + d.honmei_wins + " / " + d.races + "）", "3 着以内 " + pct(d.honmei_top3, d.races)]; });
    });
    f.svg.addEventListener("pointerleave", function (e) { if (e.pointerType !== "touch") hideTip(); });
    xLabels(f, rows, cx);
  }

  function totals(days) {
    var t = { days: days.length, races: 0, wins: 0, top3: 0, cost: 0, pay: 0, tickets: 0, hits: 0, maxPay: 0, kinds: {} };
    days.forEach(function (d) {
      t.races += d.races; t.wins += d.honmei_wins; t.top3 += d.honmei_top3; t.cost += d.cost; t.pay += d.payout; t.tickets += d.tickets; t.hits += d.ticket_hits;
      t.maxPay = Math.max(t.maxPay, d.max_payout || 0);
      for (var k in d.by_kind) { var a = t.kinds[k] || (t.kinds[k] = { count: 0, hits: 0, payout: 0 }); a.count += d.by_kind[k].count; a.hits += d.by_kind[k].hits; a.payout += d.by_kind[k].payout; }
    });
    return t;
  }

  function tileGroup(id, t, note) {
    var box = document.getElementById(id);
    if (!t.days) { box.appendChild(h("p", note, "caption")); return; }
    tile(box, "開催日", t.days + " 日", null);
    tile(box, "◎ 勝率", pct(t.wins, t.races), t.wins + " 勝 / " + t.races + " レース");
    tile(box, "◎ 3 着以内", pct(t.top3, t.races), t.top3 + " / " + t.races + " レース");
    tile(box, "買い目 回収率", pct(t.pay, t.cost), "購入 " + yen(t.cost) + " → 払戻 " + yen(t.pay));
  }

  function render(data) {
    var days = data.days;
    var pre = days.filter(function (d) { return d.publication === "before"; });
    var tp = totals(pre), ta = totals(days);
    tileGroup("tiles-before", tp, "まだありません。");
    tileGroup("tiles-all", ta, "まだありません。");
    if (days.length) document.getElementById("period").textContent = "全期間: " + days[0].date + " 〜 " + days[days.length - 1].date + "（答え合わせが済んだ日）。発走前に公開した日は " + pre.length + " 日です。";
    if (ta.cost && ta.maxPay) {
      document.getElementById("spread").textContent = "回収率は少ない高配当で大きく動きます。全期間でいちばん高い的中 1 点（" + yen(ta.maxPay) + "）を除くと、買い目の回収率は " + pct(ta.pay - ta.maxPay, ta.cost - 100) + " です。";
    }

    var drawCharts = function () {
      var a = document.getElementById("chart-roi"), b = document.getElementById("chart-win");
      a.textContent = ""; b.textContent = ""; hideTip();
      roiChart(a, days); winChart(b, days);
    };
    drawCharts();
    var lastW = window.innerWidth, timer = null;
    window.addEventListener("resize", function () {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth; clearTimeout(timer); timer = setTimeout(drawCharts, 150);
    });

    var kb = document.querySelector("#kinds tbody");
    function kindRow(name, a) {
      var tr = h("tr");
      tr.appendChild(h("th", name)); tr.firstChild.scope = "row";
      tr.appendChild(h("td", a.count.toLocaleString(), "num")); tr.appendChild(h("td", String(a.hits), "num"));
      tr.appendChild(h("td", yen(a.count * 100), "num")); tr.appendChild(h("td", yen(a.payout), "num"));
      tr.appendChild(h("td", pct(a.payout, a.count * 100), "num"));
      kb.appendChild(tr);
    }
    Object.keys(ta.kinds).sort(function (a, b) { return ta.kinds[b].count - ta.kinds[a].count; }).forEach(function (k) { kindRow(k, ta.kinds[k]); });
    kindRow("全体", { count: ta.tickets, hits: ta.hits, payout: ta.pay });

    var db = document.querySelector("#days tbody"), cum = { cost: 0, pay: 0 }, cumBy = {};
    days.forEach(function (d) { cum.cost += d.cost; cum.pay += d.payout; cumBy[d.date] = pct(cum.pay, cum.cost); });
    var notes = [];
    days.slice().reverse().forEach(function (d) {
      var tr = h("tr");
      var th = h("th", d.date); th.scope = "row"; tr.appendChild(th);
      var c = h("td"); c.appendChild(h("span", LABEL[d.publication], "chip " + d.publication)); tr.appendChild(c);
      tr.appendChild(h("td", d.honmei_wins + " / " + d.races, "num"));
      tr.appendChild(h("td", pct(d.honmei_top3, d.races), "num"));
      tr.appendChild(h("td", d.tickets ? d.tickets + " / " + d.ticket_hits : "—", "num"));
      tr.appendChild(h("td", d.cost ? pct(d.payout, d.cost) : "—", "num"));
      tr.appendChild(h("td", cumBy[d.date], "num"));
      var s = h("td"), a = h("a"); a.href = HIST + d.date + ".json"; a.title = "この予想ファイルの変更履歴"; a.appendChild(h("code", d.prediction_sha256 || "—")); s.appendChild(a); tr.appendChild(s);
      tr.appendChild(h("td", hhmm(d.committed_at) + " / " + hhmm(d.first_start), "num"));
      db.appendChild(tr);
      if (d.late_races) notes.push(d.date + " は予想の時刻が発走より後だった " + d.late_races + " レースを除外");
      if (d.honmei_no_finish) notes.push(d.date + " は着順のない◎ " + d.honmei_no_finish + " 頭（取消・除外など）を数えていません");
      if (d.tickets_unsettled) notes.push(d.date + " は払戻が未確定の買い目 " + d.tickets_unsettled + " 点を数えていません");
    });
    var nl = document.getElementById("notes");
    notes.forEach(function (n) { nl.appendChild(h("li", n)); });
    if (data.pending.length) document.getElementById("pending").textContent = "答え合わせ待ち: " + data.pending.map(function (p) { return p.date; }).join("、") + "（予想は公開済み）";
    if (data.generated) document.getElementById("generated").textContent = "このページのデータ: " + data.generated.replace("T", " ").slice(0, 16) + " 時点";
  }

  fetch("data.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(render).catch(function () {
    document.getElementById("tiles-before").textContent = "成績データを読み込めませんでした。";
  });
})();
