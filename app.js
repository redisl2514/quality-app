import { db, photoKey } from "./db.js";
import { parseTemplate, parsePhotoBook, defaultLayout, MODEL_VER } from "./template.js";
import { buildWorkbook, buildIssueWorkbook, exportFileName } from "./export.js";

const APP_VERSION = "0.9.9";
const $app = document.getElementById("app");

const S = {
  model: null,        // 양식 분석 결과
  templateBuf: null,  // 양식 원본 (ArrayBuffer)
  templateName: "",
  rec: null,          // 현재 열린 점검 기록
  urls: [],           // 화면에 쓴 사진 ObjectURL (화면 바뀔 때 해제)
  equip: null,        // 앱 내장 '설비 Check 사진' 양식 { buf, model }
  issue: null,        // 앱 내장 '지적 사항' 양식 { buf, model } (model은 빈 껍데기: 표 구조는 export.js에 고정)
  sel: null,          // 사진 여러 장 삭제: 선택한 칸 id (Set), null이면 선택 모드 아님
};
// 기록 종류: kind 'equip' = 설비 Check 사진, 'issue' = 지적 사항, 없으면 포장 출하 Check List
const KIND = {
  "": { name: "포장 출하 Check List", list: "list", new: "new", tab: "check" },
  equip: { name: "설비 Check 사진", list: "elist", new: "enew", tab: "photo" },
  issue: { name: "지적 사항", list: "ilist", new: "inew", tab: "issue" },
};
const K = (rec) => KIND[rec?.kind || ""];
const isEquip = (rec) => rec?.kind === "equip";
const isIssue = (rec) => rec?.kind === "issue";
const bookOf = (kind) => (kind ? S[kind] : S.model && { model: S.model });
const M = (rec) => bookOf(rec?.kind || "")?.model;
const listHash = (rec) => `#/p/${rec.projectId}/${K(rec).list}`;

// ---------- 유틸 ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const objUrl = (blob) => { const u = URL.createObjectURL(blob); S.urls.push(u); return u; };
const releaseUrls = () => { S.urls.forEach((u) => URL.revokeObjectURL(u)); S.urls = []; };

const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  sheet: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11l2 2 4-4M9 17h6"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>',
};

function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add("hide"), 2200);
  setTimeout(() => t.remove(), 2600);
}

function busy(msg) {
  let b = document.getElementById("busy");
  if (!msg) { b?.remove(); return; }
  if (!b) {
    b = document.createElement("div");
    b.id = "busy";
    b.innerHTML = '<div class="busy-box"><div class="spinner"></div><p></p></div>';
    document.body.appendChild(b);
  }
  b.querySelector("p").textContent = msg;
}

function sheet(html) {
  closeSheet();
  const o = document.createElement("div");
  o.className = "sheet-overlay";
  o.innerHTML = `<div class="sheet" role="dialog">${html}</div>`;
  o.addEventListener("click", (e) => { if (e.target === o) closeSheet(); });
  document.body.appendChild(o);
  return o;
}
function closeSheet() { document.querySelectorAll(".sheet-overlay").forEach((o) => o.remove()); }

// 앱 안 알림·확인·입력 창 (브라우저 alert/confirm/prompt는 위에 사이트 주소가 붙어서 대신 씀).
// 열려 있는 시트 위에 겹쳐 띄우므로 취소하면 아래 시트가 그대로 남음
function dialog(msg, { input = false, cancel = "취소", value = "" } = {}) {
  return new Promise((resolve) => {
    const [head, ...rest] = msg.split("\n");
    const o = document.createElement("div");
    o.className = "sheet-overlay";
    o.innerHTML = `<form class="sheet" role="dialog">
      <div class="sheet-head"><strong>${esc(head)}</strong>${rest.length ? `<small>${rest.map(esc).join("<br>")}</small>` : ""}</div>
      ${input ? `<label class="field caption-field"><input name="v" value="${esc(value)}" autocomplete="off" enterkeyhint="done"></label>` : ""}
      <div class="sheet-actions"><button class="btn primary" type="submit">확인</button>
      ${cancel ? `<button type="button" class="btn ghost" data-dlg-cancel>${cancel}</button>` : ""}</div></form>`;
    const f = o.querySelector("form");
    const done = (v) => { o.remove(); resolve(v); };
    f.addEventListener("submit", (e) => { e.preventDefault(); done(input ? f.v.value.trim() : true); });
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest("[data-dlg-cancel]")) done(input ? "" : false); });
    document.body.appendChild(o);
    (f.v || f.querySelector("[type=submit]")).focus();
  });
}
// 기간 달력: 첫 번째 누름 = 시작, 두 번째 = 종료. 확인하면 [시작, 종료], 취소하면 null
function pickRange(title, start = "", end = "", single = false) { // single: 하루만 고름
  return new Promise((resolve) => {
    const pad = (n) => String(n).padStart(2, "0");
    let s = start, e = end, [y, m] = (start || today()).split("-").map(Number);
    const o = document.createElement("div");
    o.className = "sheet-overlay";
    const draw = () => {
      const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
      const cells = Array(first).fill("<span></span>");
      for (let d = 1; d <= days; d++) {
        const iso = `${y}-${pad(m)}-${pad(d)}`;
        const cls = [iso === s || iso === e ? "on" : s && e && iso > s && iso < e ? "in" : "", iso === today() ? "now" : ""].join(" ");
        cells.push(`<button type="button" class="${cls}" data-d="${iso}">${d}</button>`);
      }
      o.innerHTML = `<div class="sheet" role="dialog">
        <div class="sheet-head"><strong>${esc(title)}</strong><small>${s ? fmtRange(s, e || s) : single ? "날짜를 누르세요" : "시작일을 누르세요"}${s && !e && !single ? " · 종료일을 누르세요" : ""}</small></div>
        <div class="cal-head"><button type="button" class="icon-btn" data-m="-1" aria-label="이전 달">${I.back}</button>
          <strong>${y}.${pad(m)}</strong><button type="button" class="icon-btn cal-next" data-m="1" aria-label="다음 달">${I.back}</button></div>
        <div class="cal">${[..."일월화수목금토"].map((w) => `<b>${w}</b>`).join("")}${cells.join("")}</div>
        <div class="sheet-actions"><button type="button" class="btn primary" data-ok ${s ? "" : "disabled"}>확인</button>
        <button type="button" class="btn ghost" data-cancel>취소</button></div></div>`;
    };
    const done = (v) => { o.remove(); resolve(v); };
    o.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (ev.target === o || b?.hasAttribute("data-cancel")) return done(null);
      if (!b) return;
      if (b.hasAttribute("data-ok")) return done([s, e || s]); // 하루만 고르면 시작=종료
      if (b.dataset.m) { m += +b.dataset.m; if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; } }
      else if (b.dataset.d) { const d = b.dataset.d; if (single || !s || e || d < s) { s = d; e = ""; } else e = d; }
      draw();
    });
    draw();
    document.body.appendChild(o);
  });
}
// 진척 항목 순서: 시작일 → 종료일 순, 기간이 없는 항목은 맨 아래
const byDate = (a, b) => (a.start || "9").localeCompare(b.start || "9") || (a.end || "").localeCompare(b.end || "");
console.assert(JSON.stringify([{ start: "" }, { start: "2026-12-14" }, { start: "2026-12-10" }].sort(byDate).map((t) => t.start)) === '["2026-12-10","2026-12-14",""]');
// 2026.12.07 ~ 15 처럼 같은 달이면 일만, 같은 해면 월.일만 표시
function fmtRange(s, e) {
  const a = s.replaceAll("-", "."), b = e.replaceAll("-", ".");
  if (!e || s === e) return a;
  return `${a} ~ ${b.slice(s.slice(0, 7) === e.slice(0, 7) ? 8 : s.slice(0, 4) === e.slice(0, 4) ? 5 : 0)}`;
}
console.assert(fmtRange("2026-12-07", "2026-12-15") === "2026.12.07 ~ 15" && fmtRange("2026-12-07", "2027-01-05") === "2026.12.07 ~ 2027.01.05" && fmtRange("2026-11-07", "2026-12-05") === "2026.11.07 ~ 12.05");
const ask = (title, value) => dialog(title, { input: true, value });
const confirmBox = (msg) => dialog(msg);
const alertBox = (msg) => dialog(msg, { cancel: "" });

// ---------- 저장 ----------
let saveTimer;
function saveSoon() {
  if (!S.rec) return;
  S.rec.updatedAt = Date.now();
  clearTimeout(saveTimer);
  const rec = S.rec;
  saveTimer = setTimeout(() => db.put("records", rec).catch((e) => toast("저장 실패: " + e.message)), 250);
}
function flushSave() {
  if (saveTimer && S.rec) { clearTimeout(saveTimer); saveTimer = null; return db.put("records", S.rec); }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });

