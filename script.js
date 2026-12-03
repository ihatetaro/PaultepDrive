/* =========================================================
   0) ตั้งค่า — ลิงก์ CSV จาก Google Sheets
   ---------------------------------------------------------
   ชีตต้องแชร์เป็น "Anyone with the link → Viewer"
   แท็บ "Projects" → หน้าค้นหาและดาวน์โหลดงาน
       folder, title, month, category, role, download_url, requester (คนสั่งงาน), thumbnail, notes, status
   สไลด์ Monthly Report ไม่ใช้ชีต สร้างจากไฟล์วิดีโอในเครื่อง และบันทึกไว้ในเบราว์เซอร์
   ========================================================= */
const SHEET_PROJECTS_URL =
  "https://docs.google.com/spreadsheets/d/1VD1P_J2TGjswSBC_yZESECjJNcllosYp3tLzXIl34tY/gviz/tq?tqx=out:csv&headers=1&sheet=Projects";

/* รหัสเข้าโหมด Monthly Report (พิมพ์ login ในช่องค้นหา) เก็บเป็นค่า SHA-256 ของ "paultep:รหัส"
   วิธีเปลี่ยนรหัสอยู่ใน README */
const LOGIN_HASH = "db3449c452d05fa6e185a005ec49f44c502c2ebebe28027ea86da0f17c65cd00";

const SHEET_TIMEOUT_MS = 12000;
const ROLES = ["Filming", "Editing", "Color Grading", "Filming / Editing", "Editing / Color Grading"];
const NO_FOLDER = "ไม่ระบุโฟลเดอร์";

/* =========================================================
   1) ข้อมูลตัวอย่าง (Fallback) — ใช้เฉพาะตอนโหลดชีตไม่สำเร็จ
   ========================================================= */
const SAMPLE_BOX = "https://app.box.com/";

const sample = (folder, title, month, category, role, requester, download_url, notes, status = "published") =>
  ({ folder, title, month, category, role, requester, download_url, thumbnail: "", notes, status });

const FALLBACK_PROJECTS = [
  sample("BBNW", "BBNW — Project Highlight", "2026-11", "Real Estate / Marketing", "Filming / Editing", "คุณเอ", SAMPLE_BOX, "วิดีโอไฮไลต์โครงการ พร้อมไฟล์ Master"),
  sample("BBNW", "BBNW — Reels Teaser", "2026-11", "Marketing / Social", "Editing / Color Grading", "คุณบี", SAMPLE_BOX, "ทีเซอร์สั้นสำหรับโซเชียล"),
  sample("Townhall", "Annual Townhall — Recap", "2026-11", "Internal / Event", "Filming / Editing", "คุณซี", SAMPLE_BOX, "สรุปบรรยากาศงาน Townhall ประจำปี"),
  sample("Onboarding", "Onboarding EP.1 — Welcome", "2026-11", "Training / Internal", "Editing", "คุณเอ", "", "ตอนแรกของซีรีส์ต้อนรับพนักงานใหม่"),
  sample("BBNW", "BBNW — Site Progress", "2026-10", "Real Estate", "Filming", "คุณซี", SAMPLE_BOX, "อัปเดตความคืบหน้าหน้างาน"),
  sample("Recruitment", "Meet the Team", "2026-10", "HR / Social", "Color Grading", "คุณบี", SAMPLE_BOX, "คลิปแนะนำทีมสำหรับประกาศรับสมัครงาน"),
  sample("Townhall", "Draft (ต้องไม่แสดง)", "2026-11", "Internal", "Editing", "", "", "", "draft"),
];

/* =========================================================
   2) Helpers
   ========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const pad = (n) => String(n).padStart(2, "0");

const escapeHTML = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const isWebUrl = (value) => /^https?:\/\//i.test(String(value || "").trim());

/** ยอมรับเฉพาะลิงก์ http(s) หรือ path ภายในเว็บ (กัน javascript: ฯลฯ จากชีต) */
function safeSrc(value) {
  const v = String(value || "").trim();
  if (!v) return "";
  if (isWebUrl(v)) return v;
  return /^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith("\\") || v.startsWith("//") ? "" : v;
}

const MONTH_TH = new Intl.DateTimeFormat("th-TH-u-ca-gregory", { month: "long", year: "numeric" });
const MONTH_EN = new Intl.DateTimeFormat("en-US", { month: "long" });
const monthDate = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1);
const isMonthKey = (key) => /^\d{4}-(0[1-9]|1[0-2])$/.test(key);
const monthLabel = (key) => (isMonthKey(key) ? MONTH_TH.format(monthDate(key)) : "ไม่ระบุเดือน");

/** แปลงค่าเดือนให้เป็น YYYY-MM (Google Sheets มักแปลง 2026-11 เป็นวันที่ให้เอง) */
function normalizeMonth(value) {
  const v = String(value || "").trim();
  if (!v) return "";
  let y, m, hit;
  if ((hit = v.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/))) [y, m] = [+hit[1], +hit[2]];
  else if ((hit = v.match(/^(\d{1,2})[-/.](\d{4})$/))) [y, m] = [+hit[2], +hit[1]];
  else if ((hit = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) {
    // วันที่ 1 ของเดือน: 11/1/2026 (US) หรือ 1/11/2026 (ไทย) → เลขที่ไม่ใช่ 1 คือเดือน
    const a = +hit[1], b = +hit[2];
    y = +hit[3];
    m = a === 1 ? b : b === 1 ? a : a > 12 ? b : a;
  } else if ((hit = v.match(/^([a-z]{3,})[\s-]+(\d{4})$/i))) {
    y = +hit[2];
    m = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(hit[1].slice(0, 3).toLowerCase()) + 1;
  } else return v;
  if (y > 2400) y -= 543;                       // ปี พ.ศ.
  return m >= 1 && m <= 12 ? `${y}-${pad(m)}` : v;
}

/** แยกหลายหมวดที่คั่นด้วย "/" */
const splitCategories = (value) => [...new Set(String(value || "").split("/").map((c) => c.trim()).filter(Boolean))];

/** จัดรูป role ให้ตรงกับ 5 หมวดมาตรฐาน (ไม่สนตัวพิมพ์/ช่องว่างรอบ "/") */
function normalizeRole(value) {
  const clean = String(value || "").split("/").map((s) => s.trim().replace(/\s+/g, " ").replace(/^colorist$/i, "Color Grading")).filter(Boolean).join(" / ");
  return ROLES.find((r) => r.toLowerCase() === clean.toLowerCase()) || clean;
}


/* =========================================================
   3) ภาพปก (หน้าดาวน์โหลดไม่เล่นวิดีโอ)
   ========================================================= */
function getYouTubeId(input) {
  let url;
  try { url = new URL(String(input || "").trim()); } catch { return ""; }
  const host = url.hostname.replace(/^(www|m|music)\./i, "").toLowerCase();
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/")[1] || "";
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = url.pathname === "/watch"
      ? url.searchParams.get("v") || ""
      : (url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/) || [])[1] || "";
  }
  return /^[\w-]{11}$/.test(id) ? id : "";
}

/** ลิงก์แชร์รูปจาก Google Drive → ลิงก์รูปที่ฝังได้ */
function imageSrc(value) {
  const url = safeSrc(value);
  const m = url.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/i);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1600` : url;
}

/** ภาพปก: คอลัมน์ thumbnail ก่อน (ลิงก์ Box เติมได้ด้วย box-thumbnails.gs) → ภาพจากลิงก์ YouTube / Drive → ว่าง */
function thumbOf(project) {
  if (project.thumbnail) return project.thumbnail;
  const id = getYouTubeId(project.download_url);
  if (id) return `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
  const drive = imageSrc(project.download_url);
  return drive.startsWith("https://drive.google.com/thumbnail") ? drive : "";
}

const imgTag = (src, alt = "") => (src ? `<img src="${escapeHTML(src)}" alt="${escapeHTML(alt)}" loading="lazy" />` : "");

/** รูปเสีย → เอาออก เหลือพื้นหลังเปล่า */
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.remove(); }, true);

/* =========================================================
   4) โหลดข้อมูลจาก Google Sheets (CSV)
   ========================================================= */
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function csvToObjects(text, required) {
  const [head, ...body] = parseCSV(text);
  const keys = (head || []).map((h) => h.trim().toLowerCase());
  const missing = required.filter((k) => !keys.includes(k));
  if (missing.length) throw new Error(`ไม่พบคอลัมน์ ${missing.join(", ")}`);
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || "").trim()])));
}

