(function () {
  const { rpc, store, esc, cfg } = window.FB;
  const $ = id => document.getElementById(id);
  const TOKEN = "fb_student_token", MODE = "fb_mode";
  const modeNow = () => store.get(MODE) === "exam" ? "exam" : "practice";
  const fmtD = s => s ? s.replace(/-/g, ".") + "." : "";
  let INFO = null, examImgs = [], KEY = null, keyQ = null;
  if (cfg.SCHOOL_LABEL) $("brand").innerHTML = "<b>" + esc(cfg.SCHOOL_LABEL) + "</b> 수행평가 피드백";

  let D = null;                 // 현재 학생 데이터 (서버 응답)
  const imgCache = {};          // page -> {url, w, h, el}
  let curPage = 1, selQ = null, selQuote = null;
  const PLACEHOLDER = '<div class="placeholder">답안지에서 테두리나 형광 표시를 누르면<br>그 부분의 피드백을 여기에서 볼 수 있어요.</div>';

  function showLogin(msg, neutral) {
    store.del(TOKEN);
    Object.values(imgCache).forEach(x => URL.revokeObjectURL(x.url));
    for (const k in imgCache) delete imgCache[k];
    examImgs.forEach(u => URL.revokeObjectURL(u)); examImgs = [];
    D = null; document.body.classList.remove("wide");
    $("viewFeedback").classList.add("hidden"); $("viewFeedback").innerHTML = "";
    $("topActions").classList.add("hidden"); $("viewLogin").classList.remove("hidden");
    $("loginMsg").textContent = msg || ""; $("loginMsg").className = neutral ? "msg" : "msg err";
    $("pw").value = "";
  }

  // ---------- 공통 ----------
  const mark = s => s === 1 ? ["○", "o"] : s === 0 ? ["×", "x"] : ["확인 중", "u"];
  const itemOf = q => ((D.scores && D.scores.items) || []).find(i => i.q === q);
  const areaOf = q => D.annotations.find(a => a.kind === "area" && a.q === q);
  const quotesOf = q => D.annotations.filter(a => a.kind === "quote" && a.q === q);
  const hasScans = () => D.scan_pages.length > 0;
  const toneOf = a => (a.tone === "fix" || a.tone === "improve") ? a.tone : "good";
  const TONE = { good: ["잘한 점", "rgba(70,140,255,.30)", "rgba(40,100,210,.9)"], fix: ["보완할 점", "rgba(255,85,85,.28)", "rgba(200,40,40,.9)"],
                 improve: ["개선할 점", "rgba(60,200,110,.30)", "rgba(25,140,70,.9)"] };

  function chips(qs) {
    qs = (qs || []).filter(Boolean);
    if (!qs.length) return "";
    return '<div class="chips">' + qs.map(q => hasScans() && areaOf(q)
      ? `<button type="button" class="chip link" data-goq="${esc(q)}">${esc(q)}번 답안 보기</button>`
      : `<span class="chip">${esc(q)}번</span>`).join("") + "</div>";
  }
  function list(items, withExample) {
    if (!items || !items.length) return '<p class="empty">해당 내용이 없어요.</p>';
    return '<ul class="pts">' + items.map(x => "<li>" + esc(x.point) + chips(x.questions) +
      (withExample && x.example ? '<div class="example"><b>이렇게 고쳐 써 볼 수 있어요</b>' + esc(x.example) + "</div>" : "") + "</li>").join("") + "</ul>";
  }
  function section(cls, icon, title, body, count) {
    return `<section class="card ${cls}"><div class="sec-h"><div class="ic" aria-hidden="true">${icon}</div><h2>${title}</h2>` +
      (count != null ? `<span class="cnt">${count}개</span>` : "") + "</div>" + body + "</section>";
  }

  // ---------- 탭 1: 피드백 ----------
  function viewFeedback() {
    return section("good", "✓", "잘한 점", list(D.strengths), (D.strengths || []).length) +
      section("warn", "!", "보완할 점", list(D.improvements), (D.improvements || []).length) +
      section("dir", "→", "개선 방향", list(D.directions, true), (D.directions || []).length) +
      section("sum", "✎", "종합 피드백", '<p class="summary-text">' + esc(D.summary) + "</p>");
  }

  // ---------- 탭 2: 문항별 정오표 ----------
  function viewGrades() {
    const S = D.scores, items = S.items || [];
    const rows = items.map(i => {
      const [m, c] = mark(i.score);
      const go = hasScans() && areaOf(i.q) ? '<span class="go">답안지에서 보기 ›</span>' : "";
      return `<div class="grow-row" data-goq="${esc(i.q)}" role="button" tabindex="0"><div class="qn">${esc(i.q)}</div>` +
        `<div class="mk ${c}" aria-label="${c === "o" ? "정답" : c === "x" ? "오답" : "확인 중"}">${m}</div><div class="fb">${esc(i.feedback)}${go}</div></div>`;
    }).join("");
    const n1 = items.filter(i => i.score === 1).length;
    return `<section class="card"><div class="gtop"><span class="big">${esc(S.total)}점</span><span class="muted">25점 만점 (기본점수 10점 + 문항 ${n1}/${items.length}개 정답)</span></div>` +
      (hasScans() ? '<p class="muted small">문항을 누르면 내 답안지의 해당 부분과 피드백을 함께 볼 수 있어요.</p>' : "") + rows + "</section>";
  }

  // ---------- 탭 3: 내 답안지 ----------
  function viewScans() {
    const pages = D.scan_pages.map(p => `<button type="button" class="pg" data-page="${p.page}" aria-pressed="${p.page === curPage}">${esc(p.label || p.page + "쪽")}</button>`).join("");
    return `<section class="card"><div class="pages">${pages}</div>
      <div class="legend"><span><i class="lg-good"></i>잘한 점</span><span><i class="lg-fix"></i>보완할 점</span><span><i class="lg-improve"></i>개선할 점</span><span class="muted">· 형광펜을 누르면 피드백이 보여요</span></div>
      <div class="scan-layout"><div><div class="sheetbox" id="sheet"><div class="loading">답안지를 불러오는 중…</div></div></div>
      <aside class="card detail" id="detail">${PLACEHOLDER}</aside></div></section>`;
  }

  async function getImage(page) {
    if (imgCache[page]) return imgCache[page];
    const r = await rpc("student_get_scan", { p_token: store.get(TOKEN), p_page: page });
    if (!r.ok) throw new Error(r.error);
    const bin = atob(r.data), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([u8], { type: r.mime }));
    const img = new Image(); img.src = url; await img.decode();
    return (imgCache[page] = { url, w: img.naturalWidth, h: img.naturalHeight, el: img });
  }

  function quoteNumbers(page) {        // 쪽 안에서 인용 표시 번호(1, 2, …)
    const m = {}; let n = 0;
    D.annotations.forEach((a, i) => { if (a.kind === "quote" && a.page === page) m[i] = ++n; });
    return m;
  }

  async function drawPage() {
    const box = $("sheet"); if (!box) return;
    document.querySelectorAll(".pg").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.page === curPage)));
    box.innerHTML = '<div class="loading">답안지를 불러오는 중…</div>';
    let im;
    try { im = await getImage(curPage); }
    catch (e) { if (e.auth) return showLogin(e.message); box.innerHTML = `<div class="loading">${esc(e.message)}</div>`; return; }
    box.innerHTML = "";
    const img = document.createElement("img"); img.src = im.url; img.alt = `내 답안지 ${curPage}쪽`; box.appendChild(img);
    const nums = quoteNumbers(curPage);
    D.annotations.forEach((a, i) => {
      if (a.page !== curPage) return;
      const [x0, y0, x1, y1] = a.box, el = document.createElement("div");
      // CSP(style-src 'self') 때문에 style 속성 대신 CSSOM으로 위치 지정
      el.style.left = (x0 * 100) + "%"; el.style.top = (y0 * 100) + "%";
      el.style.width = ((x1 - x0) * 100) + "%"; el.style.height = ((y1 - y0) * 100) + "%";
      el.dataset.q = a.q; el.tabIndex = 0; el.setAttribute("role", "button");
      if (a.kind === "area") {
        const [m, c] = mark(a.score);
        el.className = `ov area ${c}`; el.setAttribute("aria-label", `${a.q}번 ${m}`);
      } else {
        el.className = "ov quote " + toneOf(a); el.dataset.qi = i;
        el.setAttribute("aria-label", `${a.q}번 인용 ${nums[i]}`);
      }
      box.appendChild(el);
    });
    markSelected();
  }

  function markSelected() {
    document.querySelectorAll(".ov").forEach(o => o.classList.toggle("sel",
      selQuote != null ? +o.dataset.qi === selQuote : (!!selQ && o.classList.contains("area") && o.dataset.q === selQ)));
  }

  function cropUrl(page, b) {
    const im = imgCache[page]; if (!im) return null;
    const pad = 0.012, x0 = Math.max(0, b[0] - pad), y0 = Math.max(0, b[1] - pad), x1 = Math.min(1, b[2] + pad), y1 = Math.min(1, b[3] + pad);
    const sw = (x1 - x0) * im.w, sh = (y1 - y0) * im.h, scale = Math.min(2, 900 / sw);
    const c = document.createElement("canvas"); c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
    const g = c.getContext("2d"); g.drawImage(im.el, x0 * im.w, y0 * im.h, sw, sh, 0, 0, c.width, c.height);
    quotesOf(selQ).filter(a => a.page === page).forEach(a => {   // 확대 이미지 위에도 인용 위치 표시
      const id = D.annotations.indexOf(a);
      const rx = (a.box[0] - x0) / (x1 - x0) * c.width, ry = (a.box[1] - y0) / (y1 - y0) * c.height;
      const rw = (a.box[2] - a.box[0]) / (x1 - x0) * c.width, rh = (a.box[3] - a.box[1]) / (y1 - y0) * c.height;
      const T = TONE[toneOf(a)];
      g.globalCompositeOperation = "multiply"; g.fillStyle = T[1]; g.fillRect(rx, ry, rw, rh);
      if (id === selQuote) g.fillRect(rx, ry, rw, rh);   // 선택한 형광펜은 한 번 더 칠해 진하게
      g.globalCompositeOperation = "source-over";
    });
    return c.toDataURL("image/jpeg", 0.9);
  }

  function showDetail() {
    const el = $("detail"); if (!el || !selQ) return;
    const it = itemOf(selQ), area = areaOf(selQ), qs = quotesOf(selQ), nums = quoteNumbers(curPage);
    const [m, c] = mark(it ? it.score : (area || {}).score);
    const src = area && area.page === curPage ? cropUrl(curPage, area.box) : null;
    el.innerHTML = `<h3><span>${esc(selQ)}번</span><span class="mk ${c}">${m}</span></h3>` +
      (src ? `<img class="zoom" src="${src}" alt="${esc(selQ)}번 답안 확대">` : "") +
      (it && it.feedback ? `<p class="fbtext">${esc(it.feedback)}</p>` : "") +
      (qs.length ? '<ul class="qlist">' + qs.map(a => {
        const id = D.annotations.indexOf(a);
        return `<li class="${toneOf(a)}${id === selQuote ? " sel" : ""}" data-qi="${id}"><span class="qq"><span class="tag">${TONE[toneOf(a)][0]}</span><b>“${esc(a.quote)}”</b></span>${esc(a.note)}</li>`;
      }).join("") + "</ul>" : "");
    if (window.innerWidth < 900) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function select(q, quoteId) {
    selQ = q; selQuote = quoteId == null ? null : quoteId;
    const a = selQuote != null ? D.annotations[selQuote] : areaOf(q);
    if (a && a.page !== curPage) { curPage = a.page; await drawPage(); } else markSelected();
    showDetail();
  }

  async function goQuestion(q) {
    if (!hasScans() || !areaOf(q)) return;
    selQ = q; selQuote = null; curPage = areaOf(q).page;
    setTab("scan");
  }

  // ---------- 화면 구성 ----------
  function setTab(t) {
    document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    document.body.classList.toggle("wide", t === "scan");
    $("tabBody").innerHTML = t === "fb" ? viewFeedback() : t === "grades" ? viewGrades() : viewScans();
    if (t === "scan") drawPage().then(() => {
      if (!selQ) return;
      showDetail();
      const ov = document.querySelector(`.ov.area[data-q="${CSS.escape(selQ)}"]`);
      if (ov && window.innerWidth < 900) ov.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }

  function render() {
    $("btnPw").classList.toggle("hidden", !!D.preview);
    $("btnSwitch").textContent = "2차 수행평가 결과 보기";
    const hero = `<section class="card hero"><div class="who">${esc(D.name)}<small>${esc(D.student_id)}</small></div>` +
      `<div class="title">${esc(D.title || "")}</div>` +
      (D.preview ? `<span class="tag preview">교사 미리보기${D.is_public === false ? " · 학생에게 아직 비공개" : ""}</span>` : "") +
      (D.updated_at ? `<span class="tag">피드백 업데이트 ${esc(new Date(D.updated_at).toLocaleDateString("ko-KR"))}</span>` : "") + "</section>";
    if (!D.published) {
      $("viewFeedback").innerHTML = hero + '<section class="card notice"><div class="big" aria-hidden="true">📄</div>' +
        (D.closed ? "<p>지금은 사전연습문항 피드백 열람 기간이 아니에요.</p></section>"
          : "<p>확인할 수 있는 사전연습문항 피드백이 없어요.<br>사전연습문항을 제출하지 않았거나 아직 공개 전이에요.</p></section>");
      return;
    }
    const tabs = [];
    if (D.scores) tabs.push(["grades", "문항별 정오표"]);
    if (hasScans()) tabs.push(["scan", "내 답안지"]);
    tabs.push(["fb", "자세한 피드백"]);
    $("viewFeedback").innerHTML = hero +
      (tabs.length > 1 ? '<nav class="tabs" role="tablist">' + tabs.map(([k, l]) => `<button type="button" class="tab" role="tab" data-tab="${k}">${l}</button>`).join("") + "</nav>" : "") +
      '<div id="tabBody"></div>';
    curPage = (D.scan_pages[0] || {}).page || 1; selQ = null; selQuote = null;
    setTab(tabs[0][0]);   // 맨 왼쪽 탭(정오표)부터
  }

  $("viewFeedback").addEventListener("click", e => {
    const t = e.target.closest("[data-tab]"); if (t) return setTab(t.dataset.tab);
    const g = e.target.closest("[data-goq]"); if (g) return goQuestion(g.dataset.goq);
    const p = e.target.closest(".pg"); if (p) { curPage = +p.dataset.page; selQ = null; selQuote = null; drawPage(); $("detail").innerHTML = PLACEHOLDER; return; }
    const o = e.target.closest(".ov"); if (o) return select(o.dataset.q, o.dataset.qi != null ? +o.dataset.qi : null);
    const li = e.target.closest(".qlist li"); if (li) return select(selQ, +li.dataset.qi);
  });
  $("viewFeedback").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.matches(".ov,.grow-row")) { e.preventDefault(); e.target.click(); }
  });

  async function load() {
    const t = store.get(TOKEN);
    if (!t) return showLogin();
    if (modeNow() === "exam") return loadExam(t);
    try {
      D = await rpc("student_get_feedback", { p_token: t });
      D.scan_pages = D.scan_pages || []; D.annotations = D.annotations || [];
      $("viewLogin").classList.add("hidden"); $("topActions").classList.remove("hidden"); $("viewFeedback").classList.remove("hidden");
      render(); window.scrollTo(0, 0);
    } catch (e) { showLogin(e.message); }
  }


  // ---------- 2차 수행평가 결과 ----------
  function setMode(m) {
    store.set(MODE, m);
    document.querySelectorAll(".mode").forEach(b => b.setAttribute("aria-checked", String(b.dataset.mode === m)));
    $("loginForm").classList.remove("hidden");
    $("btnLogin").textContent = m === "exam" ? "2차 수행평가 결과 확인하기" : "사전연습문항 피드백 확인하기";
  }
  document.querySelectorAll(".mode").forEach(b => b.addEventListener("click", () => { setMode(b.dataset.mode); $("sid").focus(); }));
  if (store.get(MODE)) setMode(modeNow());
  rpc("exam_info", {}).then(i => { INFO = i; $("examPeriod").textContent = `열람 기간: ${fmtD(i.from)} ~ ${fmtD(i.to)}`; }).catch(() => { });

  function examHero(E) {
    return `<section class="card hero"><div class="who">${esc(E.name)}<small>${esc(E.student_id)}</small></div>` +
      `<div class="title">${esc((E.info && E.info.title) || "2차 수행평가")}</div>` +
      (E.preview ? '<span class="tag preview">교사 미리보기</span>' : "") + "</section>";
  }
  function qnaBox(E) {
    const i = E.info || INFO || {};
    return `<section class="card qna"><div class="qt">질의응답 안내</div><p>${esc(i.qna || "")}</p>` +
      `<p class="period">결과 열람 기간: ${esc(fmtD(i.from))} ~ ${esc(fmtD(i.to))}</p></section>`;
  }
  async function loadExam(t) {
    let E;
    try { E = await rpc("student_get_exam", { p_token: t }); } catch (e) { return showLogin(e.message); }
    $("viewLogin").classList.add("hidden"); $("topActions").classList.remove("hidden"); $("viewFeedback").classList.remove("hidden");
    $("btnPw").classList.toggle("hidden", !!E.preview);
    $("btnSwitch").textContent = "사전연습 피드백 보기";
    document.body.classList.remove("wide");
    const V = $("viewFeedback");
    if (!E.open) {
      V.innerHTML = examHero(E) + `<section class="card notice"><div class="big" aria-hidden="true">📅</div><p>지금은 2차 수행평가 결과 열람 기간이 아니에요.<br>열람 기간: ${esc(fmtD(E.info.from))} ~ ${esc(fmtD(E.info.to))}</p></section>` + qnaBox(E);
      return;
    }
    if (!E.has_result) {
      V.innerHTML = examHero(E) + '<section class="card notice"><div class="big" aria-hidden="true">⏳</div><p>아직 채점 결과가 등록되지 않았어요.<br>잠시 후 다시 확인해 주세요.</p></section>' + qnaBox(E);
      return;
    }
    KEY = E.key || null;
    V.innerHTML = examHero(E) +
      `<section class="card score"><div class="sc"><b>${esc(E.total)}</b>점 <span class="of">/ 25점</span></div>` +
      (E.exam_type ? `<span class="chip">${esc(E.exam_type)}형</span>` : "") + "</section>" + qnaBox(E) +
      `<section class="card"><div class="sec-h"><h2>채점된 내 답안지</h2><span class="cnt">${E.pages.length}쪽</span></div>` +
      (E.key ? '<p class="keyhint">답안지에서 문제나 답안 부분을 누르면 그 문항의 <b>채점 기준</b>과 <b>모범 답안</b>을 볼 수 있어요.</p>' : "") +
      `<div id="examPages" class="exam-pages"></div></section>`;
    window.scrollTo(0, 0);
    const box = $("examPages");
    for (const p of E.pages) {
      const fig = document.createElement("figure"); fig.className = "exam-page"; fig.innerHTML = `<div class="loading">${p}쪽 불러오는 중…</div>`;
      box.appendChild(fig);
      try {
        const r = await rpc("student_get_exam_scan", { p_token: t, p_page: p });
        if (!r.ok) { fig.innerHTML = `<div class="loading">${esc(r.error)}</div>`; continue; }
        const bin = atob(r.data), u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([u8], { type: r.mime })); examImgs.push(url);
        const img = new Image(); img.src = url; img.alt = `채점된 답안지 ${p}쪽`;
        fig.innerHTML = ""; const wrap = document.createElement("div"); wrap.className = "xwrap"; wrap.appendChild(img);
        if (KEY) KEY.regions.filter(g => g.page === p).forEach(g => {
          const b = document.createElement("button"); b.type = "button"; b.className = "xr"; b.dataset.q = g.q;
          b.setAttribute("aria-label", `${g.q}번 채점 기준과 모범 답안 보기`);
          b.style.left = g.box[0] * 100 + "%"; b.style.top = g.box[1] * 100 + "%";
          b.style.width = (g.box[2] - g.box[0]) * 100 + "%"; b.style.height = (g.box[3] - g.box[1]) * 100 + "%";
          b.addEventListener("click", () => openKey(g.q)); wrap.appendChild(b);
        });
        fig.appendChild(wrap);
        const cap = document.createElement("figcaption"); cap.textContent = `${p}쪽`; fig.appendChild(cap);
      } catch (e) { if (e.auth) return showLogin(e.message); fig.innerHTML = `<div class="loading">불러오지 못했어요.</div>`; }
    }
  }

  // ---------- 채점 기준·모범 답안 팝업 ----------
  function keyHtml(q) {
    const it = KEY.items[q]; if (!it) return "<p>이 문항의 자료가 없어요.</p>";
    const br = s => esc(s).replace(/\n/g, "<br>");
    let h = `<div class="kq">${esc(q)}</div><div class="kblk crit"><div class="kt">채점 기준</div><p>${br(it.c)}</p></div>` +
      `<div class="kblk ans"><div class="kt">모범 답안</div>`;
    if (it.table) {
      const T = it.table, row = (lab, arr, cls) => `<tr class="${cls || ""}"><th>${lab}</th>${arr.map(v => `<td>${esc(v)}</td>`).join("")}</tr>`;
      h += `<div class="ktable"><table>${row("고도(km)", T.h.map(v => v === 0 ? "0" : Number(v).toFixed(1)), "hd")}` +
        row("대기 기온(℃)", T.env, "env") + row("A 기온(℃)", T.t, "fill") + row("A 이슬점(℃)", T.td, "fill") + "</table></div>" +
        `<img class="kimg" src="${esc(KEY.graph)}" alt="공기덩어리 A의 기온을 0.2km 간격으로 점을 찍고 선으로 연결한 단열선도">`;
    } else h += `<p>${br(it.a)}</p>`;
    h += "</div>" + (it.note ? `<p class="knote">${br(it.note)}</p>` : "");
    return h;
  }
  function openKey(q) {
    if (!KEY) return; keyQ = q;
    $("keyBody").innerHTML = keyHtml(q);
    const i = KEY.order.indexOf(q);
    $("keyPrev").disabled = i <= 0; $("keyNext").disabled = i >= KEY.order.length - 1;
    $("keyModal").classList.remove("hidden"); $("keyClose").focus();
  }
  $("keyClose").addEventListener("click", () => $("keyModal").classList.add("hidden"));
  $("keyModal").addEventListener("click", e => { if (e.target.id === "keyModal") $("keyModal").classList.add("hidden"); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") $("keyModal").classList.add("hidden"); });
  $("keyPrev").addEventListener("click", () => { const i = KEY.order.indexOf(keyQ); if (i > 0) openKey(KEY.order[i - 1]); });
  $("keyNext").addEventListener("click", () => { const i = KEY.order.indexOf(keyQ); if (i < KEY.order.length - 1) openKey(KEY.order[i + 1]); });

  $("btnSwitch").addEventListener("click", () => {
    store.set(MODE, modeNow() === "exam" ? "practice" : "exam");
    examImgs.forEach(u => URL.revokeObjectURL(u)); examImgs = [];
    load();
  });

  $("loginForm").addEventListener("submit", async ev => {
    ev.preventDefault();
    if (!store.get(MODE)) { $("loginMsg").textContent = "확인할 내용을 먼저 골라 주세요."; return; }
    const btn = $("btnLogin"); btn.disabled = true; $("loginMsg").textContent = "";
    try {
      const r = await rpc("student_login", { p_student_id: $("sid").value.trim(), p_password: $("pw").value });
      if (!r.ok) { $("loginMsg").className = "msg err"; $("loginMsg").textContent = r.error; return; }
      store.set(TOKEN, r.token); $("pw").value = ""; await load();
    } catch (e) { $("loginMsg").className = "msg err"; $("loginMsg").textContent = e.message; }
    finally { btn.disabled = false; }
  });
  $("btnLogout").addEventListener("click", async () => {
    const t = store.get(TOKEN);
    try { if (t) await rpc("logout", { p_token: t }); } catch (e) { }
    showLogin("로그아웃했어요.", true);
  });

  const modal = $("pwModal");
  $("btnPw").addEventListener("click", () => { $("pwForm").reset(); $("pwMsg").textContent = ""; modal.classList.remove("hidden"); $("pwOld").focus(); });
  $("pwCancel").addEventListener("click", () => modal.classList.add("hidden"));
  $("pwForm").addEventListener("submit", async ev => {
    ev.preventDefault();
    const m = $("pwMsg"); m.className = "msg err";
    if ($("pwNew").value !== $("pwNew2").value) { m.textContent = "새 비밀번호가 서로 달라요."; return; }
    try {
      const r = await rpc("student_change_password", { p_token: store.get(TOKEN), p_old: $("pwOld").value, p_new: $("pwNew").value });
      if (!r.ok) { m.textContent = r.error; return; }
      m.className = "msg ok"; m.textContent = "비밀번호를 바꿨어요. 다음부터 새 비밀번호로 로그인하세요.";
      setTimeout(() => modal.classList.add("hidden"), 1400);
    } catch (e) { if (e.auth) { modal.classList.add("hidden"); showLogin(e.message); } else m.textContent = e.message; }
  });

  load();
})();