// ---------- 양식 ----------
async function loadTemplate() {
  let t = await db.get("meta", "template");
  if (t && t.v !== MODEL_VER) {
    // 앱이 업데이트되어 분석 방식이 바뀐 경우 저장된 양식을 다시 분석
    t.model = await parseTemplate(t.buf.slice(0));
    t.v = MODEL_VER;
    await db.put("meta", t, "template");
  }
  if (!t) t = await loadDefaultTemplate();
  if (t) { S.model = t.model; S.templateBuf = t.buf; S.templateName = t.name; }
}
async function loadDefaultTemplate() {
  try {
    const res = await fetch("template.xlsx", { cache: "no-cache" });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const t = { name: "기본 양식 (template.xlsx)", buf, model: await parseTemplate(buf.slice(0)), v: MODEL_VER };
    await db.put("meta", t, "template");
    return t;
  } catch { return null; }
}
async function loadEquip() {
  try {
    const res = await fetch("equip-photo.xlsx");
    if (!res.ok) return;
    const buf = await res.arrayBuffer();
    S.equip = { buf, model: await parsePhotoBook(buf.slice(0)) };
  } catch (e) { console.error(e); }
}
async function loadIssue() {
  try {
    const res = await fetch("issue.xlsx");
    if (res.ok) S.issue = { buf: await res.arrayBuffer(), model: { checklist: { items: [] }, photoSheets: [] } };
  } catch (e) { console.error(e); }
}
async function importTemplate(file) {
  busy("양식 분석 중...");
  try {
    const buf = await file.arrayBuffer();
    const model = await parseTemplate(buf.slice(0));
    const t = { name: file.name, buf, model, v: MODEL_VER };
    await db.put("meta", t, "template");
    S.model = model; S.templateBuf = buf; S.templateName = file.name;
    toast(`양식을 불러왔습니다 (항목 ${model.checklist.items.length}개)`);
  } catch (e) {
    busy();
    await alertBox("양식을 읽지 못했습니다.\n" + e.message); // 닫을 때까지 기다림 (이후 화면 이동이 창을 닫지 않게)
  } finally { busy(); }
}

// ---------- 집계 ----------
function stats(rec) {
  const items = M(rec)?.checklist.items || [];
  let c1 = 0, c2 = 0, ng = 0;
  for (const it of items) {
    const a = rec.answers[it.row] || {};
    if (a.c1) c1++;
    if (a.c2) c2++;
    if (a.c1 === "NG" || a.c2 === "NG") ng++;
  }
  return { total: items.length, c1, c2, ng };
}
// 점검 기록의 사진 시트 목록 [{id, base: 양식 시트 이름, name: 표시·엑셀 이름}]
// 예전 기록(photoSheet 1개)은 id를 양식 시트 이름으로 두어 기존 사진·배치를 그대로 씀
function sheetsOf(rec) {
  if (!rec.sheets) {
    const ps = M(rec)?.photoSheets.find((p) => p.name === rec.photoSheet) || M(rec)?.photoSheets[0];
    rec.sheets = ps ? [{ id: rec.photoSheet || ps.name, base: ps.name, name: ps.title }] : [];
  }
  return rec.sheets;
}
const curSheet = (rec) => sheetsOf(rec).find((s) => s.id === S.sheetId) || sheetsOf(rec)[0];
const photoSheetOf = (rec, sh = curSheet(rec)) => sh && M(rec)?.photoSheets.find((p) => p.name === sh.base);
const slotCount = (ps) => ps.sections.reduce((n, s) => n + s.slots.length, 0);
async function photoCount(rec) {
  let n = 0, total = 0;
  for (const sh of sheetsOf(rec)) {
    if (!photoSheetOf(rec, sh)) continue;
    const keys = await db.keysPrefix("photos", `${rec.id}|${sh.id}|`);
    const ids = new Set(layoutOf(rec, sh).sections.flatMap((s) => s.slots.map((x) => x.id)));
    n += keys.filter((k) => ids.has(k.split("|")[2])).length;
    total += ids.size;
  }
  return { n, total };
}

// ---------- 프로젝트 ----------
// 프로젝트 목록은 meta 'projects'에 배열로 저장, 점검 기록은 projectId로 연결
async function getProjects() {
  let ps = await db.get("meta", "projects");
  if (!ps) {
    ps = [];
    const old = await db.all("records");
    if (old.length) { // 프로젝트 기능 이전에 만든 기록은 '기존 점검' 프로젝트로 묶음
      const p = { id: uid(), name: "기존 점검", createdAt: Date.now() };
      ps.push(p);
      for (const r of old) { r.projectId = p.id; await db.put("records", r); }
    }
    await db.put("meta", ps, "projects");
  }
  return ps;
}
async function projectOf(pid) {
  const p = (await getProjects()).find((x) => x.id === pid);
  if (!p) { toast("프로젝트를 찾을 수 없습니다"); location.replace("#/"); }
  return p;
}
const projectRecs = async (pid) => (await db.all("records")).filter((r) => r.projectId === pid);

// ---------- 라우팅 ----------
async function route() {
  closeSheet();
  S.sel = null;
  await flushSave();
  releaseUrls();
  const parts = location.hash.replace(/^#\/?/, "").split("/");
  window.scrollTo(0, 0);
  document.body.classList.toggle("on-main", !parts[0]);
  if (!parts[0]) return renderMain();
  if (parts[0] === "settings") return renderSettings();
  if (parts[0] === "p" && parts[1] && !parts[2]) return renderProject(parts[1]); // 업무 메뉴는 양식 없이도 보여줌
  if (parts[0] === "r" && parts[1]) return renderRecord(parts[1], parts[2] || "check");
  const kind = Object.keys(KIND).find((k) => [KIND[k].list, KIND[k].new].includes(parts[2])) ?? "";
  if (!bookOf(kind)) return renderNoTemplate();
  if (parts[0] === "p" && parts[1]) {
    if (parts[2] === KIND[kind].list) return renderHome(parts[1], kind);
    if (parts[2] === KIND[kind].new) return renderNew(parts[1], kind);
    return renderProject(parts[1]);
  }
  location.replace("#/");
}

// ---------- 화면: 메인 ----------
async function renderMain() {
  const projects = await getProjects().catch(() => []);
  const recs = (await db.all("records").catch(() => [])).sort((a, b) => b.updatedAt - a.updatedAt);
  const done = projects.filter((p) => p.status === "완료").length;
  const doing = projects.length - done;
  const d = new Date();
  const dateStr = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${"일월화수목금토"[d.getDay()]})`;
  const recent = recs.slice(0, 2);

  $app.innerHTML = `
    <main class="main-home">
      <section class="hero">
        <div class="hero-bg" aria-hidden="true"><i></i><i></i><i></i></div>
        <img class="logo" src="icons/logo.png" alt="V-ONE Tech.">
        <div class="team-badge"><span></span>품질팀<span></span></div>
        <p class="today">${dateStr}</p>
      </section>

      <section class="stat-row">
        <div class="stat"><b>${doing}</b><span>진행중</span></div>
        <div class="stat"><b>${done}</b><span>완료</span></div>
      </section>

      <div class="main-h-row"><h3 class="main-h">프로젝트</h3>
        <button class="btn primary sm" data-action="addproj">${I.plus}<span>새 프로젝트</span></button></div>
      <nav class="menu">
        ${projects.map((p) => {
          const pr = recs.filter((r) => r.projectId === p.id);
          const pd = pr.filter((r) => r.status !== "완료").length;
          return `
        <a class="menu-card" href="#/p/${p.id}">
          <span class="menu-icon">${I.clipboard}</span>
          <span class="menu-text"><strong>${esc(p.name)}</strong><small>${p.status === "완료" ? "완료" : "진행중"} · 점검 ${pr.length}건${pd ? ` (진행중 ${pd}건)` : ""}</small></span>
          <button class="icon-btn" data-action="delproj" data-pid="${p.id}" aria-label="프로젝트 삭제">${I.trash}</button>
          <span class="menu-arrow">${I.chevron}</span>
        </a>`;
        }).join("") || `
        <div class="menu-card soon">
          <span class="menu-icon">${I.plus}</span>
          <span class="menu-text"><strong>프로젝트가 없습니다</strong><small>위의 '새 프로젝트' 버튼으로 추가하세요</small></span>
        </div>`}
      </nav>

      ${recent.length ? `
      <h3 class="main-h">최근 점검</h3>
      <div class="recent">${recent.map((r) => {
        const s = M(r) && !r.kind ? stats(r) : null;
        const pn = projects.find((p) => p.id === r.projectId)?.name;
        return `
        <a class="recent-item" href="#/r/${r.id}/check">
          <span class="dot ${r.status === "완료" ? "done" : ""}"></span>
          <span class="recent-text"><strong>${esc((pn ? pn + "_" : "") + (r.info.equipment || "(장비명 없음)"))}</strong>
            <small>${esc(r.info.date)}${s ? ` · 1차 ${s.c1}/${s.total}` : ""}${s?.ng ? ` · <em>NG ${s.ng}</em>` : ""}</small></span>
          <span class="menu-arrow">${I.chevron}</span>
        </a>`;
      }).join("")}</div>` : ""}

      <footer class="main-foot">V-ONE Tech. Quality Team · v${APP_VERSION}</footer>
    </main>`;
}

// ---------- 화면: 양식 없음 ----------
function renderNoTemplate() {
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="#/" aria-label="메인">${I.back}</a>
      <div class="title">포장 출하 점검</div>
    </header>
    <main class="pad empty">
      <div class="empty-icon">${I.sheet}</div>
      <h2>양식 파일이 필요합니다</h2>
      <p>점검 항목과 사진 칸을 만들 엑셀 양식(.xlsx)을 선택해 주세요.</p>
      <label class="btn primary">양식 파일 선택<input type="file" data-change="template" hidden></label>
    </main>`;
}