/** รับได้ทั้งลิงก์ CSV โดยตรง และลิงก์หน้าแก้ไขชีตปกติ (…/edit#gid=123) */
function toCsvUrl(input) {
  const url = input.trim();
  const m = url.match(/docs\.google\.com\/spreadsheets\/d\/(?!e\/)([\w-]+)\/edit/);
  if (!m) return url;
  const gid = (url.match(/[#?&]gid=(\d+)/) || [])[1] || "0";
  return `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&headers=1&gid=${gid}`;
}

async function fetchCSV(url, required) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SHEET_TIMEOUT_MS);
  try {
    const res = await fetch(toCsvUrl(url), { signal: ctrl.signal, cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (/^\s*</.test(text)) throw new Error("ได้หน้าเว็บแทน CSV — ตรวจสอบการแชร์ชีตและลิงก์");
    return csvToObjects(text, required);
  } finally {
    clearTimeout(timer);
  }
}

/** รหัสสั้นจากข้อความ ใช้ทำลิงก์แชร์ที่ไม่เปลี่ยนเมื่อสลับลำดับแถว */
function hashId(text) {
  let h = 5381;
  for (const c of text) h = ((h * 33) ^ c.codePointAt(0)) >>> 0;
  return h.toString(36);
}

function toProjects(rows) {
  const used = new Map();
  const folderNames = new Map();                         // ใช้ตัวสะกดที่พบครั้งแรกของแต่ละโฟลเดอร์
  return rows
    .filter((r) => (r.status || "").trim().toLowerCase() === "published" && (r.title || "").trim())
    .map((r, i) => {
      const typed = String(r.folder || "").trim().replace(/\s+/g, " ") || NO_FOLDER;
      if (!folderNames.has(typed.toLowerCase())) folderNames.set(typed.toLowerCase(), typed);
      const folder = folderNames.get(typed.toLowerCase());
      const title = r.title.trim();
      const month = normalizeMonth(r.month);
      let id = hashId(`${folder}|${month}|${title}`);
      const seen = used.get(id) || 0;
      used.set(id, seen + 1);
      if (seen) id += `-${seen + 1}`;
      return {
        key: i,                                          // ใช้อ้างอิงภายในหน้าเว็บ
        id,                                              // ใช้ในลิงก์แชร์
        folder,
        folderKey: folder.toLowerCase(),
        title,
        month,
        categories: splitCategories(r.category),
        role: normalizeRole(r.role),
        thumbnail: imageSrc(r.thumbnail),
        requester: String(r.requester || r["คนสั่งงาน"] || r.ordered_by || "").trim(),
        download_url: String(r.download_url || "").trim(),
        notes: String(r.notes || "").trim(),
      };
    });
}

const loadReason = (err) =>
  err.name === "TypeError" || err.name === "AbortError"
    ? "เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ต และแชร์ชีตเป็น Anyone with the link → Viewer"
    : err.message;

/** โหลดแท็บ Projects ถ้าไม่สำเร็จใช้ข้อมูลตัวอย่าง */
async function loadData() {
  try {
    return { projects: toProjects(await fetchCSV(SHEET_PROJECTS_URL, ["folder", "title", "month", "status"])), warning: "" };
  } catch (err) {
    return { projects: toProjects(FALLBACK_PROJECTS), warning: `โหลดแท็บ Projects ไม่สำเร็จ (${loadReason(err)}) — กำลังแสดงข้อมูลตัวอย่าง` };
  }
}

/* =========================================================
   5) หน้าคลังงาน
   ========================================================= */
let PROJECTS = [];                                       // แท็บ Projects: หน้าดาวน์โหลดงาน
const state = { q: "", month: "", category: "", folder: null, sort: "name", dir: 1, view: "folders" };
try { if (localStorage.getItem("archiveView") === "list") state.view = "list"; } catch { /* ปิด storage อยู่ */ }

const els = {
  app: $("#app"), notice: $("#notice"), search: $("#search"), month: $("#monthFilter"), categories: $("#categoryFilters"),
  works: $("#works"), empty: $("#empty"),
  count: $("#resultCount"), reset: $("#resetBtn"), presentMonth: $("#presentMonth"), presentBtn: $("#presentBtn"),
};

/** เดือนทั้งหมด (ใหม่ → เก่า) */
const monthsOf = (items) => [...new Set(items.map((p) => p.month).filter(isMonthKey))].sort().reverse();

/** กรองตามเดือน หมวดหมู่ และคำค้น — skipCategory ใช้ตอนนับจำนวนบนปุ่มหมวดหมู่ */
function filterProjects(skipCategory = false) {
  const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  return PROJECTS.filter((p) => {
    if (state.month && p.month !== state.month) return false;
    if (!skipCategory && state.category && !p.categories.includes(state.category)) return false;
    if (!terms.length) return true;
    const hay = `${p.folder} ${p.title} ${p.requester} ${p.categories.join(" / ")} ${p.notes}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

function buildMonthSelect() {
  const option = (m) => new Option(monthLabel(m), m);
  els.month.replaceChildren(new Option("ทุกเดือน", ""), ...monthsOf(PROJECTS).map(option));
}

/* ---------- ปุ่มหมวดหมู่ (สร้างจากข้อมูลในชีต) ---------- */
function buildPills() {
  const make = (value, label) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill";
    btn.dataset.value = value;
    const num = document.createElement("span");
    num.className = "pill__count";
    btn.append(label, num);
    return btn;
  };
  const cats = [...new Set(PROJECTS.flatMap((p) => p.categories))];
  els.categories.replaceChildren(make("", "All"), ...cats.map((c) => make(c, c)));
}

function updatePills() {
  const pool = filterProjects(true);
  $$(".pill", els.categories).forEach((btn) => {
    const value = btn.dataset.value;
    const n = value ? pool.filter((p) => p.categories.includes(value)).length : pool.length;
    const on = state.category === value;
    $(".pill__count", btn).textContent = n;
    btn.classList.toggle("is-active", on);
    btn.classList.toggle("is-zero", !n && !on);
    btn.setAttribute("aria-pressed", String(on));
  });
  updateFade();
}

/** ขอบจางซ้าย/ขวา เมื่อยังมีปุ่มให้เลื่อนดู */
function updateFade() {
  const bar = els.categories;
  const max = bar.scrollWidth - bar.clientWidth;
  bar.parentElement.classList.toggle("has-l", max > 2 && bar.scrollLeft > 4);
  bar.parentElement.classList.toggle("has-r", max > 2 && bar.scrollLeft < max - 4);
}

els.categories.addEventListener("scroll", updateFade, { passive: true });
els.categories.addEventListener("wheel", (e) => {       // ล้อเมาส์แนวตั้ง → เลื่อนแถบแนวนอน
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  const bar = els.categories;
  const max = bar.scrollWidth - bar.clientWidth;
  if ((e.deltaY < 0 && bar.scrollLeft <= 0) || (e.deltaY > 0 && bar.scrollLeft >= max - 1)) return;
  e.preventDefault();
  bar.scrollLeft += e.deltaY;
}, { passive: false });
new ResizeObserver(updateFade).observe(els.categories);

/* ---------- การ์ดและรายการ ---------- */
const tagsHTML = (p) => p.categories.map((c) => `<span class="tag">${escapeHTML(c)}</span>`).join("");
const categoryText = (p) => escapeHTML(p.categories.join(" · ") || "—");

/** ปุ่ม Download File จากคอลัมน์ download_url · ถ้าเป็น path ในเซิร์ฟเวอร์จะเป็นปุ่มคัดลอก */
function downloadHTML(p, cls) {
  const url = p.download_url;
  if (!url) return "";
  return isWebUrl(url)
    ? `<a class="${cls}" href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">Download File ↗</a>`
    : `<button type="button" class="${cls}" data-action="copy-path" data-key="${p.key}">คัดลอก path ไฟล์</button>`;
}

const titleHTML = (p) =>
  `<button type="button" class="opener" data-action="open" data-key="${p.key}" title="${escapeHTML(p.title)}"><span class="name">${escapeHTML(p.title)}</span></button>`;

const actionsHTML = (p) => `
  <div class="actions">
    ${downloadHTML(p, "btn btn--sm dl") || `<span class="nofile">ยังไม่มีไฟล์</span>`}
    <button type="button" class="more" data-action="menu" data-key="${p.key}" aria-haspopup="menu" aria-label="ตัวเลือกของ ${escapeHTML(p.title)}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
    </button>
  </div>`;

function sortProjects(list) {
  const byName = (a, b) => compareText(a.title, b.title);
  const compare = state.sort === "date" ? (a, b) => a.month.localeCompare(b.month) || byName(a, b) : byName;
  return [...list].sort((a, b) => compare(a, b) * state.dir);
}

const compareText = (a, b) => a.localeCompare(b, "th", { numeric: true, sensitivity: "base" });

/** รวมงานที่ชื่อ folder ตรงกันไว้ด้วยกัน (ข้ามเดือนได้) */
function groupFolders(list) {
  const map = new Map();
  list.forEach((p) => {
    if (!map.has(p.folderKey)) map.set(p.folderKey, { key: p.folderKey, name: p.folder, items: [] });
    map.get(p.folderKey).items.push(p);
  });
  return [...map.values()].map((f) => ({ ...f, months: [...new Set(f.items.map((p) => p.month).filter(isMonthKey))].sort() }));
}

const MONTH_SHORT = new Intl.DateTimeFormat("th-TH-u-ca-gregory", { month: "short", year: "numeric" });
function monthRange(months) {
  if (!months.length) return "ไม่ระบุเดือน";
  const label = (m) => MONTH_SHORT.format(monthDate(m));
  return months.length === 1 ? label(months[0]) : `${label(months[0])} – ${label(months.at(-1))}`;
}

function sortFolders(folders) {
  const latest = (f) => f.months.at(-1) || "";
  return [...folders].sort((a, b) =>
    ((state.sort === "date" ? latest(a).localeCompare(latest(b)) : 0) || compareText(a.name, b.name)) * state.dir);
}

/** ปุ่มหัวตารางสำหรับเรียงลำดับ */
function sortHeadHTML(key, label) {
  const on = state.sort === key;
  return `<button type="button" class="th${on ? " is-active" : ""}" data-action="sort" data-sort="${key}">${label}${on ? ` <b>${state.dir === 1 ? "↑" : "↓"}</b>` : ""}</button>`;
}

const OPEN_LABEL = `เปิดโฟลเดอร์ <b aria-hidden="true">→</b>`;

const folderCardsHTML = (folders) => `
  <ul class="files files--folders">${sortFolders(folders).map((f) => `
    <li class="file">
      <span class="file__tab" aria-hidden="true"></span>
      <button type="button" class="file__body file__body--folder" data-action="folder" data-folder="${escapeHTML(f.key)}">
        <span class="name">${escapeHTML(f.name)}</span>
        <span class="file__cat">${f.items.length} งาน</span>
        <span class="file__date">${escapeHTML(monthRange(f.months))}</span>
        <span class="goto">${OPEN_LABEL}</span>
      </button>
    </li>`).join("")}
  </ul>`;

const folderRowsHTML = (folders) => `
  <div class="index">
    <div class="row row--folders row--head">${sortHeadHTML("name", "โฟลเดอร์")}<span class="col-count">จำนวน</span>${sortHeadHTML("date", "เดือน")}<span></span></div>
    <ul>${sortFolders(folders).map((f) => `
      <li class="row row--folders">
        <span class="col-name">
          <button type="button" class="opener opener--folder" data-action="folder" data-folder="${escapeHTML(f.key)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h6l2 2h10v11H3z" /></svg><span class="name">${escapeHTML(f.name)}</span>
          </button>
        </span>
        <span class="col-count">${f.items.length} งาน</span>
        <span class="col-date">${escapeHTML(monthRange(f.months))}</span>
        <span class="col-open"><button type="button" class="goto" data-action="folder" data-folder="${escapeHTML(f.key)}" aria-label="เปิดโฟลเดอร์ ${escapeHTML(f.name)}">${OPEN_LABEL}</button></span>
      </li>`).join("")}
    </ul>
  </div>`;

/** ช่องภาพปกของงาน คลิกเพื่อดูรายละเอียด */
const thumbHTML = (p) => `
  <button type="button" class="thumb" data-action="open" data-key="${p.key}" tabindex="-1" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6zM14 3v4h4M10 11v6l5-3z" /></svg>
    ${imgTag(thumbOf(p))}
  </button>`;

const requesterText = (p) => (p.requester ? `<p class="file__req"><span>คนสั่งงาน</span> ${escapeHTML(p.requester)}</p>` : "");

const worksHTML = (list) => {
  const withThumbs = list.some(thumbOf);                 // ไม่มีภาพเลยก็ไม่ต้องเว้นช่องว่าง
  return `
  <ul class="files">${list.map((p) => `
    <li class="file">
      <span class="file__tab" aria-hidden="true"></span>
      <div class="file__body">
        ${withThumbs ? thumbHTML(p) : ""}
        ${titleHTML(p)}
        ${requesterText(p)}
        <p class="file__cat">${categoryText(p)}</p>
        <p class="file__date">${escapeHTML(monthLabel(p.month))}</p>
        ${actionsHTML(p)}
      </div>
    </li>`).join("")}
  </ul>`;
};

const listHTML = (list) => {
  const withThumbs = list.some(thumbOf);
  return `
  <div class="index">
    <div class="row row--head">${sortHeadHTML("name", "ชื่องาน")}<span class="col-req">คนสั่งงาน</span>${sortHeadHTML("date", "เดือน")}<span></span></div>
    <ul>${list.map((p) => `
      <li class="row">
        <span class="col-name">${withThumbs ? thumbHTML(p) : ""}${titleHTML(p)}</span>
        <span class="col-req">${escapeHTML(p.requester || "—")}</span>
        <span class="col-date">${escapeHTML(monthLabel(p.month))}</span>
        ${actionsHTML(p)}
      </li>`).join("")}
    </ul>
  </div>`;
};

/** หน้าแรกแสดงโฟลเดอร์เสมอ ต้องเข้าโฟลเดอร์ก่อนจึงเห็นงาน (การ์ดหรือรายการตามมุมมอง) */
function render() {
  closeMenu();
  const matched = filterProjects();
  const inFolder = state.folder !== null;
  const asList = state.view === "list";
  const list = sortProjects(inFolder ? matched.filter((p) => p.folderKey === state.folder) : matched);
  let html = "";
  let count = `แสดง ${list.length} จาก ${PROJECTS.length} งาน`;

  if (inFolder) {
    const name = PROJECTS.find((p) => p.folderKey === state.folder)?.folder || "";
    html = `
      <nav class="crumbs" aria-label="ตำแหน่ง">
        <button type="button" class="btn btn--sm" data-action="folder-back">← Folders</button>
        <h2>${escapeHTML(name)}</h2>
      </nav>${list.length ? (asList ? listHTML : worksHTML)(list) : ""}`;
  } else {
    const folders = groupFolders(list);
    html = folders.length ? (asList ? folderRowsHTML : folderCardsHTML)(folders) : "";
    count = `${folders.length} โฟลเดอร์ · ${list.length} งาน`;
  }

  els.works.innerHTML = html;
  els.empty.hidden = list.length > 0;
  $("p", els.empty).textContent = PROJECTS.length ? "ไม่พบผลงานที่ตรงกับตัวกรอง" : "ยังไม่มีงานที่ status เป็น published ในชีต";
  $("button", els.empty).hidden = !PROJECTS.length;
  els.count.textContent = count;
  els.reset.hidden = !(state.q || state.month || state.category);
  $("#sortSelect").value = state.sort;
  $("#dirBtn").textContent = state.dir === 1 ? "↑" : "↓";
  $$("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
  updatePills();
}

/* ---------- เมนูจุดสามจุด ---------- */
const menu = $("#menu");
let menuButton = null;

function closeMenu(restoreFocus = false) {
  if (menu.hidden) return;
  menu.hidden = true;
  menuButton?.setAttribute("aria-expanded", "false");
  if (restoreFocus) menuButton?.focus();
  menuButton = null;
}

function openMenu(button, p) {
  const same = menuButton === button;
  closeMenu();
  if (same) return;
  menuButton = button;
  menu.innerHTML = `
    <button type="button" class="menu__item" data-action="open" data-key="${p.key}">ดูรายละเอียด</button>
    <button type="button" class="menu__item" data-action="copy" data-key="${p.key}">Copy Link</button>`;
  menu.hidden = false;
  button.setAttribute("aria-expanded", "true");
  const r = button.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${r.bottom + 4 + menu.offsetHeight > innerHeight ? r.top - menu.offsetHeight - 4 : r.bottom + 4}px`;
  menu.querySelector("a, button")?.focus({ preventScroll: true });
}

window.addEventListener("resize", () => closeMenu());
window.addEventListener("scroll", () => closeMenu(), { passive: true });

function setSort(key, dir) {
  state.sort = key;
  state.dir = dir ?? (key === "date" ? -1 : 1);
  render();
}
$("#sortSelect").addEventListener("change", (e) => setSort(e.target.value));
$("#dirBtn").addEventListener("click", () => setSort(state.sort, -state.dir));
$$("[data-view]").forEach((b) => b.addEventListener("click", () => {
  state.view = b.dataset.view;
  state.folder = null;
  try { localStorage.setItem("archiveView", state.view); } catch { /* ไม่จำค่าก็ได้ */ }
  render();
}));

function resetFilters() {
  Object.assign(state, { q: "", month: "", category: "" });
  els.search.value = "";
  updateAuthUI();
  els.month.value = "";
  render();
}

const SEARCH_MIN = 2;                                    // เริ่มค้นหาเมื่อพิมพ์ครบจำนวนตัวอักษรนี้
const isSecretWord = () => els.search.value.trim().toLowerCase() === "login";
els.search.addEventListener("input", () => {
  const text = els.search.value.trim();
  state.q = isSecretWord() || [...text].length < SEARCH_MIN ? "" : text;   // คำลับ และคำที่สั้นเกิน ไม่ใช้กรองงาน
  render();
  updateAuthUI();
});
els.search.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && isSecretWord() && !isAuthed()) { e.preventDefault(); openLogin(); }
});
els.month.addEventListener("change", () => {
  state.month = els.month.value;
  render();
});
els.reset.addEventListener("click", resetFilters);

/* ---------- Login (ใช้คนเดียว) ----------
   เป็นเว็บ static จึงกันได้แค่การใช้งานทั่วไป ไม่ใช่ระบบรักษาความปลอดภัยจริง */
const loginModal = $("#loginModal");
const loginPassword = $("#loginPassword");
const loginError = $("#loginError");
let authed = false;
try { authed = localStorage.getItem("auth") === LOGIN_HASH; } catch { /* ปิด storage อยู่ */ }
const isAuthed = () => authed;

function updateAuthUI() {
  $("#present").hidden = !authed;
  $("#loginBtn").hidden = authed || !isSecretWord();
}

function openLogin() {
  loginPassword.value = "";
  loginError.textContent = "";
  loginModal.hidden = false;
  els.app.inert = true;
  document.body.classList.add("is-locked");
  loginPassword.focus();
}

function closeLogin() {
  if (loginModal.hidden) return;
  loginModal.hidden = true;
  els.app.inert = false;
  document.body.classList.remove("is-locked");
  (authed ? els.presentBtn : els.search).focus();
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!crypto.subtle) { loginError.textContent = "เปิดเว็บผ่าน https หรือ localhost ก่อนจึงจะ Login ได้"; return; }
  if ((await sha256(`paultep:${loginPassword.value}`)) !== LOGIN_HASH) {
    loginError.textContent = "รหัสไม่ถูกต้อง";
    loginPassword.select();
    return;
  }
  authed = true;
  try { localStorage.setItem("auth", LOGIN_HASH); } catch { /* ไม่จำค่าก็ได้ */ }
  closeLogin();
  resetFilters();
  els.presentBtn.focus();
  showToast("Login แล้ว");
});

$("#loginBtn").addEventListener("click", openLogin);
$("#loginClose").addEventListener("click", closeLogin);
$("#loginBackdrop").addEventListener("click", closeLogin);
$("#logoutBtn").addEventListener("click", () => {
  authed = false;
  try { localStorage.removeItem("auth"); } catch { /* ไม่มีอะไรให้ลบ */ }
  updateAuthUI();
  showToast("Logout แล้ว");
});
updateAuthUI();

/* =========================================================
   6) คัดลอกลิงก์ + Toast
   ========================================================= */
const toast = $("#toast");
let toastTimer;
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-on"), 2600);
}

async function copyText(text, message) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    (document.fullscreenElement || document.body).append(area);
    area.select();
    ok = document.execCommand("copy");
    area.remove();
  }
  if (ok) showToast(message);
  else window.prompt("คัดลอกลิงก์ด้านล่าง", text);
}

/** บนเว็บจริง = ลิงก์เปิดงานนี้ในคลัง · เปิดจากไฟล์ในเครื่อง = ลิงก์ดาวน์โหลด */
function shareLink(p) {
  if (/^https?:$/.test(location.protocol) && p.id) return `${location.origin}${location.pathname}#work=${encodeURIComponent(p.id)}`;
  return isWebUrl(p.download_url) ? p.download_url : "";
}

function copyProject(p) {
  const link = shareLink(p);
  if (link) copyText(link, "คัดลอกลิงก์แล้ว — ส่งให้ทีมได้เลย");
  else showToast("งานนี้ยังไม่มีลิงก์ให้คัดลอก");
}

/* =========================================================
   7) Video Modal
   ========================================================= */
const modal = $("#modal");
let modalReturnFocus = null;

function openModal(p) {
  if (modal.hidden) modalReturnFocus = document.activeElement;
  $("#modalMonth").textContent = `${p.folder} · ${monthLabel(p.month)}`;
  $("#modalMedia").innerHTML = imgTag(thumbOf(p), `ภาพปก ${p.title}`);
  $("#modalInfo").innerHTML = `
    <h2 id="modalTitle">${escapeHTML(p.title)}</h2>
    ${requesterText(p)}
    <div class="tags">${tagsHTML(p)}</div>
    ${p.role ? `<p class="meta">${escapeHTML(p.role)}</p>` : ""}
    ${p.notes ? `<p class="modal__notes">${escapeHTML(p.notes)}</p>` : ""}
    <div class="modal__actions">
      ${downloadHTML(p, "btn btn--accent") || `<span class="btn is-disabled">ยังไม่มีไฟล์</span>`}
      <button type="button" class="btn" data-action="copy" data-key="${p.key}">Copy Link</button>
    </div>`;
  modal.hidden = false;
  els.app.inert = true;
  document.body.classList.add("is-locked");
  $("#modalClose").focus();
}

function closeModal() {
  if (modal.hidden) return;
  modal.hidden = true;
  $("#modalMedia").replaceChildren();
  els.app.inert = false;
  document.body.classList.remove("is-locked");
  if (location.hash.startsWith("#work=")) history.replaceState(null, "", location.pathname + location.search);
  modalReturnFocus?.focus?.();
}

function openFromHash() {
  const m = location.hash.match(/^#work=(.+)$/);
  if (!m || !presenter.hidden) return;
  let id;
  try { id = decodeURIComponent(m[1]); } catch { return; }
  const p = PROJECTS.find((x) => x.id === id);
  if (p) openModal(p);
  else showToast("ไม่พบงานตามลิงก์นี้ (อาจถูกซ่อนหรือลบแล้ว)");
}
window.addEventListener("hashchange", openFromHash);

/* =========================================================
   8) Monthly Report — Slide View
   ========================================================= */
const presenter = $("#presenter");
const slideEl = $("#slide");
const fsBtn = $("#fsBtn");
const fileInput = $("#fileInput");
const editTitle = $("#editTitle");
const editDesc = $("#editDesc");
const roleBoxes = $$("#editRoles input");

/* Role บนสไลด์ แต่ละตัวมีสี ไอคอน และ animation ของตัวเอง (ดู style.css) */
const SLIDE_ROLES = [
  { name: "Shooting", key: "shooting", icon: `<svg viewBox="0 0 24 24"><path class="brk" d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><circle class="rec" cx="12" cy="12" r="4"/></svg>` },
  { name: "Editing", key: "editing", icon: `<svg viewBox="0 0 24 24"><rect class="clip clip--a" x="2" y="5" width="9" height="5" rx="1"/><rect class="clip clip--b" x="13" y="5" width="9" height="5" rx="1"/><rect class="clip clip--c" x="5" y="14" width="14" height="5" rx="1"/><path class="head" d="M4 2v20"/></svg>` },
  { name: "Colorist", key: "colorist", icon: `<i class="wheel"></i>` },
  { name: "Motion Graphic", key: "motion", icon: `<svg viewBox="0 0 24 24"><rect class="sq" x="3" y="13" width="8" height="8" rx="1"/><circle class="ball" cx="17" cy="16" r="4"/><path class="tri" d="M12 2l5 8H7z"/></svg>` },
];

/** Layout ของสไลด์แยกตามแนว สุ่มให้ตอนเพิ่มไฟล์ และไม่ซ้ำกับสไลด์ก่อนหน้า */
const LAYOUTS = { horizontal: ["stage", "side", "flip", "headline", "lower", "split"], vertical: ["left", "right", "poster", "split", "ticker"] };
/** ลูกเล่นตอนเปลี่ยนเข้าสไลด์ (ดู .tx-* ใน style.css) */
const TRANSITIONS = ["dip", "whip", "zoom", "iris", "slash", "blinds", "glitch", "leak"];
const randomFrom = (list, avoid) => { const pool = list.filter((name) => name !== avoid); return pool[Math.floor(Math.random() * pool.length)]; };
/** ตัวหนังสือโครงเส้นวิ่งพื้นหลังของ Layout ticker (สองชุดต่อกันเพื่อวนได้ไม่สะดุด) */
const ghostHTML = (title) => `<span>${escapeHTML(`${title} — `.repeat(3))}</span>`.repeat(2);
function randomLayout(orientation, avoid) {
  return randomFrom(LAYOUTS[orientation], avoid);
}

/* สไลด์ทั้งหมดสร้างจากไฟล์ในเครื่อง ไฟล์ไม่ถูกอัปโหลดไปไหน และบันทึกไว้ในเบราว์เซอร์นี้ (IndexedDB) */
const decks = new Map();                                 // เดือน → รายการสไลด์ { url, video, title, roles, orientation, failed }
const deck = { month: "", items: [], index: 0 };
const currentSlide = () => (deck.index > 0 ? deck.items[deck.index - 1] : null);
const allSlides = () => [...decks.values()].flat();

/* ---------- บันทึกสไลด์ลงเบราว์เซอร์ ----------
   "files" เก็บตัวไฟล์วิดีโอ (เขียนเฉพาะตอนเพิ่ม/เปลี่ยนไฟล์) · "decks" เก็บลำดับและรายละเอียดสไลด์ของแต่ละเดือน */
let dbPromise = null;
function openDB() {
  dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open("paultep-report", 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("files"); request.result.createObjectStore("decks"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

/** ทำคำสั่งกับ store แล้วรอจนเขียนเสร็จจริง */
async function withStore(name, mode, run) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = run(tx.objectStore(name));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error("บันทึกไม่สำเร็จ"));
  });
}

let writeQueue = Promise.resolve();
let pendingWrites = 0;
let saveFailed = false;

function showSaveState() {
  const el = $("#saveState");
  el.textContent = saveFailed ? "⚠ บันทึกไม่สำเร็จ" : pendingWrites ? "กำลังบันทึก…" : allSlides().length ? "✓ บันทึกแล้ว" : "";
  el.classList.toggle("is-error", saveFailed);
}

/** เขียนทีละคำสั่งตามลำดับ */
function enqueue(task) {
  pendingWrites++;
  showSaveState();
  writeQueue = writeQueue.then(task).catch((err) => {
    if (!saveFailed) showToast(err?.name === "QuotaExceededError" ? "พื้นที่ในเบราว์เซอร์ไม่พอ บันทึกสไลด์ไม่ได้" : "บันทึกสไลด์ไม่สำเร็จ");
    saveFailed = true;
  }).finally(() => { pendingWrites--; showSaveState(); });
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const saveFile = (id, file) => enqueue(() => withStore("files", "readwrite", (store) => store.put(file, id)));
const deleteFile = (id) => enqueue(() => withStore("files", "readwrite", (store) => store.delete(id)));

function saveDeck(month = deck.month) {
  const records = (decks.get(month) || []).map(({ fileId, title, description, autoTitle, roles, detected, chosen, orientation, layouts, transition }) =>
    structuredClone({ fileId, title, description, autoTitle, roles, detected, chosen, orientation, layouts, transition }));
  enqueue(() => withStore("decks", "readwrite", (store) => (records.length ? store.put(records, month) : store.delete(month))));
}

/** โหลดสไลด์ที่บันทึกไว้ตอนเปิดหน้าเว็บ */
async function restoreSlides() {
  try {
    const months = await withStore("decks", "readonly", (store) => store.getAllKeys());
    for (const month of months) {
      const records = await withStore("decks", "readonly", (store) => store.get(month));
      const slides = [];
      for (const record of records) {
        const file = await withStore("files", "readonly", (store) => store.get(record.fileId));
        if (file) slides.push({ ...record, transition: record.transition || randomFrom(TRANSITIONS, slides.at(-1)?.transition), url: URL.createObjectURL(file), video: null, failed: false });
      }
      if (!slides.length) continue;
      decks.set(month, slides);
      if (![...els.presentMonth.options].some((o) => o.value === month)) els.presentMonth.add(new Option(monthLabel(month), month));
    }
    const last = localStorage.getItem("presentMonth");
    if (decks.has(last)) els.presentMonth.value = last;
  } catch {
    showToast("เบราว์เซอร์นี้บันทึกสไลด์ไม่ได้");
    saveFailed = true;
  }
  els.presentMonth.disabled = els.presentBtn.disabled = false;
  showSaveState();
}

/** ตัวเลือกเดือนของรายงาน: เดือนหน้า ย้อนไป 2 ปี เริ่มที่เดือนปัจจุบัน */
function buildPresentMonths() {
  const now = new Date();
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const months = Array.from({ length: 26 }, (_, i) => key(new Date(now.getFullYear(), now.getMonth() + 1 - i, 1)));
  els.presentMonth.replaceChildren(...months.map((m) => new Option(monthLabel(m), m)));
  els.presentMonth.value = key(now);
}

/** สไลด์ปก */
function coverSlideHTML() {
  const date = monthDate(deck.month);
  const letters = [..."Paultep"].map((c, i) => `<span style="--i:${i}">${c}</span>`).join("");
  return `
    <div class="slide__inner sum">
      <i class="glow" aria-hidden="true"></i>
      <i class="marks" aria-hidden="true"></i>
      <div class="sum__hud" aria-hidden="true"><span class="sum__rec">REC</span></div>
      <i class="cine cine--top" aria-hidden="true"></i>
      <i class="cine cine--bottom" aria-hidden="true"></i>
      <p class="kicker">Monthly Report</p>
      <h2 class="sum__name" aria-label="Paultep">${letters}</h2>
      <i class="sum__rule" aria-hidden="true"></i>
      <p class="sum__month">${MONTH_EN.format(date)} <em>${date.getFullYear()}</em></p>
    </div>`;
}

function rolesHTML(s) {
  return SLIDE_ROLES.filter((r) => s.roles.includes(r.name)).map((r, i) => `
    <li class="role role--${r.key}" style="--i:${i}">
      <span class="role__icon" aria-hidden="true">${r.icon}</span>
      <span class="role__name" aria-label="${r.name}">${r.key === "motion"
        ? [...r.name].map((c, n) => `<span aria-hidden="true" style="--c:${n}">${c}</span>`).join("")
        : r.name}</span>
    </li>`).join("");
}

const resolutionText = (s) => (s.video?.videoWidth ? `${s.video.videoWidth} × ${s.video.videoHeight}` : "");

/** เวลาแบบ timecode ชั่วโมง:นาที:วินาที:เฟรม (นับที่ 25 fps) */
function timecode(seconds) {
  const frames = Math.floor((seconds || 0) * 25);
  const total = Math.floor(frames / 25);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60, frames % 25].map(pad).join(":");
}

/** timecode และเส้นไทม์ไลน์ใต้สไลด์เดินตามวิดีโอจริง */
let tickId = 0;
function tick() {
  tickId = 0;
  const video = currentSlide()?.video;
  const label = $(".slate__tc", slideEl);
  if (presenter.hidden || !video || !label) return;
  label.textContent = timecode(video.currentTime);
  const ratio = Number.isFinite(video.duration) && video.duration > 0 ? video.currentTime / video.duration : 0;
  $(".timeline > i", slideEl).style.scale = `${Math.min(ratio, 1)} 1`;
  $(".slate", slideEl).classList.toggle("is-rolling", !video.paused);
  tickId = requestAnimationFrame(tick);
}

const slideClass = (s) => `slide__inner proj proj--${s.orientation} l-${s.layouts[s.orientation]} tx-${s.transition}${s.description?.trim() ? " has-desc" : ""}`;

/** สไลด์งาน: วิดีโอ + ชื่องาน + สิ่งที่เราทำ */
function projectSlideHTML(s, number) {
  return `
    <div class="${slideClass(s)}">
      <div class="proj__ghost" aria-hidden="true">${ghostHTML(s.title)}</div>
      <div class="proj__media">
        <div class="frame frame--${s.orientation}">
          ${s.failed ? `<div class="frame__fallback">เบราว์เซอร์เล่นไฟล์นี้ไม่ได้ ลองใช้ MP4 (H.264)</div>` : ""}
        </div>
        <div class="vf" aria-hidden="true">
          <i class="vf__corners"></i>
          <div class="vf__hud">
            <span class="vf__rec">REC</span>
            <span class="vf__res">${resolutionText(s)}</span>
            <i class="vf__focus"></i>
          </div>
          <i class="vf__wipe"></i>
        </div>
      </div>
      <div class="proj__info" data-fit>
        <div class="proj__body">
          <p class="slate" aria-hidden="true"><b class="slate__no">${pad(number)}</b><span class="slate__tc">00:00:00:00</span></p>
          <h2><span class="ttl">${escapeHTML(s.title)}</span></h2>
          <p class="desc">${escapeHTML((s.description || "").trim())}</p>
          <ul class="roles">${rolesHTML(s)}</ul>
        </div>
      </div>
      <i class="timeline" aria-hidden="true"><i></i></i>
      <div class="tx" aria-hidden="true">${"<i></i>".repeat(8)}</div>
    </div>`;
}

/* ---------- วิดีโอจากเครื่อง ---------- */
const isVideoFile = (file) => file.type.startsWith("video/") || /\.(mp4|m4v|mov|webm|ogv|mkv)$/i.test(file.name);
const titleFromFile = (file) => file.name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").trim();

/** สร้างตอนเพิ่มไฟล์เลย เพื่อรู้สัดส่วนก่อนเปิดสไลด์ (ยังไม่เล่นจนกว่าจะเปิดถึง) */
function createVideo(s) {
  const video = document.createElement("video");
  video.playsInline = true;                              // ไม่มีแถบควบคุม คลิกที่ภาพเพื่อเล่น/หยุด
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
  video.setAttribute("x-webkit-airplay", "deny");
  video.preload = "metadata";
  video.muted = playback.mute;
  const alive = () => s.video === video;
  const fail = () => {
    s.failed = true;
    video.pause();
    if (currentSlide() === s) showSlide(deck.index);
  };
  video.addEventListener("click", () => {
    clearTimeout(playTimer);
    delete video.dataset.waiting;
    if (video.paused) video.play().catch(() => paintPlayState(video));
    else video.pause();
  });
  ["play", "pause"].forEach((type) => video.addEventListener(type, () => paintPlayState(video)));
  video.addEventListener("error", () => { if (alive()) fail(); });
  video.addEventListener("loadedmetadata", () => {
    if (!alive()) return;
    if (!video.videoWidth) { fail(); return; }           // มีแต่เสียง = codec ภาพไม่รองรับ
    if (currentSlide() === s && $(".vf__res", slideEl)) $(".vf__res", slideEl).textContent = resolutionText(s);
    const detected = video.videoHeight > video.videoWidth ? "vertical" : "horizontal";
    if (detected === s.detected) return;
    s.detected = detected;
    if (!s.chosen) {                                     // ผู้ใช้ยังไม่ได้เลือกแนวเอง
      s.orientation = detected;
      if (currentSlide() === s) { applyLook(s); updateEditor(); }
    }
    const month = [...decks].find(([, items]) => items.includes(s))?.[0];
    if (month) saveDeck(month);
  });
  video.src = s.url;
  return video;
}

/** โชว์ปุ่มเล่นกลางภาพเฉพาะตอนหยุดอยู่ (ไม่โชว์ระหว่างรอ Auto play) */
function paintPlayState(video) {
  video.parentElement?.classList.toggle("is-paused", video.paused && !video.dataset.waiting);
}

const INTRO_MS = 1500;                                   // เส้นกวาดสีใน style.css จบก่อนเวลานี้
let playTimer = 0;

/* ตั้งค่าการเล่นของทุกสไลด์ จำไว้ในเบราว์เซอร์ */
const playback = { autoplay: true, mute: false };
try { Object.assign(playback, JSON.parse(localStorage.getItem("playback"))); } catch { /* ใช้ค่าเริ่มต้น */ }
const autoplayBox = $("#optAutoplay");
const muteBox = $("#optMute");
autoplayBox.checked = playback.autoplay;
muteBox.checked = playback.mute;

function savePlayback() {
  playback.autoplay = autoplayBox.checked;
  playback.mute = muteBox.checked;
  try { localStorage.setItem("playback", JSON.stringify(playback)); } catch { /* ไม่จำค่าก็ได้ */ }
}
autoplayBox.addEventListener("change", () => {
  savePlayback();
  const video = currentSlide()?.video;
  clearTimeout(playTimer);
  if (!video) return;
  delete video.dataset.waiting;
  if (playback.autoplay) video.play().catch(() => paintPlayState(video));
  else video.pause();
  paintPlayState(video);
});
muteBox.addEventListener("change", () => {
  savePlayback();
  allSlides().forEach(({ video }) => { if (video) video.muted = playback.mute; });
});

function pauseVideos() {
  clearTimeout(playTimer);
  allSlides().forEach(({ video }) => {
    if (!video) return;
    delete video.dataset.waiting;
    video.pause();
  });
}

function releaseVideo(s) {
  const { video } = s;
  s.video = null;
  if (video) { video.pause(); video.removeAttribute("src"); video.load(); video.remove(); }
  URL.revokeObjectURL(s.url);
}

function newSlide(file, previous) {
  const s = {
    fileId: newId(), url: URL.createObjectURL(file), video: null, title: titleFromFile(file), autoTitle: titleFromFile(file),
    transition: randomFrom(TRANSITIONS, previous?.transition),
    description: "", roles: [], detected: "horizontal", chosen: null, orientation: "horizontal", failed: false,
    layouts: {
      horizontal: randomLayout("horizontal", previous?.layouts.horizontal),
      vertical: randomLayout("vertical", previous?.layouts.vertical),
    },
  };
  s.video = createVideo(s);
  saveFile(s.fileId, file);
  return s;
}

/** 1 ไฟล์ = 1 สไลด์ ต่อท้ายรายการ แล้วไปที่สไลด์แรกที่เพิ่มใหม่ */
function addFiles(files) {
  const videos = files.filter(isVideoFile).sort((a, b) => compareText(a.name, b.name));
  if (!videos.length) { showToast("กรุณาเลือกไฟล์วิดีโอ"); return; }
  const first = deck.items.length + 1;
  navigator.storage?.persist?.().catch(() => {});        // ขอไม่ให้เบราว์เซอร์ลบข้อมูลเองตอนพื้นที่ใกล้เต็ม
  videos.forEach((file) => deck.items.push(newSlide(file, deck.items.at(-1))));
  saveDeck();
  showSlide(first);
  if (videos.length < files.length) showToast("ข้ามไฟล์ที่ไม่ใช่วิดีโอ");
}

function replaceFile(s, file) {
  if (!isVideoFile(file)) { showToast("กรุณาเลือกไฟล์วิดีโอ"); return; }
  releaseVideo(s);
  if (s.title === s.autoTitle) s.title = titleFromFile(file);   // ยังไม่ได้ตั้งชื่อเอง → ใช้ชื่อไฟล์ใหม่
  deleteFile(s.fileId);
  Object.assign(s, { fileId: newId(), url: URL.createObjectURL(file), autoTitle: titleFromFile(file), failed: false });
  s.video = createVideo(s);
  saveFile(s.fileId, file);
  saveDeck();
  showSlide(deck.index);
}

/** เปลี่ยนแนว/Layout ของสไลด์ที่เปิดอยู่ โดยไม่สร้าง <video> ใหม่ */
function applyLook(s) {
  const inner = $(".proj", slideEl);
  if (!inner) return;
  inner.className = slideClass(s);
  $(".frame", inner).className = `frame frame--${s.orientation}`;
  fitSlide();
}

/** จำนวนบรรทัดสูงสุดของชื่องานในแต่ละ Layout ยาวกว่านี้จะลดขนาดตัวอักษร */
const TITLE_LINES = { stage: 2, headline: 2, lower: 3, side: 4, flip: 4, split: 4, left: 3, right: 3, poster: 3, ticker: 3 };

function fitTitle(box) {
  const h2 = $("h2", box);
  const text = h2?.firstElementChild;
  if (!text) return;
  h2.classList.remove("is-long");
  h2.style.removeProperty("--t");
  if (!text.textContent) return;
  const layout = box.closest(".proj").className.match(/ l-(\w+)/)?.[1];
  const maxLines = TITLE_LINES[layout] || 3;
  const lines = () => Math.round(text.offsetHeight / parseFloat(getComputedStyle(text).lineHeight));
  if (lines() <= 1) return;
  const full = parseFloat(getComputedStyle(h2).fontSize);
  const min = Math.min(full, slideEl.clientWidth * 0.022);   // ไม่เล็กจนอ่านไม่ออกตอนฉาย
  // นับเฉพาะตัวอักษรที่กินความกว้าง (ไม่นับสระบน/ล่างและวรรณยุกต์ไทย)
  const length = text.textContent.replace(/\p{Mn}/gu, "").length;
  let t = Math.min(1, Math.max(0.55, Math.sqrt(22 / length), min / full));
  const apply = () => {
    h2.style.setProperty("--t", t.toFixed(2));
    h2.classList.toggle("is-long", t < 0.9);
  };
  apply();
  // ชื่อยาวปานกลาง: ถ้าย่อลงอีกไม่มากแล้วจบได้ใน 2 บรรทัด จะอ่านเป็นก้อนสวยกว่า
  if (lines() > 2) {
    const start = t;
    while (lines() > 2 && t > start * 0.78 && full * t > min) {
      t -= 0.03;
      apply();
    }
    if (lines() > 2) {
      t = start;
      apply();
    }
  }
  while (lines() > maxLines && full * t > min) {
    t -= 0.03;
    apply();
  }
}

/** จัดชื่องานยาวก่อน แล้วย่อตัวอักษรทั้งกล่องทีละนิดถ้ายังเกินพื้นที่ (วัดจาก offsetHeight จึงไม่ถูก animation รบกวน) */
function fitSlide() {
  $$("[data-fit]", slideEl).forEach((box) => {
    const body = box.firstElementChild;
    let scale = 1;
    box.style.setProperty("--fit", scale);
    fitTitle(box);
    while (body.offsetHeight > box.clientHeight + 1 && scale > 0.5) {
      scale -= 0.04;
      box.style.setProperty("--fit", scale.toFixed(2));
    }
  });
}

/** แถบแก้ไขใต้สไลด์ (ซ่อนตอนเต็มจอ) */
function updateEditor() {
  const s = currentSlide();
  $$("[data-slide-only]", presenter).forEach((el) => { el.hidden = !s; });
  $("#editHint").hidden = !!s;
  $("#editHint").textContent = deck.items.length
    ? `มี ${deck.items.length} สไลด์งาน · ลากไฟล์มาวางเพื่อเพิ่ม`
    : "เพิ่มวิดีโอจากเครื่อง หรือลากหลายไฟล์มาวางพร้อมกัน · 1 ไฟล์ = 1 สไลด์";
  if (!s) return;
  editTitle.value = s.title;
  editDesc.value = s.description || "";
  roleBoxes.forEach((box) => { box.checked = s.roles.includes(box.value); });
  $$("#editOrient input").forEach((radio) => { radio.checked = radio.value === s.orientation; });
  $("#moveBackBtn").disabled = deck.index === 1;
  $("#moveNextBtn").disabled = deck.index === deck.items.length;
}

function showSlide(index, { autoplay = playback.autoplay, restart = true } = {}) {
  const total = deck.items.length + 1;
  deck.index = Math.min(Math.max(index, 0), total - 1);
  pauseVideos();
  const s = currentSlide();
  slideEl.innerHTML = s ? projectSlideHTML(s, deck.index) : coverSlideHTML();
  if (s && !s.failed) {
    s.video ||= createVideo(s);
    $(".frame", slideEl).append(s.video);
    if (restart) s.video.currentTime = 0;                // เปิดถึงสไลด์เมื่อไร วิดีโอเริ่มใหม่เสมอ
    if (autoplay) {                                      // เล่นเองทุกครั้งที่เปิดถึง หลังเอฟเฟกต์บนภาพจบ
      s.video.dataset.waiting = "1";
      playTimer = setTimeout(() => {
        if (presenter.hidden || currentSlide() !== s || !s.video) return;
        const { video } = s;
        delete video.dataset.waiting;
        video.play().catch(() => paintPlayState(video));   // เบราว์เซอร์ไม่ให้เล่นเอง: โชว์ปุ่มเล่นให้คลิก
      }, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : INTRO_MS);
    }
    paintPlayState(s.video);
  }
  slideEl.scrollTop = 0;
  $("#counter").textContent = `${pad(deck.index + 1)} / ${pad(total)}`;
  $("#progress").style.width = `${((deck.index + 1) / total) * 100}%`;
  $("#prevBtn").disabled = deck.index === 0;
  $("#nextBtn").disabled = deck.index === total - 1;
  updateEditor();
  cancelAnimationFrame(tickId);
  tick();
  const active = document.activeElement;
  if (!presenter.contains(active) || active.disabled || active.closest("[hidden]")) presenter.focus();
  fitSlide();
}

/** เลื่อนสไลด์ ถ้าอยู่สุดทางแล้วไม่ต้องเริ่มสไลด์เดิมใหม่ */
function goToSlide(index) {
  if (Math.min(Math.max(index, 0), deck.items.length) !== deck.index) showSlide(index);
}

function openPresenter(month) {
  if (!isAuthed() || !isMonthKey(month)) return;
  try { localStorage.setItem("presentMonth", month); } catch { /* ไม่จำค่าก็ได้ */ }
  closeModal();
  closeMenu();
  if (!decks.has(month)) decks.set(month, []);
  deck.month = month;
  deck.items = decks.get(month);
  $("#presTitle").textContent = `Monthly Report — ${monthLabel(month)}`;
  presenter.hidden = false;
  els.app.inert = true;
  document.body.classList.add("is-locked");
  presenter.append(toast);                               // ให้ Toast มองเห็นได้ตอน Fullscreen
  presenter.focus();
  showSlide(0);
  showSaveState();
}

let keepOpenOnFsExit = false;
let wasPresenterFs = false;
let pickerOpen = false;                                  // หน้าต่างเลือกไฟล์อาจทำให้หลุดจากเต็มจอ
let replaceTarget = null;                                // null = เพิ่มสไลด์ใหม่

function closePresenter() {
  if (presenter.hidden) return;
  presenter.hidden = true;
  pauseVideos();
  slideEl.classList.remove("is-drag");
  slideEl.replaceChildren();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  document.body.append(toast);
  els.app.inert = false;
  document.body.classList.remove("is-locked");
  els.presentBtn.focus();
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    keepOpenOnFsExit = true;                             // ออกจากเต็มจอด้วยปุ่ม = ยังอยู่ในโหมดพรีเซนต์
    document.exitFullscreen().catch(() => { keepOpenOnFsExit = false; });
  } else {
    presenter.requestFullscreen?.().catch(() => showToast("เบราว์เซอร์ไม่อนุญาตโหมดเต็มจอ"));
  }
}

if (!document.fullscreenEnabled) fsBtn.hidden = true;

document.addEventListener("fullscreenchange", () => {
  const current = document.fullscreenElement;
  fsBtn.textContent = current ? "Exit Fullscreen" : "Fullscreen";
  fsBtn.setAttribute("aria-pressed", String(!!current));
  // ตอนเต็มจอ เบราว์เซอร์ใช้ปุ่ม Esc เองและไม่ส่ง keydown มาให้ → ถือว่าผู้ใช้กดออก ปิดโหมดพรีเซนต์
  if (!current && wasPresenterFs && !keepOpenOnFsExit && !pickerOpen) closePresenter();
  if (!current) keepOpenOnFsExit = false;
  wasPresenterFs = current === presenter || (wasPresenterFs && !!current);
});

els.presentBtn.addEventListener("click", () => openPresenter(els.presentMonth.value));
$("#presClose").addEventListener("click", closePresenter);
fsBtn.addEventListener("click", toggleFullscreen);
$("#prevBtn").addEventListener("click", () => goToSlide(deck.index - 1));
$("#nextBtn").addEventListener("click", () => goToSlide(deck.index + 1));

/* ---------- ปุ่มและช่องแก้ไข ---------- */
function openPicker(target) {
  replaceTarget = target;
  pickerOpen = true;
  fileInput.multiple = !target;
  fileInput.value = "";
  fileInput.click();
}

$("#addBtn").addEventListener("click", () => openPicker(null));
$("#changeBtn").addEventListener("click", () => openPicker(currentSlide()));
fileInput.addEventListener("change", () => {
  pickerOpen = false;
  const files = [...fileInput.files];
  if (!files.length || presenter.hidden) return;
  if (!replaceTarget) addFiles(files);
  else if (replaceTarget === currentSlide()) replaceFile(replaceTarget, files[0]);
});
fileInput.addEventListener("cancel", () => { pickerOpen = false; });
["pointerdown", "keydown"].forEach((type) => presenter.addEventListener(type, () => { pickerOpen = false; }, true));

editTitle.addEventListener("input", () => {
  const s = currentSlide();
  if (!s) return;
  s.title = editTitle.value;
  saveDeck();
  $(".proj h2 .ttl", slideEl).textContent = s.title;          // แก้เฉพาะข้อความ วิดีโอเล่นต่อไม่สะดุด
  $(".proj__ghost", slideEl).innerHTML = ghostHTML(s.title);
  fitSlide();
});

editDesc.addEventListener("input", () => {
  const s = currentSlide();
  if (!s) return;
  s.description = editDesc.value;
  saveDeck();
  $(".proj .desc", slideEl).textContent = s.description.trim();
  applyLook(s);                                          // มี/ไม่มีคำอธิบาย ใช้ขนาดวิดีโอต่างกัน
});

$("#editRoles").addEventListener("change", () => {
  const s = currentSlide();
  if (!s) return;
  s.roles = roleBoxes.filter((box) => box.checked).map((box) => box.value);
  saveDeck();
  $(".roles", slideEl).innerHTML = rolesHTML(s);
  fitSlide();
});

/** วาดสไลด์ใหม่ (animation เล่นอีกรอบ) ถ้าวิดีโอกำลังเล่นอยู่ให้เล่นต่อ */
function redrawSlide() {
  const video = currentSlide()?.video;
  const playing = video && !video.paused;
  showSlide(deck.index, { autoplay: false, restart: false });   // คงตำแหน่งและสถานะเล่น/หยุดเดิมไว้
  if (playing) video.play().catch(() => {});
}

$("#editOrient").addEventListener("change", (e) => {
  const s = currentSlide();
  if (!s) return;
  s.chosen = s.orientation = e.target.value;
  saveDeck();
  redrawSlide();
});

$("#shuffleBtn").addEventListener("click", () => {
  const s = currentSlide();
  if (!s) return;
  s.layouts[s.orientation] = randomLayout(s.orientation, s.layouts[s.orientation]);
  s.transition = randomFrom(TRANSITIONS, s.transition);
  saveDeck();
  redrawSlide();
});

function moveSlide(step) {
  const from = deck.index - 1;
  const to = from + step;
  if (from < 0 || to < 0 || to >= deck.items.length) return;
  deck.items.splice(to, 0, ...deck.items.splice(from, 1));
  saveDeck();
  showSlide(to + 1, { restart: false });
}
$("#moveBackBtn").addEventListener("click", () => moveSlide(-1));
$("#moveNextBtn").addEventListener("click", () => moveSlide(1));

$("#removeBtn").addEventListener("click", () => {
  const s = currentSlide();
  if (!s) return;
  releaseVideo(s);
  deck.items.splice(deck.index - 1, 1);
  deleteFile(s.fileId);
  saveDeck();
  showSlide(Math.min(deck.index, deck.items.length));
});

/* ลากไฟล์มาวาง — ทำงานเฉพาะตอนเปิดโหมดพรีเซนต์ */
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");

presenter.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  slideEl.classList.add("is-drag");
});
presenter.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();                                    // กันเบราว์เซอร์เปิดไฟล์แทนหน้าเว็บ
  e.dataTransfer.dropEffect = "copy";
});
presenter.addEventListener("dragleave", (e) => {
  if (!presenter.contains(e.relatedTarget)) slideEl.classList.remove("is-drag");
});
presenter.addEventListener("drop", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  slideEl.classList.remove("is-drag");
  addFiles([...e.dataTransfer.files]);
});

