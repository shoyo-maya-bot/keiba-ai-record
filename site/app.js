// 成績ページ: data.json（Actions で predictions/ と results/ から作る）を読んで表とグラフを描く。外部への通信はしない。
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var REPO = "https://github.com/shoyo-maya-bot/keiba-ai-record/blob/main/predictions/";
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
  function md(date) { var p = date.split("-"); return Number(p[1]) + "/" + Number(p[2]); }

  function showTip(evt, lines) {
    tip.textContent = "";
    lines.forEach(function (l, i) { var s = h(i ? "div" : "strong", l); tip.appendChild(s); if (!i) tip.appendChild(document.createElement("br")); });
    tip.hidden = false;
    var x = evt.clientX + 14, y = evt.clientY + 14, w = tip.offsetWidth, hh = tip.offsetHeight;
    if (x + w > window.innerWidth - 8) x = evt.clientX - w - 14;
    if (y + hh > window.innerHeight - 8) y = evt.clientY - hh - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  function hideTip() { tip.hidden = true; }

  function tile(parent, label, value, detail) {
    var t = h("div", null, "tile");
    t.appendChild(h("div", label, "label"));
    t.appendChild(h("div", value, "value"));
    if (detail) t.appendChild(h("div", detail, "detail"));
    parent.appendChild(t);
  }

  function frame(box, n, yMax, yTicks, fmt) {
    var W = Math.max(300, Math.round(box.clientWidth || 900)), H = W < 560 ? 230 : 300, m = { t: 16, r: 12, b: 34, l: 42 };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H });
    box.appendChild(svg);
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var y = function (v) { return m.t + ih - (v / yMax) * ih; };
    yTicks.forEach(function (v) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), "class": v === 0 ? "base" : "grid" }, svg);
      var t = el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, svg); t.textContent = fmt(v);
    });
    return { svg: svg, W: W, H: H, m: m, iw: iw, ih: ih, y: y, step: iw / n };
  }

  function xLabels(f, days, cx) {
    var every = Math.ceil(days.length / (f.W < 560 ? 4 : 10));
    days.forEach(function (d, i) {
      if (i % every && i !== days.length - 1) return;
      var t = el("text", { x: cx(i), y: f.H - 12, "text-anchor": "middle" }, f.svg); t.textContent = md(d.date);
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
    el("line", { x1: f.m.l, x2: f.W - f.m.r, y1: f.y(100), y2: f.y(100), "class": "ref" }, f.svg);
    var rt = el("text", { x: f.m.l + 4, y: f.y(100) - 6 }, f.svg); rt.textContent = "100%（収支トントン）";
    el("path", { d: pts.map(function (p, i) { return (i ? "L" : "M") + cx(i) + " " + f.y(p.v); }).join(" "), "class": "line" }, f.svg);
    var last = pts[pts.length - 1];
    var lb = el("text", { x: cx(pts.length - 1), y: f.y(last.v) - 12, "text-anchor": "end", "class": "lbl" }, f.svg); lb.textContent = Math.round(last.v) + "%";
    var cross = el("line", { y1: f.m.t, y2: f.m.t + f.ih, "class": "cross", visibility: "hidden" }, f.svg);
    var dot = el("circle", { r: 5, "class": "dot", visibility: "hidden" }, f.svg);
    pts.forEach(function (p, i) {
      var r = el("rect", { x: f.m.l + f.step * i, y: f.m.t, width: f.step, height: f.ih, "class": "hit" }, f.svg);
      r.addEventListener("pointermove", function (e) {
        cross.setAttribute("x1", cx(i)); cross.setAttribute("x2", cx(i)); cross.setAttribute("visibility", "visible");
        dot.setAttribute("cx", cx(i)); dot.setAttribute("cy", f.y(p.v)); dot.setAttribute("visibility", "visible");
        showTip(e, [p.d.date, "累計 " + Math.round(p.v) + "%", "この日 " + (p.day == null ? "—" : Math.round(p.day) + "%") + "（" + p.d.tickets + " 点・的中 " + p.d.ticket_hits + "）"]);
      });
    });
    f.svg.addEventListener("pointerleave", function () { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); hideTip(); });
    xLabels(f, pts.map(function (p) { return p.d; }), cx);
  }

  function winChart(box, days) {
    var rows = days.filter(function (d) { return d.races; });
    var max = Math.max(50, Math.ceil(Math.max.apply(null, rows.map(function (d) { return (d.honmei_wins / d.races) * 100; })) / 10) * 10);
    var ticks = []; for (var v = 0; v <= max; v += 10) ticks.push(v);
    var f = frame(box, rows.length, max, ticks, function (v) { return v + "%"; });
    var cx = function (i) { return f.m.l + f.step * (i + 0.5); };
    var bw = Math.max(4, Math.min(28, f.step - 4)), base = f.y(0);
    rows.forEach(function (d, i) {
      var v = (d.honmei_wins / d.races) * 100, top = f.y(v), x = cx(i) - bw / 2, hgt = base - top, r = Math.min(4, bw / 2, hgt);
      var path = hgt <= 0 ? "" : "M" + x + " " + base + "V" + (top + r) + "Q" + x + " " + top + " " + (x + r) + " " + top + "H" + (x + bw - r) + "Q" + (x + bw) + " " + top + " " + (x + bw) + " " + (top + r) + "V" + base + "Z";
      if (path) el("path", { d: path, "class": "bar" + (d.published_before_race ? "" : " muted") }, f.svg);
      var hit = el("rect", { x: f.m.l + f.step * i, y: f.m.t, width: f.step, height: f.ih, "class": "hit" }, f.svg);
      hit.addEventListener("pointermove", function (e) { showTip(e, [d.date, "勝率 " + Math.round(v) + "%（" + d.honmei_wins + " / " + d.races + "）", "3 着以内 " + pct(d.honmei_top3, d.races), d.published_before_race ? "発走前に公開" : "後から登録"]); });
    });
    f.svg.addEventListener("pointerleave", hideTip);
    xLabels(f, rows, cx);
    var cap = h("p", "薄い棒は「後から登録」の日、濃い棒は発走前に公開した日です。", "caption");
    box.appendChild(cap);
  }

  function render(data) {
    var days = data.days;
    var races = 0, wins = 0, top3 = 0, cost = 0, pay = 0, tickets = 0, hits = 0, pre = 0, kinds = {};
    days.forEach(function (d) {
      races += d.races; wins += d.honmei_wins; top3 += d.honmei_top3; cost += d.cost; pay += d.payout; tickets += d.tickets; hits += d.ticket_hits;
      if (d.published_before_race) pre++;
      for (var k in d.by_kind) { var a = kinds[k] || (kinds[k] = { count: 0, hits: 0, payout: 0 }); a.count += d.by_kind[k].count; a.hits += d.by_kind[k].hits; a.payout += d.by_kind[k].payout; }
    });
    var tiles = document.getElementById("tiles");
    tile(tiles, "開催日", days.length + " 日", "うち発走前に公開 " + pre + " 日");
    tile(tiles, "◎ 勝率", pct(wins, races), wins + " 勝 / " + races + " レース");
    tile(tiles, "◎ 3 着以内", pct(top3, races), top3 + " / " + races + " レース");
    tile(tiles, "買い目 回収率", pct(pay, cost), tickets.toLocaleString() + " 点・的中 " + hits);
    if (days.length) document.getElementById("period").textContent = "期間: " + days[0].date + " 〜 " + days[days.length - 1].date + "（答え合わせが済んだ日）";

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
    Object.keys(kinds).sort(function (a, b) { return kinds[b].count - kinds[a].count; }).forEach(function (k) {
      var a = kinds[k], tr = h("tr");
      tr.appendChild(h("td", k)); tr.appendChild(h("td", a.count.toLocaleString(), "num")); tr.appendChild(h("td", String(a.hits), "num"));
      var r = a.count ? (a.payout / (a.count * 100)) * 100 : 0;
      tr.appendChild(h("td", pct(a.payout, a.count * 100), "num" + (r >= 100 ? " up" : "")));
      kb.appendChild(tr);
    });
    var all = h("tr"); all.appendChild(h("td", "全体")); all.appendChild(h("td", tickets.toLocaleString(), "num")); all.appendChild(h("td", String(hits), "num")); all.appendChild(h("td", pct(pay, cost), "num" + (pay >= cost && cost ? " up" : ""))); kb.appendChild(all);

    var db = document.querySelector("#days tbody");
    days.slice().reverse().forEach(function (d) {
      var tr = h("tr");
      tr.appendChild(h("td", d.date));
      var c = h("td"); c.appendChild(h("span", d.published_before_race ? "発走前" : "後から登録", "chip" + (d.published_before_race ? "" : " after"))); tr.appendChild(c);
      tr.appendChild(h("td", d.honmei_wins + " / " + d.races, "num"));
      tr.appendChild(h("td", d.cost ? pct(d.payout, d.cost) : "—", "num" + (d.cost && d.payout >= d.cost ? " up" : "")));
      var s = h("td"), a = h("a"); a.href = REPO + d.date + ".json"; a.appendChild(h("code", d.prediction_sha256)); s.appendChild(a); tr.appendChild(s);
      db.appendChild(tr);
    });
    if (data.pending.length) document.getElementById("pending").textContent = "答え合わせ待ち: " + data.pending.map(function (p) { return p.date; }).join("、") + "（予想は公開済み）";
  }

  fetch("data.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(render).catch(function () {
    document.getElementById("tiles").textContent = "成績データを読み込めませんでした。";
  });
})();