// ---------- 화면: 프로젝트 (업무 메뉴) ----------
const SCHEDULE = [["mid", "중간검수", 1], ["final", "최종검수", 1], ["ship", "출하(공장)"], ["etd", "ETD"], ["eta", "ETA"]]; // 1 = 기간(시작~끝, 끝은 {키}End)
// 진척률: 오늘이 기간의 며칠째인지 (시작일 전 0%, 종료일부터 100%)
function taskPct(t) {
  if (!t.start || !t.end || t.end < t.start) return null;
  const d = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
  return Math.round(Math.min(1, Math.max(0, d(t.start, today()) / d(t.start, t.end) || (today() >= t.end ? 1 : 0))) * 100);
}
console.assert(taskPct({ start: "2000-01-01", end: "2000-01-11" }) === 100 && taskPct({ start: "2999-01-01", end: "2999-01-02" }) === 0 && taskPct({ start: "2000-01-01" }) === null);
async function renderProject(pid) {
  const p = await projectOf(pid);
  if (!p) return;
  const open = (await projectRecs(pid)).filter((r) => r.status !== "완료");
  const n = (kind) => open.filter((r) => (r.kind || "") === kind).length;
  const fold = localStorage.planFold === "1", sfold = localStorage.schedFold === "1"; // 카드 접힘 (모든 프로젝트 공통)
  const doing = n(""), edoing = n("equip"), idoing = n("issue");
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="#/" aria-label="메인">${I.back}</a>
      <div class="title">${esc(p.name)}<small>업무 선택</small></div>
      <a class="icon-btn" href="#/settings" aria-label="설정">${I.gear}</a>
    </header>
    <main class="pad">
      <nav class="menu">
        <a class="menu-card" href="#/p/${pid}/list">
          <span class="menu-icon">${I.clipboard}</span>
          <span class="menu-text">
            <strong>포장 출하 Check List</strong>
            <small>체크리스트 · 사진 첨부 · 엑셀 내보내기</small>
          </span>
          ${doing ? `<span class="menu-badge">${doing}</span>` : ""}
          <span class="menu-arrow">${I.chevron}</span>
        </a>
        <a class="menu-card" href="#/p/${pid}/elist">
          <span class="menu-icon">${I.camera}</span>
          <span class="menu-text">
            <strong>설비 Check 사진</strong>
            <small>사진 촬영 · 엑셀 내보내기</small>
          </span>
          ${edoing ? `<span class="menu-badge">${edoing}</span>` : ""}
          <span class="menu-arrow">${I.chevron}</span>
        </a>
        <a class="menu-card" href="#/p/${pid}/ilist">
          <span class="menu-icon">${I.alert}</span>
          <span class="menu-text">
            <strong>지적 사항</strong>
            <small>항목 · 사진 · 문제점 · 개선방안 · 조치사진</small>
          </span>
          ${idoing ? `<span class="menu-badge">${idoing}</span>` : ""}
          <span class="menu-arrow">${I.chevron}</span>
        </a>
      </nav>
      <div class="card form" style="margin-top:16px">
        <div class="row-between"><span>프로젝트 일정</span>
          <span class="task-pct">${sfold ? "" : `<button type="button" class="btn sm" data-action="editsched" data-pid="${pid}">${S.schedEdit === pid ? "완료" : "수정"}</button>`}
          <button type="button" class="icon-btn fold-btn${sfold ? "" : " up"}" data-action="foldplan" data-key="schedFold" data-pid="${pid}" aria-expanded="${!sfold}" aria-label="${sfold ? "보여주기" : "줄이기"}">${I.chevron}</button></span></div>
        ${sfold ? "" : SCHEDULE.map(([k, label, range]) => { const v = p.dates?.[k] ? fmtRange(p.dates[k], range ? p.dates[k + "End"] || p.dates[k] : "") : ""; return `<div class="field"><span>${label}</span>
          ${S.schedEdit === pid ? `<button type="button" class="btn block range-btn" data-action="pickrange" data-pid="${pid}" data-sk="${k}">${v || (range ? "기간 선택" : "날짜 선택")}</button>`
            : `<div>${v || '<span class="muted">미정</span>'}</div>`}</div>`; }).join("")}
      </div>
      <div class="card form" style="margin-top:16px">
        <div class="row-between"><span>프로젝트 Master Plan<small class="muted plan-sub">오늘 ${today().replaceAll("-", ".")}${fold ? ` · ${p.tasks?.length || 0}개 항목` : ""}</small></span>
          <span class="task-pct">${p.tasks?.length && !fold ? `<button type="button" class="btn sm" data-action="edittasks" data-pid="${pid}">${S.taskEdit === pid ? "완료" : "수정"}</button>` : ""}
          <button type="button" class="icon-btn fold-btn${fold ? "" : " up"}" data-action="foldplan" data-key="planFold" data-pid="${pid}" aria-expanded="${!fold}" aria-label="${fold ? "보여주기" : "줄이기"}">${I.chevron}</button></span></div>
        ${fold ? "" : `${[...(p.tasks || [])].sort(byDate).map((t) => { const pct = taskPct(t); return `<div class="field">
          <div class="row-between"><span>${esc(t.name)}</span>
            <span class="task-pct"><b>${pct === null ? "기간 입력" : pct + "%"}</b>${S.taskEdit === pid ? `<button class="icon-btn" data-action="renametask" data-pid="${pid}" data-tid="${t.id}" aria-label="${esc(t.name)} 이름 수정">${I.edit}</button><button class="icon-btn" data-action="deltask" data-pid="${pid}" data-tid="${t.id}" aria-label="${esc(t.name)} 삭제">${I.trash}</button>` : ""}</span></div>
          ${S.taskEdit === pid ? `<button type="button" class="btn block range-btn" data-action="pickrange" data-pid="${pid}" data-tid="${t.id}">${t.start ? fmtRange(t.start, t.end) : "기간 선택"}</button>`
            : `<div class="muted">${t.start ? fmtRange(t.start, t.end) : "기간 없음"}</div>`}
          <div class="bar"><i style="width:${pct || 0}%"></i></div></div>`; }).join("")}
        <button type="button" class="btn block dashed" data-action="addtask" data-pid="${pid}">${I.plus}<span>진척 항목 추가</span></button>`}
      </div>
      <div class="card form" style="margin-top:16px">
        <div class="row-between"><span>프로젝트 상태</span><span class="chip ${p.status === "완료" ? "done" : ""}">${p.status === "완료" ? "완료" : "진행중"}</span></div>
        <button class="btn block" data-action="projstatus" data-pid="${pid}">${p.status === "완료" ? "진행중으로 되돌리기" : "프로젝트 완료"}</button>
        <button class="btn block ghost" data-action="renameproj" data-pid="${pid}">프로젝트 이름 변경</button>
      </div>
    </main>`;
}

// ---------- 화면: 목록 ----------
async function renderHome(pid, kind) {
  const p = await projectOf(pid);
  if (!p) return;
  const recs = (await projectRecs(pid)).filter((r) => (r.kind || "") === kind).sort((a, b) => b.updatedAt - a.updatedAt);
  const rows = await Promise.all(recs.map(async (r) => ({ r, s: stats(r), p: await photoCount(r) })));
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="#/p/${pid}" aria-label="뒤로">${I.back}</a>
      <div class="title">${KIND[kind].name}<small>${esc(p.name)}</small></div>
      <a class="icon-btn" href="#/settings" aria-label="설정">${I.gear}</a>
    </header>
    <main class="pad list">
      ${rows.length ? rows.map(({ r, s, p }) => `
        <a class="card rec" href="#/r/${r.id}/check">
          <div class="rec-top">
            <strong>${esc(r.info.equipment || "(장비명 없음)")}</strong>
            <span class="chip ${r.status === "완료" ? "done" : ""}">${esc(r.status)}</span>
          </div>
          <div class="muted">${esc(r.info.date)}${r.info.inspector ? " · " + esc(r.info.inspector) : ""}</div>
          ${isIssue(r) ? `<div class="rec-stats"><span>지적 ${r.issues?.length || 0}건</span><span>개선방안 ${(r.issues || []).filter((x) => x.fix).length}건</span></div>` : `
          <div class="bar"><i style="width:${s.total ? (s.c1 / s.total) * 100 : p.total ? (p.n / p.total) * 100 : 0}%"></i></div>
          <div class="rec-stats">
            ${s.total ? `<span>1차 ${s.c1}/${s.total}</span><span>2차 ${s.c2}/${s.total}</span>` : ""}<span>사진 ${p.n}/${p.total}</span>
            ${s.ng ? `<span class="ng-badge">NG ${s.ng}</span>` : ""}
          </div>`}
        </a>`).join("") : `
        <div class="empty">
          <div class="empty-icon">${I.sheet}</div>
          <h2>아직 점검 기록이 없습니다</h2>
          <p>아래 <b>새 점검</b> 버튼으로 시작하세요.</p>
        </div>`}
    </main>
    <a class="fab" href="#/p/${pid}/${KIND[kind].new}">${I.plus}<span>새 점검</span></a>`;
}

// ---------- 화면: 새 점검 ----------
function infoFields(info, kind) {
  const issue = kind === "issue";
  return `
    <label class="field"><span>${issue ? "공장 / 장비명" : "장비명"} <em>*</em></span>
      <input name="equipment" data-info="equipment" value="${esc(info.equipment)}" placeholder="예: AOI 검사기 3호기" autocomplete="off"></label>
    ${issue ? `
    <label class="field"><span>장비 Maker</span>
      <input name="maker" data-info="maker" value="${esc(info.maker)}" autocomplete="off"></label>
    <label class="field"><span>Maker 담당자</span>
      <input name="makerPerson" data-info="makerPerson" value="${esc(info.makerPerson)}" autocomplete="off"></label>` : ""}
    <label class="field"><span>${issue ? "V-ONE Tech 담당부서 / Eng'r" : "담당자"}</span>
      <input name="inspector" data-info="inspector" value="${esc(info.inspector)}" autocomplete="off"></label>
    <label class="field"><span>${issue ? "심사일자" : "일자"}</span>
      <input type="date" name="date" data-info="date" value="${esc(info.date)}"></label>`;
}

