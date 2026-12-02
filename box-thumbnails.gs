/**
 * ดึงภาพปกจากลิงก์แชร์ Box (คอลัมน์ download_url) มาใส่คอลัมน์ thumbnail ของแท็บ Projects
 * วางไฟล์นี้ใน Google Sheet: Extensions → Apps Script (ดูวิธีใน README)
 */
const TAB_NAME = "Projects";
const BOX_LINK = /^https:\/\/([\w-]+\.)*box\.com\/s\/[\w-]+/i;

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Paultep")
    .addItem("ดึง thumbnail ของแถวที่ยังว่าง", "fillEmptyThumbnails")
    .addItem("ดึง thumbnail จาก Box ใหม่ทั้งหมด", "refreshBoxThumbnails")
    .addToUi();
}

function fillEmptyThumbnails() { fillThumbnails(false); }
function refreshBoxThumbnails() { fillThumbnails(true); }

/** refresh = true: เขียนทับภาพที่เคยดึงจาก Box (ใช้หลังอัปโหลดไฟล์เวอร์ชันใหม่) ภาพที่ใส่เองจะไม่ถูกแตะ */
function fillThumbnails(refresh) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_NAME);
  if (!sheet) throw new Error("ไม่พบแท็บ " + TAB_NAME);
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map((h) => String(h).trim().toLowerCase());
  const linkCol = headers.indexOf("download_url");
  const thumbCol = headers.indexOf("thumbnail");
  if (linkCol < 0 || thumbCol < 0) throw new Error("ต้องมีคอลัมน์ download_url และ thumbnail");

  const started = Date.now();
  let done = 0, failed = 0;
  for (let r = 1; r < values.length; r++) {
    if (Date.now() - started > 5 * 60 * 1000) break;            // Apps Script จำกัดเวลา 6 นาที รันซ้ำเพื่อทำต่อ
    const link = String(values[r][linkCol]).trim();
    const current = String(values[r][thumbCol]).trim();
    const fromBox = current.indexOf("box.com/representation/") >= 0;
    if (!BOX_LINK.test(link) || (current && !(refresh && fromBox))) continue;
    const image = boxThumbnail(link);
    if (image) { sheet.getRange(r + 1, thumbCol + 1).setValue(image); done++; }
    else failed++;
    Utilities.sleep(300);
  }
  SpreadsheetApp.getActive().toast("ใส่ภาพแล้ว " + done + " แถว" + (failed ? " · ดึงไม่ได้ " + failed + " แถว" : ""));
}

/** อ่านภาพตัวอย่าง (og:image) จากหน้าแชร์ของ Box ได้เฉพาะลิงก์ที่เปิดได้โดยไม่ต้อง login */
function boxThumbnail(link) {
  try {
    const res = UrlFetchApp.fetch(link, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return "";
    const match = res.getContentText().match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
    const url = match ? match[1].replace(/&amp;/g, "&") : "";
    return url.indexOf("/representation/") >= 0 ? url : "";
  } catch (err) {
    return "";
  }
}