// ยังบันทึกไม่เสร็จหรือบันทึกไม่ได้ → ให้เบราว์เซอร์ถามก่อนปิดหน้า
window.addEventListener("beforeunload", (e) => {
  if (!pendingWrites && !(saveFailed && allSlides().length)) return;
  e.preventDefault();
  e.returnValue = "";
});

new ResizeObserver(() => { if (!presenter.hidden) fitSlide(); }).observe(slideEl);
document.fonts?.ready.then(() => { if (!presenter.hidden) fitSlide(); });
buildPresentMonths();
restoreSlides();

/* =========================================================
   9) Events รวม + เริ่มทำงาน
   ========================================================= */
document.addEventListener("click", (e) => {
  const pill = e.target.closest(".pill");
  if (pill) {
    state.category = state.category === pill.dataset.value ? "" : pill.dataset.value;
    render();
    els.categories.scrollTo({ left: pill.offsetLeft - (els.categories.clientWidth - pill.offsetWidth) / 2, behavior: "smooth" });
  }
  const target = e.target.closest("[data-action]");
  if (target?.dataset.action !== "menu") {
    const inMenu = menu.contains(e.target);
    if (!inMenu) closeMenu();
    else if (e.target.closest(".menu__item:not(.is-disabled)")) closeMenu(true);
  }
  if (!target) return;
  const p = PROJECTS[Number(target.dataset.key)];
  switch (target.dataset.action) {
    case "open": openModal(p); break;
    case "menu": openMenu(target, p); break;
    case "sort": setSort(target.dataset.sort, state.sort === target.dataset.sort ? -state.dir : undefined); break;
    case "close-modal": closeModal(); break;
    case "copy": copyProject(p); break;
    case "copy-path": copyText(p.download_url, "คัดลอก path ไฟล์แล้ว"); break;
    case "folder": state.folder = target.dataset.folder; render(); $(".crumbs button")?.focus(); break;
    case "folder-back": state.folder = null; render(); break;
    case "reset": resetFilters(); break;
  }
});

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  if (!presenter.hidden) {
    const tag = e.target.tagName;
    if (e.target === editTitle || e.target === editDesc) {   // กำลังพิมพ์: Esc (และ Enter ในช่องชื่อ) = พิมพ์เสร็จ
      if (e.key === "Escape" || (e.key === "Enter" && e.target === editTitle)) { e.preventDefault(); presenter.focus(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); closePresenter(); return; }
    const onControl = tag === "BUTTON" || tag === "A" || tag === "VIDEO" || tag === "INPUT";   // Space บนวิดีโอ = เล่น/หยุด
    if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !onControl)) { e.preventDefault(); goToSlide(deck.index + 1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); goToSlide(deck.index - 1); }
    else if (e.key === "Home") { e.preventDefault(); goToSlide(0); }
    else if (e.key === "End") { e.preventDefault(); goToSlide(deck.items.length); }
    else if (e.key.toLowerCase() === "f" || e.code === "KeyF") { e.preventDefault(); toggleFullscreen(); }
    else return;
    e.stopPropagation();                                 // ลูกศรใช้เปลี่ยนสไลด์ ไม่ให้ตัวเล่นวิดีโอรับต่อ
    return;
  }

  if (!loginModal.hidden) { if (e.key === "Escape") closeLogin(); return; }
  if (!modal.hidden) { if (e.key === "Escape") closeModal(); return; }
  if (!menu.hidden && (e.key === "Escape" || e.key === "Tab")) { closeMenu(true); return; }

  if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); els.search.focus(); }
}, true);

async function init() {
  const data = await loadData();
  PROJECTS = data.projects;
  els.notice.textContent = data.warning;
  els.notice.hidden = !data.warning;
  buildMonthSelect();
  buildPills();
  render();
  openFromHash();
}

init();