async function renderNew(pid, kind) {
  if (!(await projectOf(pid))) return;
  const model = bookOf(kind).model;
  const inspector = (await db.get("meta", "lastInspector")) || "";
  const draft = { equipment: "", inspector, date: today() };
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="#/p/${pid}/${KIND[kind].list}" aria-label="뒤로">${I.back}</a>
      <div class="title">새 점검<small>${KIND[kind].name}</small></div>
    </header>
    <main class="pad">
      <form class="card form" id="newForm">
        ${infoFields(draft, kind)}
        ${kind === "issue" ? "" : `<p class="muted small">사진 시트는 기본 1장(${esc(model.photoSheets[0]?.title || "")})으로 시작합니다. 점검 화면의 정보 탭에서 추가·삭제·이름 변경할 수 있습니다.</p>`}
        <button class="btn primary block" type="submit">점검 시작</button>
      </form>
    </main>`;
  document.getElementById("newForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const equipment = (f.get("equipment") || "").trim();
    if (!equipment) { toast("장비명을 입력해 주세요"); e.target.equipment.focus(); return; }
    const ps = model.photoSheets[0];
    const rec = {
      id: uid(), projectId: pid, ...(kind && { kind }), createdAt: Date.now(), updatedAt: Date.now(), status: "진행중",
      sheets: ps ? [{ id: uid(), base: ps.name, name: ps.title }] : [],
      info: { equipment, inspector: (f.get("inspector") || "").trim(), date: f.get("date") || today(),
        ...(kind === "issue" && { maker: (f.get("maker") || "").trim(), makerPerson: (f.get("makerPerson") || "").trim() }) },
      answers: {}, ...(kind === "issue" && { issues: [] }),
    };
    await db.put("records", rec);
    await db.put("meta", rec.info.inspector, "lastInspector");
    location.hash = `#/r/${rec.id}/${KIND[kind].tab}`;
  });
}

// ---------- 화면: 점검 기록 ----------
async function renderRecord(id, tab) {
  const rec = S.rec?.id === id ? S.rec : await db.get("records", id);
  if (!rec) { toast("기록을 찾을 수 없습니다"); location.hash = "#/"; return; }
  if (!M(rec)) return renderNoTemplate();
  if (S.rec?.id !== id) S.sheetId = null;
  S.rec = rec;
  const tabs = isIssue(rec) ? [["issue", "지적 사항"], ["info", "정보"]]
    : [["check", "체크리스트"], ["photo", "사진"], ["info", "정보"]].filter(([k]) => !(isEquip(rec) && k === "check"));
  if (!tabs.some(([k]) => k === tab)) tab = K(rec).tab; // 설비 사진은 체크리스트 없음, 지적 사항은 자기 탭만
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="${listHash(rec)}" aria-label="목록">${I.back}</a>
      <div class="title">${esc(rec.info.equipment || "(장비명 없음)")}<small>${esc(rec.info.date)}${rec.info.inspector ? " · " + esc(rec.info.inspector) : ""}</small></div>
      <button class="btn primary sm" data-action="export">${I.download}<span>엑셀</span></button>
    </header>
    <div class="summary" id="summary"></div>
    <nav class="tabs">${tabs.map(([k, t]) => `<a href="#/r/${id}/${k}" class="${k === tab ? "on" : ""}" data-tab="${k}">${t}</a>`).join("")}</nav>
    <main class="pad" id="tab"></main>`;
  if (tab === "photo") await renderPhotos();
  else if (tab === "issue") await renderIssues();
  else if (tab === "info") renderInfo();
  else renderChecks();
  await refreshSummary();
}

async function refreshSummary() {
  const el = document.getElementById("summary");
  if (!el || !S.rec) return;
  if (isIssue(S.rec)) {
    const is = S.rec.issues || [];
    el.innerHTML = `<span>지적 <b>${is.length}</b>건</span><span>개선방안 <b>${is.filter((x) => x.fix).length}</b>/${is.length}</span>`;
    return;
  }
  const s = stats(S.rec), p = await photoCount(S.rec);
  el.innerHTML = `
    ${s.total ? `<span>1차 <b>${s.c1}</b>/${s.total}</span><span>2차 <b>${s.c2}</b>/${s.total}</span>` : ""}
    <span>사진 <b>${p.n}</b>/${p.total}</span>${s.ng ? `<span class="ng-badge">NG ${s.ng}</span>` : ""}`;
  document.querySelectorAll("[data-gcount]").forEach((g) => {
    const items = S.model.checklist.items.filter((it) => it.category === g.dataset.gcount);
    const done = items.filter((it) => S.rec.answers[it.row]?.c1).length;
    g.textContent = `${done}/${items.length}`;
  });
}

function itemTextHtml(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const [first, ...rest] = lines;
  return `<p>${esc(first)}</p>${rest.length ? `<ul>${rest.map((l) => `<li>${esc(l.replace(/^-\s*/, ""))}</li>`).join("")}</ul>` : ""}`;
}

function renderChecks() {
  const items = S.model.checklist.items;
  const groups = [];
  items.forEach((it, i) => {
    let g = groups.find((x) => x.name === it.category);
    if (!g) groups.push((g = { name: it.category, items: [] }));
    g.items.push({ ...it, no: i + 1 });
  });
  const seg = (row, k, v) => ["OK", "NG"].map((x) =>
    `<button type="button" class="${x.toLowerCase()} ${v === x ? "on" : ""}" data-action="set" data-row="${row}" data-k="${k}" data-v="${x}">${x}</button>`).join("");

  document.getElementById("tab").innerHTML = groups.map((g) => `
    <section class="group">
      <div class="group-head"><h2>${esc(g.name)}</h2><span class="count" data-gcount="${esc(g.name)}"></span></div>
      <div class="bulk">
        <button type="button" data-action="bulk" data-cat="${esc(g.name)}" data-k="c1">1차 모두 OK</button>
        <button type="button" data-action="bulk" data-cat="${esc(g.name)}" data-k="c2">2차 모두 OK</button>
      </div>
      ${g.items.map((it) => {
        const a = S.rec.answers[it.row] || {};
        const hasNg = a.c1 === "NG" || a.c2 === "NG";
        return `
        <article class="card item ${hasNg ? "has-ng" : ""}" data-item="${it.row}">
          <div class="item-text"><span class="no">${it.no}</span><div>${itemTextHtml(it.text)}</div></div>
          <div class="checks">
            <div class="check"><span>1차</span><div class="seg">${seg(it.row, "c1", a.c1)}</div></div>
            <div class="check"><span>2차</span><div class="seg">${seg(it.row, "c2", a.c2)}</div></div>
          </div>
          <details class="memo" ${a.action || a.note || hasNg ? "open" : ""}>
            <summary>조치/특이사항 · 비고${a.action || a.note ? " <i class='dot'></i>" : ""}</summary>
            <label>조치/특이사항<textarea rows="2" data-row="${it.row}" data-k="action">${esc(a.action)}</textarea></label>
            <label>비고<input data-row="${it.row}" data-k="note" value="${esc(a.note)}"></label>
          </details>
        </article>`;
      }).join("")}
    </section>`).join("");
}

function setAnswer(row, k, v) {
  const a = (S.rec.answers[row] ||= {});
  if (v) a[k] = v; else delete a[k];
  if (!Object.keys(a).length) delete S.rec.answers[row];
  saveSoon();
}

function updateItemDom(row) {
  const el = document.querySelector(`[data-item="${row}"]`);
  if (!el) return;
  const a = S.rec.answers[row] || {};
  el.querySelectorAll("[data-action=set]").forEach((b) => b.classList.toggle("on", a[b.dataset.k] === b.dataset.v));
  const hasNg = a.c1 === "NG" || a.c2 === "NG";
  el.classList.toggle("has-ng", hasNg);
  if (hasNg) el.querySelector("details").open = true;
}

// ---------- 지적 사항 탭 ----------
// rec.issues = [{id, item, symptom, cause, fix}] → 엑셀 1행씩 (사진·조치사진은 photos 저장소에)
const IKINDS = [["photo", "사진"], ["fix", "조치사진"]];
const issueKey = (recId, iid, k) => photoKey(recId, "issue", `${iid}-${k}`);
const findIssue = (iid) => (S.rec.issues ||= []).find((x) => x.id === iid);
const issueThumb = (photo, label) => `<div class="slot-img" style="aspect-ratio:1">${photo ? `<img src="${objUrl(photo.thumb || photo.blob)}" alt="">` : `<span class="muted small">${label}</span>`}</div>`;

async function renderIssues(keepScroll) {
  const y = window.scrollY;
  const list = (S.rec.issues ||= []);
  const cards = await Promise.all(list.map(async (it, i) => {
    const [a, b] = await Promise.all(IKINDS.map(([k]) => db.get("photos", issueKey(S.rec.id, it.id, k))));
    return `
    <button type="button" class="card issue-card" data-action="issue" data-iid="${esc(it.id)}">
      <div class="issue-top"><span class="no">${i + 1}</span><strong data-iv="${esc(it.id)}-item">${esc(it.item || "(항목 없음)")}</strong></div>
      <div class="issue-body">
        ${issueThumb(a, "사진")}
        <div class="issue-text">
          <small>현상</small><p data-iv="${esc(it.id)}-symptom">${esc(it.symptom || "-")}</p>
          <small>개선방안</small><p data-iv="${esc(it.id)}-fix">${esc(it.fix || "-")}</p>
        </div>
        ${issueThumb(b, "조치사진")}
      </div>
    </button>`;
  }));
  document.getElementById("tab").innerHTML = `
    <p class="hint">행을 눌러 항목·사진·문제점(현상, 원인)·개선방안·조치사진을 입력하세요. 엑셀 지적사항 표에 한 행씩 들어갑니다.</p>
    ${cards.join("") || `<div class="empty"><p>아직 지적 사항이 없습니다.</p></div>`}
    <button type="button" class="btn block dashed" data-action="addissue">${I.plus}<span>지적 사항 추가</span></button>`;
  if (keepScroll) window.scrollTo(0, y);
}

async function openIssue(iid) {
  const it = findIssue(iid);
  if (!it) return;
  const no = S.rec.issues.indexOf(it) + 1;
  const photos = await Promise.all(IKINDS.map(([k]) => db.get("photos", issueKey(S.rec.id, iid, k))));
  const txt = (f, label, rows) => `<label class="field"><span>${label}</span>
      ${rows ? `<textarea rows="${rows}" data-issue="${esc(iid)}" data-f="${f}">${esc(it[f])}</textarea>`
        : `<input data-issue="${esc(iid)}" data-f="${f}" value="${esc(it[f])}" autocomplete="off" enterkeyhint="done">`}</label>`;
  const pic = ([k, label], photo) => `<div class="field"><span>${label}</span>
      ${photo ? `<div class="preview" style="aspect-ratio:1"><img src="${objUrl(photo.blob)}" alt=""></div>` : ""}
      <div class="issue-pic-btns">
        <label class="btn ${photo ? "" : "primary"}">${I.camera}<span>${photo ? "다시 촬영" : "촬영"}</span>
          <input type="file" accept="image/*" capture="environment" data-change="iphoto" data-iid="${esc(iid)}" data-ik="${k}" hidden></label>
        <label class="btn">${I.image}<span>갤러리</span>
          <input type="file" accept="image/*" data-change="iphoto" data-iid="${esc(iid)}" data-ik="${k}" hidden></label>
        ${photo ? `<button type="button" class="btn danger" data-action="delipic" data-iid="${esc(iid)}" data-ik="${k}" aria-label="${label} 삭제">${I.trash}</button>` : ""}
      </div></div>`;
  sheet(`
    <div class="sheet-head"><strong>지적 사항 ${no}</strong><small>엑셀 ${10 + no}행 · 사진은 칸 크기에 맞게 가운데 기준으로 잘려 들어갑니다</small></div>
    <div class="form issue-form">
      ${txt("item", "항목")}
      ${pic(IKINDS[0], photos[0])}
      ${txt("symptom", "문제점 - 현상", 2)}
      ${txt("cause", "문제점 - 원인", 2)}
      ${txt("fix", "개선방안", 3)}
      ${pic(IKINDS[1], photos[1])}
    </div>
    <div class="sheet-actions" style="margin-top:12px">
      <button class="btn primary" data-action="close">완료</button>
      <button class="btn danger" data-action="delissue" data-iid="${esc(iid)}">${I.trash}<span>이 지적 사항 삭제</span></button>
    </div>`);
}

async function saveIssuePhoto(iid, k, file) {
  busy("사진 저장 중...");
  try {
    const full = await resizeImage(file, 1600, 0.85);
    const thumb = await resizeImage(full.blob, 480, 0.75);
    await db.put("photos", { blob: full.blob, thumb: thumb.blob, w: full.w, h: full.h, ts: Date.now() }, issueKey(S.rec.id, iid, k));
    S.rec.updatedAt = Date.now();
    await db.put("records", S.rec);
    await renderIssues(true);
    await openIssue(iid);
    toast("사진을 저장했습니다");
  } catch (e) {
    alertBox("사진을 저장하지 못했습니다.\n" + e.message);
  } finally { busy(); }
}

// ---------- 사진 탭 ----------
// 점검 기록별 사진 배치 (구역 제목·칸 제목·칸 추가/삭제). 처음 열 때 양식 기본값으로 만듦
function layoutOf(rec, sh = curSheet(rec)) {
  const ps = photoSheetOf(rec, sh);
  if (!ps) return null;
  rec.layouts ||= {};
  return (rec.layouts[sh.id] ||= defaultLayout(ps, rec.captions?.[sh.id]));
}
function findSlot(slotId) {
  for (const sec of layoutOf(S.rec).sections) {
    const i = sec.slots.findIndex((s) => s.id === slotId);
    if (i >= 0) return { sec, slot: sec.slots[i], index: i };
  }
  return {};
}
const findSec = (secId) => layoutOf(S.rec).sections.find((s) => s.id === secId);
// 양식에 원래 있던 칸이면 원래 제목, 새로 추가한 칸이면 null
function origLabel(slotId) {
  for (const sec of photoSheetOf(S.rec).sections) {
    const s = sec.slots.find((x) => x.id === slotId);
    if (s) return s.label;
  }
  return null;
}

async function renderPhotos(keepScroll) {
  const y = window.scrollY;
  const tabEl = document.getElementById("tab");
  const ps = photoSheetOf(S.rec);
  if (!ps) { tabEl.innerHTML = `<div class="empty"><p>이 양식에는 사진 시트가 없습니다.</p></div>`; return; }
  const layout = layoutOf(S.rec);
  const all = layout.sections.flatMap((s) => s.slots);
  const cur = curSheet(S.rec);
  const photos = await Promise.all(all.map((s) => db.get("photos", photoKey(S.rec.id, cur.id, s.id))));
  const byId = Object.fromEntries(all.map((s, i) => [s.id, photos[i]]));
  const shs = sheetsOf(S.rec);
  tabEl.innerHTML = `
    ${shs.length > 1 ? `<div class="sheet-tabs">${shs.map((sh) => `
      <button type="button" class="${sh.id === cur.id ? "on" : ""}" data-action="picksheet" data-sid="${esc(sh.id)}">${esc(sh.name)}</button>`).join("")}
    </div>` : ""}
    <p class="hint">칸을 눌러 촬영하거나 갤러리에서 고르세요. 구역 제목 옆 <b>편집</b>으로 제목 수정·구역 삭제, <b>+ 사진 칸 추가</b>로 칸을 늘릴 수 있습니다. 엑셀에도 같은 배치로 들어갑니다.</p>
    ${!S.sel ?`<button type="button" class="btn ghost block small-btn" data-action="selmode">${I.trash}<span>사진 여러 장 선택해서 삭제</span></button>` : ""}
    ${layout.sections.map((sec) => `
    <section class="group" data-secid="${esc(sec.id)}">
      <div class="group-head">
        <h2 data-sectitle-view="${esc(sec.id)}">${esc(sec.title)}</h2>
        <button type="button" class="link-btn" data-action="secedit" data-sec="${esc(sec.id)}">${I.edit}<span>편집</span></button>
      </div>
      <div class="grid">
        ${sec.slots.map((s) => slotHtml(s, byId[s.id])).join("")}
        <button type="button" class="slot add" data-action="addslot" data-sec="${esc(sec.id)}">
          <div class="slot-img" style="aspect-ratio:${ps.ratio}">${I.plus}</div>
          <span class="slot-label">사진 칸 추가</span>
        </button>
      </div>
    </section>`).join("")}
    <button type="button" class="btn block dashed" data-action="addsec">${I.plus}<span>구역 추가</span></button>
    <button type="button" class="btn ghost block small-btn" data-action="resetlayout">사진 배치를 양식 기본값으로 되돌리기</button>
    ${S.sel ? `<div class="sel-bar"><span>삭제할 사진을 누르세요<br><b id="selCount">${S.sel.size}</b>장 선택</span>
      <div class="sel-actions">
        <button type="button" class="btn danger sm" data-action="seldel">${I.trash}<span>사진만 삭제</span></button>
        <button type="button" class="btn danger sm" data-action="seldel" data-mode="slot">${I.trash}<span>칸까지 삭제</span></button>
        <button type="button" class="btn sm" data-action="selcancel">취소</button></div></div>` : ""}`;
  if (keepScroll) window.scrollTo(0, y);
}

function slotLabelHtml(s) {
  const orig = origLabel(s.id);
  const tag = orig == null ? ' <i class="edited">추가</i>' : s.label !== orig ? ' <i class="edited">수정됨</i>' : "";
  return `${esc(s.label)}${tag}`;
}

function slotHtml(s, photo) {
  return `
    <button type="button" class="slot ${photo ? "filled" : ""} ${S.sel?.has(s.id) ? "picked" : ""}" data-action="slot" data-slot="${esc(s.id)}">
      <div class="slot-img" style="aspect-ratio:${photoSheetOf(S.rec).ratio}">${photo ? `<img src="${objUrl(photo.thumb || photo.blob)}" alt="">` : I.camera}</div>
      <span class="slot-label">${slotLabelHtml(s)}</span>
    </button>`;
}

async function openSlot(slotId) {
  const ps = photoSheetOf(S.rec);
  const { sec, slot } = findSlot(slotId);
  if (!slot) return;
  const orig = origLabel(slotId);
  const key = photoKey(S.rec.id, curSheet(S.rec).id, slotId);
  const photo = await db.get("photos", key);
  const o = sheet(`
    <div class="sheet-head"><strong>${esc(sec.title)}</strong><small>${orig == null ? "새로 추가한 칸" : "원래 제목: " + esc(orig)}</small></div>
    <label class="field caption-field"><span>사진 설명 (엑셀 칸 제목)</span>
      <input data-caption="${esc(slot.id)}" value="${esc(slot.label)}" placeholder="${esc(orig || "사진 설명")}" autocomplete="off" enterkeyhint="done"></label>
    ${photo ? `
    <button type="button" class="preview" data-action="togglefit" style="aspect-ratio:${ps.ratio}">
      <img src="${objUrl(photo.blob)}" alt=""></button>
    <p class="muted small preview-hint">엑셀에 들어가는 영역입니다. 누르면 원본 전체를 봅니다.</p>` : ""}
    <div class="sheet-actions">
      <label class="btn primary">${I.camera}<span>${photo ? "다시 촬영" : "카메라로 촬영"}</span>
        <input type="file" accept="image/*" capture="environment" data-change="photo" hidden></label>
      <label class="btn">${I.image}<span>${photo ? "갤러리에서 교체" : "갤러리에서 선택"}</span>
        <input type="file" accept="image/*" data-change="photo" hidden></label>
      ${photo ? `<button class="btn danger" data-action="delphoto">${I.trash}<span>사진만 삭제</span></button>` : ""}
      <button class="btn danger" data-action="delslot">${I.trash}<span>이 칸 삭제 (엑셀에서도 제거)</span></button>
      <button class="btn ghost" data-action="close">닫기</button>
    </div>`);
  o.dataset.key = key;
  o.dataset.slot = slotId;
}

function openSection(secId) {
  const sec = findSec(secId);
  const o = sheet(`
    <div class="sheet-head"><strong>구역 편집</strong><small>사진 ${sec.slots.length}칸</small></div>
    <label class="field caption-field"><span>구역 제목 (엑셀 구역 제목)</span>
      <input data-sectitle="${esc(sec.id)}" value="${esc(sec.title)}" autocomplete="off" enterkeyhint="done"></label>
    <div class="sheet-actions">
      <button class="btn" data-action="addslot" data-sec="${esc(sec.id)}">${I.plus}<span>이 구역에 사진 칸 추가</span></button>
      <button class="btn danger" data-action="delsec" data-sec="${esc(sec.id)}">${I.trash}<span>구역 삭제 (안의 사진 칸 모두 제거)</span></button>
      <button class="btn ghost" data-action="close">닫기</button>
    </div>`);
  o.dataset.sec = secId;
}

async function deletePhotos(slotIds) {
  const sid = curSheet(S.rec).id;
  for (const id of slotIds) await db.del("photos", photoKey(S.rec.id, sid, id));
}

async function resizeImage(file, max, quality) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
  return { blob, w: c.width, h: c.height };
}

async function savePhoto(key, slotId, file) {
  busy("사진 저장 중...");
  try {
    const full = await resizeImage(file, 1600, 0.85);
    const thumb = await resizeImage(full.blob, 480, 0.75);
    await db.put("photos", { blob: full.blob, thumb: thumb.blob, w: full.w, h: full.h, ts: Date.now() }, key);
    S.rec.updatedAt = Date.now();
    await db.put("records", S.rec);
    closeSheet();
    const btn = document.querySelector(`[data-slot="${CSS.escape(slotId)}"]`);
    if (btn) btn.outerHTML = slotHtml(findSlot(slotId).slot, await db.get("photos", key));
    await refreshSummary();
    toast("사진을 저장했습니다");
  } catch (e) {
    alertBox("사진을 저장하지 못했습니다.\n" + e.message);
  } finally { busy(); }
}

// ---------- 정보 탭 ----------
function renderInfo() {
  const r = S.rec;
  document.getElementById("tab").innerHTML = `
    <div class="card form">${infoFields(r.info, r.kind)}</div>
    ${M(r).photoSheets.length ? `
    <div class="card form">
      <h3>사진 시트</h3>
      ${sheetsOf(r).map((sh) => {
        const ps = photoSheetOf(r, sh);
        return `
      <div class="sheet-item">
        <label class="field"><span>${esc(ps?.title || "")} 양식 · 사진 ${ps ? slotCount(ps) : 0}칸</span>
          <input data-sheetname="${esc(sh.id)}" value="${esc(sh.name)}" autocomplete="off" enterkeyhint="done"></label>
        <button type="button" class="icon-btn" data-action="delsheet" data-sid="${esc(sh.id)}" aria-label="사진 시트 삭제">${I.trash}</button>
      </div>`;
      }).join("")}
      <button type="button" class="btn block dashed" data-action="addsheet">${I.plus}<span>사진 시트 추가</span></button>
      <p class="muted small">이름을 바꾸면 엑셀 시트 이름도 바뀝니다. 예: 1호기 → 사진유첨(1호기)</p>
    </div>` : ""}
    <div class="card form">
      <div class="row-between"><span>상태</span><span class="chip ${r.status === "완료" ? "done" : ""}">${esc(r.status)}</span></div>
      <button class="btn block" data-action="status">${r.status === "완료" ? "진행중으로 되돌리기" : "완료로 표시"}</button>
      ${r.exportedAt ? `<p class="muted small">마지막 엑셀 내보내기: ${new Date(r.exportedAt).toLocaleString("ko-KR")}</p>` : ""}
    </div>
    <button class="btn danger block" data-action="delrec">${I.trash}<span>이 점검 기록 삭제</span></button>`;
}

// ---------- 엑셀 내보내기 ----------
async function doExport() {
  await flushSave();
  const rec = S.rec;
  sheetsOf(rec); // 예전 기록이면 사진 시트 목록을 먼저 만듦 (아래 exportedAt 저장 때 함께 저장)
  busy("엑셀 만드는 중...");
  try {
    const progress = (p) => busy(`사진 넣는 중... ${Math.round(p * 100)}%`);
    const buf = isIssue(rec)
      ? await buildIssueWorkbook(S.issue.buf.slice(0), rec, async (iid, k) => (await db.get("photos", issueKey(rec.id, iid, k)))?.blob, progress)
      : await buildWorkbook(
        (isEquip(rec) ? S.equip.buf : S.templateBuf).slice(0), M(rec), rec,
        async (sheetName, slotId) => (await db.get("photos", photoKey(rec.id, sheetName, slotId)))?.blob,
        progress,
      );
    const name = exportFileName(rec);
    const file = new File([buf], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    rec.exportedAt = Date.now();
    await db.put("records", rec);
    busy();
    const o = sheet(`
      <div class="sheet-head"><strong>엑셀 파일이 준비됐습니다</strong><small>${esc(name)} · ${(file.size / 1024 / 1024).toFixed(1)}MB</small></div>
      <div class="sheet-actions">
        <button class="btn primary" data-action="download">${I.download}<span>휴대폰에 저장 (다운로드)</span></button>
        <button class="btn ghost" data-action="close">닫기</button>
      </div>`);
    o._file = file;
  } catch (e) {
    busy();
    console.error(e);
    alertBox("엑셀 파일을 만들지 못했습니다.\n" + e.message);
  }
}

function downloadFile(file) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
}

// ---------- 설정 ----------
async function renderSettings() {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const m = S.model;
  $app.innerHTML = `
    <header class="topbar">
      <a class="icon-btn" href="#/" aria-label="메인">${I.back}</a>
      <div class="title">설정</div>
    </header>
    <main class="pad">
      <section class="card form">
        <h3>엑셀 양식</h3>
        ${m ? `
          <div class="kv"><span>파일</span><b>${esc(S.templateName)}</b></div>
          <div class="kv"><span>체크리스트</span><b>${esc(m.checklist.sheet)} · ${m.checklist.items.length}개 항목</b></div>
          ${m.photoSheets.map((p) => `<div class="kv"><span>사진 시트</span><b>${esc(p.title)} · ${p.sections.length}구역 ${slotCount(p)}칸</b></div>`).join("")}
        ` : `<p class="muted">불러온 양식이 없습니다.</p>`}
        <label class="btn block">양식 파일 바꾸기<input type="file" data-change="template" hidden></label>
        <button class="btn ghost block" data-action="resettemplate">기본 양식으로 되돌리기</button>
        <p class="muted small">양식을 바꾸면 기존 기록은 같은 행/칸 위치 기준으로 연결됩니다. 구조가 다른 양식이면 새로 점검을 만드세요.</p>
      </section>
      <section class="card form">
        <h3>저장 공간</h3>
        <div class="kv"><span>사용량</span><b>${est ? (est.usage / 1024 / 1024).toFixed(1) + "MB" : "알 수 없음"}</b></div>
        <div class="kv"><span>자동 삭제 방지</span><b>${persisted ? "설정됨" : "미설정"}</b></div>
        <p class="muted small">모든 기록과 사진은 이 휴대폰의 브라우저 안에만 저장됩니다. 브라우저의 '사이트 데이터 삭제'를 하면 함께 지워지니, 끝난 점검은 엑셀로 내보내 보관하세요.</p>
      </section>
      <p class="muted small center">버전 ${APP_VERSION}</p>
    </main>`;
}

// ---------- 이벤트 ----------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-action]");
  if (!t) return;
  const act = t.dataset.action;
  if (act === "set") {
    const row = t.dataset.row, k = t.dataset.k;
    const cur = S.rec.answers[row]?.[k];
    setAnswer(row, k, cur === t.dataset.v ? null : t.dataset.v);
    updateItemDom(row);
    refreshSummary();
  } else if (act === "bulk") {
    const k = t.dataset.k;
    let n = 0;
    for (const it of S.model.checklist.items.filter((x) => x.category === t.dataset.cat)) {
      if (!S.rec.answers[it.row]?.[k]) { setAnswer(it.row, k, "OK"); updateItemDom(it.row); n++; }
    }
    refreshSummary();
    toast(n ? `${n}개 항목을 OK로 표시했습니다` : "비어 있는 항목이 없습니다");
  } else if (act === "slot") {
    if (!S.sel) return openSlot(t.dataset.slot);
    if (!t.classList.contains("filled")) return; // 사진 없는 칸은 선택 대상 아님
    const id = t.dataset.slot;
    S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
    t.classList.toggle("picked", S.sel.has(id));
    document.getElementById("selCount").textContent = S.sel.size;
  } else if (act === "selmode") {
    S.sel = new Set();
    await renderPhotos(true);
  } else if (act === "selcancel") {
    S.sel = null;
    await renderPhotos(true);
  } else if (act === "seldel") {
    if (!S.sel.size) return toast("삭제할 사진을 선택하세요");
    const slots = t.dataset.mode === "slot"; // 칸까지 삭제 = 엑셀에서도 제거
    const n = S.sel.size;
    if (!await confirmBox(slots
      ? `선택한 ${n}칸을 삭제할까요?\n엑셀에서도 이 칸들이 빠지고, 들어 있던 사진도 지워집니다.`
      : `선택한 사진 ${n}장을 삭제할까요?\n사진 칸은 그대로 남습니다.`)) return;
    await deletePhotos([...S.sel]);
    if (slots) {
      for (const sec of layoutOf(S.rec).sections) sec.slots = sec.slots.filter((s) => !S.sel.has(s.id));
      saveSoon();
    }
    S.sel = null;
    await renderPhotos(true);
    refreshSummary();
    toast(slots ? `${n}칸을 삭제했습니다` : `사진 ${n}장을 삭제했습니다`);
  } else if (act === "delphoto") {
    const o = t.closest(".sheet-overlay");
    if (!await confirmBox("이 사진을 삭제할까요?")) return;
    await db.del("photos", o.dataset.key);
    const slotId = o.dataset.slot;
    closeSheet();
    const btn = document.querySelector(`[data-slot="${CSS.escape(slotId)}"]`);
    if (btn) btn.outerHTML = slotHtml(findSlot(slotId).slot, null);
    refreshSummary();
  } else if (act === "delslot") {
    const o = t.closest(".sheet-overlay");
    const { sec, slot, index } = findSlot(o.dataset.slot);
    if (!await confirmBox(`'${slot.label}' 칸을 삭제할까요?\n엑셀에서도 이 칸이 빠지고, 들어 있던 사진도 지워집니다.`)) return;
    sec.slots.splice(index, 1);
    await deletePhotos([slot.id]);
    saveSoon();
    closeSheet();
    await renderPhotos(true);
    refreshSummary();
    toast("칸을 삭제했습니다");
  } else if (act === "secedit") {
    openSection(t.dataset.sec);
  } else if (act === "addslot") {
    const sec = findSec(t.dataset.sec);
    // 양식 칸 제목이 숫자(1, 2, 3)이면 추가 칸도 숫자로 이어 붙임
    const num = sec.slots.length && sec.slots.every((s) => /^\d+$/.test(s.label));
    const slot = { id: "n" + uid(), label: num ? String(sec.slots.length + 1) : `사진 ${sec.slots.length + 1}` };
    sec.slots.push(slot);
    saveSoon();
    closeSheet();
    await renderPhotos(true);
    refreshSummary();
    document.querySelector(`[data-slot="${CSS.escape(slot.id)}"]`)?.scrollIntoView({ block: "center" });
    openSlot(slot.id);
  } else if (act === "delsec") {
    const layout = layoutOf(S.rec);
    const i = layout.sections.findIndex((s) => s.id === t.dataset.sec);
    const sec = layout.sections[i];
    if (!await confirmBox(`'${sec.title}' 구역을 삭제할까요?\n안의 사진 칸 ${sec.slots.length}개와 사진이 모두 지워지고, 엑셀에서도 빠집니다.`)) return;
    layout.sections.splice(i, 1);
    await deletePhotos(sec.slots.map((s) => s.id));
    saveSoon();
    closeSheet();
    await renderPhotos(true);
    refreshSummary();
    toast("구역을 삭제했습니다");
  } else if (act === "addsec") {
    const title = await ask("새 구역 제목을 입력하세요");
    if (!title) return;
    const layout = layoutOf(S.rec);
    const band = Math.max(0, ...layout.sections.map((s) => s.band)) + 1000; // 새 줄에 배치
    const sec = { id: "s" + uid(), title, band, slots: [{ id: "n" + uid(), label: "사진 1" }] };
    layout.sections.push(sec);
    saveSoon();
    await renderPhotos(true);
    refreshSummary();
    document.querySelector(`[data-secid="${CSS.escape(sec.id)}"]`)?.scrollIntoView({ block: "start" });
    toast("구역을 추가했습니다");
  } else if (act === "resetlayout") {
    if (!await confirmBox("사진 배치를 양식 기본값으로 되돌릴까요?\n바꾼 제목은 원래대로 돌아가고, 추가한 칸의 사진은 지워집니다.")) return;
    const ps = photoSheetOf(S.rec), sid = curSheet(S.rec).id;
    const keep = new Set(ps.sections.flatMap((s) => s.slots.map((x) => x.id)));
    const added = layoutOf(S.rec).sections.flatMap((s) => s.slots.map((x) => x.id)).filter((id) => !keep.has(id));
    await deletePhotos(added);
    delete S.rec.layouts[sid];
    if (S.rec.captions) delete S.rec.captions[sid];
    saveSoon();
    await renderPhotos();
    refreshSummary();
    toast("기본 배치로 되돌렸습니다");
  } else if (act === "close") {
    closeSheet();
  } else if (act === "issue") {
    openIssue(t.dataset.iid);
  } else if (act === "addissue") {
    const it = { id: uid(), item: "", symptom: "", cause: "", fix: "" };
    (S.rec.issues ||= []).push(it);
    saveSoon();
    await renderIssues(true);
    refreshSummary();
    openIssue(it.id);
  } else if (act === "delissue") {
    const it = findIssue(t.dataset.iid);
    if (!await confirmBox(`'${it.item || "(항목 없음)"}' 지적 사항을 삭제할까요?\n사진과 조치사진도 함께 지워집니다.`)) return;
    S.rec.issues.splice(S.rec.issues.indexOf(it), 1);
    for (const [k] of IKINDS) await db.del("photos", issueKey(S.rec.id, it.id, k));
    saveSoon();
    closeSheet();
    await renderIssues(true);
    refreshSummary();
    toast("삭제했습니다");
  } else if (act === "delipic") {
    if (!await confirmBox("이 사진을 삭제할까요?")) return;
    await db.del("photos", issueKey(S.rec.id, t.dataset.iid, t.dataset.ik));
    await renderIssues(true);
    openIssue(t.dataset.iid);
  } else if (act === "togglefit") {
    const full = t.classList.toggle("full");
    t.nextElementSibling.textContent = full ? "원본 전체 보기입니다. 누르면 엑셀에 들어가는 영역으로 돌아갑니다." : "엑셀에 들어가는 영역입니다. 누르면 원본 전체를 봅니다.";
  } else if (act === "export") {
    doExport();
  } else if (act === "download") {
    downloadFile(t.closest(".sheet-overlay")._file);
    toast("다운로드 폴더에 저장됩니다");
  } else if (act === "status") {
    S.rec.status = S.rec.status === "완료" ? "진행중" : "완료";
    saveSoon();
    renderInfo();
  } else if (act === "delrec") {
    if (!await confirmBox(`'${S.rec.info.equipment}' 점검 기록과 사진을 모두 삭제할까요?\n되돌릴 수 없습니다.`)) return;
    clearTimeout(saveTimer); saveTimer = null;
    await db.del("records", S.rec.id);
    await db.delPrefix("photos", `${S.rec.id}|`);
    location.hash = listHash(S.rec);
    S.rec = null;
    toast("삭제했습니다");
  } else if (act === "addproj") {
    const name = await ask("새 프로젝트 이름을 입력하세요");
    if (!name) return;
    const ps = await getProjects();
    ps.push({ id: uid(), name, createdAt: Date.now() });
    await db.put("meta", ps, "projects");
    renderMain();
  } else if (act === "picksheet") {
    S.sheetId = t.dataset.sid;
    S.sel = null;
    await renderPhotos();
  } else if (act === "addsheet" || act === "addsheetof") {
    const types = M(S.rec).photoSheets;
    if (act === "addsheet" && types.length > 1) {
      // 양식에 사진 시트가 여러 종류면 어떤 양식으로 추가할지 고름
      sheet(`<div class="sheet-head"><strong>사진 시트 추가</strong><small>어떤 양식으로 추가할까요?</small></div>
        <div class="sheet-actions">${types.map((p) => `
          <button class="btn" data-action="addsheetof" data-base="${esc(p.name)}">${esc(p.title)} · 사진 ${slotCount(p)}칸</button>`).join("")}
          <button class="btn ghost" data-action="close">닫기</button></div>`);
      return;
    }
    const ps = types.find((p) => p.name === t.dataset.base) || types[0];
    const names = new Set(sheetsOf(S.rec).map((s) => s.name));
    let name = ps.title;
    for (let k = 2; names.has(name); k++) name = `${ps.title} ${k}`;
    sheetsOf(S.rec).push({ id: uid(), base: ps.name, name });
    saveSoon();
    closeSheet();
    renderInfo();
    refreshSummary();
    toast(`'${name}' 사진 시트를 추가했습니다`);
  } else if (act === "delsheet") {
    const shs = sheetsOf(S.rec);
    if (shs.length <= 1) { toast("사진 시트는 최소 1장이 필요합니다"); return; }
    const sh = shs.find((s) => s.id === t.dataset.sid);
    if (!await confirmBox(`'${sh.name}' 사진 시트를 삭제할까요?\n안의 사진이 모두 지워지고 엑셀에서도 빠집니다.`)) return;
    shs.splice(shs.indexOf(sh), 1);
    await db.delPrefix("photos", `${S.rec.id}|${sh.id}|`);
    if (S.rec.layouts) delete S.rec.layouts[sh.id];
    if (S.rec.captions) delete S.rec.captions[sh.id];
    saveSoon();
    renderInfo();
    refreshSummary();
    toast("사진 시트를 삭제했습니다");
  } else if (act === "projstatus") {
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    p.status = p.status === "완료" ? "진행중" : "완료";
    await db.put("meta", ps, "projects");
    renderProject(p.id);
    toast(p.status === "완료" ? "프로젝트를 완료로 표시했습니다" : "진행중으로 되돌렸습니다");
  } else if (act === "foldplan") {
    const k = t.dataset.key;
    localStorage[k] = localStorage[k] === "1" ? "0" : "1";
    renderProject(t.dataset.pid);
  } else if (act === "edittasks") {
    S.taskEdit = S.taskEdit === t.dataset.pid ? null : t.dataset.pid;
    renderProject(t.dataset.pid);
  } else if (act === "renametask") {
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    const tk = p.tasks.find((x) => x.id === t.dataset.tid);
    const name = await ask("진척 항목 이름을 입력하세요", tk.name);
    if (!name || name === tk.name) return;
    tk.name = name;
    await db.put("meta", ps, "projects");
    renderProject(p.id);
  } else if (act === "editsched") {
    S.schedEdit = S.schedEdit === t.dataset.pid ? null : t.dataset.pid;
    renderProject(t.dataset.pid);
  } else if (act === "pickrange" && t.dataset.sk) {
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    const k = t.dataset.sk, [, label, range] = SCHEDULE.find((x) => x[0] === k);
    const r = await pickRange(label + (range ? " 기간" : ""), p.dates?.[k], range ? p.dates?.[k + "End"] : "", !range);
    if (!r) return;
    p.dates = { ...p.dates, [k]: r[0], ...(range && { [k + "End"]: r[1] }) };
    await db.put("meta", ps, "projects");
    renderProject(p.id);
    toast("일정을 저장했습니다");
  } else if (act === "addtask" || act === "deltask" || act === "pickrange") {
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    p.tasks ||= [];
    if (act === "addtask" || act === "pickrange") {
      let tk = p.tasks.find((x) => x.id === t.dataset.tid);
      if (!tk) {
        const name = await ask("진척 항목 이름 (예: 설계, 기구, 전장, 비전)", "");
        if (!name) return;
        tk = { id: uid(), name, start: "", end: "" };
      }
      const r = await pickRange(`${tk.name} 기간`, tk.start, tk.end);
      if (r) [tk.start, tk.end] = r;
      if (!p.tasks.includes(tk)) p.tasks.push(tk); // 새 항목은 기간을 취소해도 추가 (나중에 수정)
      else if (!r) return;
    } else {
      const tk = p.tasks.find((x) => x.id === t.dataset.tid);
      if (!await confirmBox(`'${tk.name}' 항목을 삭제할까요?`)) return;
      p.tasks.splice(p.tasks.indexOf(tk), 1);
    }
    await db.put("meta", ps, "projects");
    renderProject(p.id);
  } else if (act === "renameproj") {
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    const name = await ask("프로젝트 이름을 입력하세요", p.name);
    if (!name || name === p.name) return;
    p.name = name;
    await db.put("meta", ps, "projects");
    renderProject(p.id);
    toast("프로젝트 이름을 변경했습니다");
  } else if (act === "delproj") {
    e.preventDefault(); // 카드 링크로 이동하지 않게
    const ps = await getProjects();
    const p = ps.find((x) => x.id === t.dataset.pid);
    const recs = await projectRecs(p.id);
    if (!await confirmBox(`'${p.name}' 프로젝트를 삭제할까요?\n안의 점검 기록 ${recs.length}건과 사진이 모두 지워지며 되돌릴 수 없습니다.`)) return;
    for (const r of recs) { await db.del("records", r.id); await db.delPrefix("photos", `${r.id}|`); }
    await db.put("meta", ps.filter((x) => x !== p), "projects");
    renderMain();
    toast("프로젝트를 삭제했습니다");
  } else if (act === "resettemplate") {
    if (!await confirmBox("앱에 들어있는 기본 양식으로 되돌릴까요?")) return;
    await db.del("meta", "template");
    const t2 = await loadDefaultTemplate();
    if (t2) { S.model = t2.model; S.templateBuf = t2.buf; S.templateName = t2.name; toast("기본 양식으로 되돌렸습니다"); }
    else toast("기본 양식 파일(template.xlsx)이 없습니다");
    renderSettings();
  }
});

// 탭 이동은 방문 기록을 쌓지 않음 (휴대폰 '뒤로' = 목록으로)
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-tab]");
  if (!a) return;
  e.preventDefault();
  location.replace(a.getAttribute("href"));
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.caption && S.rec) {
    // 사진 설명: 비우면 양식의 원래 제목으로
    const { slot } = findSlot(t.dataset.caption);
    slot.label = t.value.trim() || origLabel(slot.id) || "사진";
    saveSoon();
    const label = document.querySelector(`[data-slot="${CSS.escape(slot.id)}"] .slot-label`);
    if (label) label.innerHTML = slotLabelHtml(slot);
  } else if (t.dataset.sectitle && S.rec) {
    const sec = findSec(t.dataset.sectitle);
    sec.title = t.value.trim() || sec.title;
    saveSoon();
    const h = document.querySelector(`[data-sectitle-view="${CSS.escape(sec.id)}"]`);
    if (h) h.textContent = t.value.trim() || sec.title;
  } else if (t.dataset.k && t.dataset.row && S.rec) {
    setAnswer(t.dataset.row, t.dataset.k, t.value);
    const dot = t.closest("details")?.querySelector("summary");
    const a = S.rec.answers[t.dataset.row] || {};
    if (dot) dot.innerHTML = `조치/특이사항 · 비고${a.action || a.note ? " <i class='dot'></i>" : ""}`;
  } else if (t.dataset.issue && S.rec) {
    const it = findIssue(t.dataset.issue);
    it[t.dataset.f] = t.value;
    saveSoon();
    const v = document.querySelector(`[data-iv="${CSS.escape(it.id + "-" + t.dataset.f)}"]`);
    if (v) v.textContent = t.value.trim() || (t.dataset.f === "item" ? "(항목 없음)" : "-");
    if (t.dataset.f === "fix") refreshSummary();
  } else if (t.dataset.sheetname && S.rec) {
    const sh = sheetsOf(S.rec).find((s) => s.id === t.dataset.sheetname);
    if (t.value.trim()) { sh.name = t.value.trim(); saveSoon(); } // 비우는 중엔 이전 이름 유지
  } else if (t.dataset.info && S.rec && !document.getElementById("newForm")) {
    S.rec.info[t.dataset.info] = t.value.trim();
    saveSoon();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.tagName === "INPUT" && (e.target.dataset.issue || e.target.dataset.caption || e.target.dataset.sectitle || e.target.dataset.sheetname)) e.target.blur(); // 휴대폰 '완료' 키로 키보드 닫기
});

document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.change === "photo" && t.files?.[0]) {
    const o = t.closest(".sheet-overlay");
    await savePhoto(o.dataset.key, o.dataset.slot, t.files[0]);
  } else if (t.dataset.change === "iphoto" && t.files?.[0]) {
    await saveIssuePhoto(t.dataset.iid, t.dataset.ik, t.files[0]);
  } else if (t.dataset.change === "template" && t.files?.[0]) {
    await importTemplate(t.files[0]);
    route();
  }
});

// ---------- 시작 ----------
async function init() {
  if ("serviceWorker" in navigator && window.isSecureContext) {
    // 새 버전이 설치되면 한 번 새로고침해서 바로 새 화면을 보여줌 (첫 설치 때는 제외)
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloading) return;
      reloading = true;
      flushSave()?.finally?.(() => location.reload()) ?? location.reload();
    });
    navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
  }
  navigator.storage?.persist?.().catch(() => {});
  try { await loadTemplate(); } catch (e) { console.error(e); }
  await loadEquip();
  await loadIssue();
  window.addEventListener("hashchange", route);
  route();
}
init();
