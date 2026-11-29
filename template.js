// 엑셀 양식 분석: 첫 시트 = 체크리스트, 나머지 시트 = 사진 첨부 칸
/* global ExcelJS */

export const MODEL_VER = 4; // 분석 결과 구조가 바뀌면 올림 (저장된 양식을 다시 분석)

const MDW = 8; // '맑은 고딕 11' 기준 글자 폭(px). 열 너비 9 = 72px
export function colPx(ws, c) {
  const w = ws.getColumn(c).width ?? ws.properties.defaultColWidth ?? 8.43;
  return Math.trunc(((256 * w + Math.trunc(128 / MDW)) / 256) * MDW);
}
export function rowPx(ws, r) {
  const h = ws.getRow(r).height ?? ws.properties.defaultRowHeight ?? 15;
  return (h * 96) / 72;
}

export function cellValueText(v) {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return cellValueText(v.result);
    if (v.text != null) return String(v.text);
  }
  return String(v);
}

function cellText(ws, r, c) {
  let cell = ws.getCell(r, c);
  if (cell.isMerged && cell.master) cell = cell.master;
  return cellValueText(cell.value).trim();
}

function mergeRanges(ws) {
  return Object.values(ws._merges || {}).map((m) => {
    const x = m.model || m;
    return { top: x.top, left: x.left, bottom: x.bottom, right: x.right };
  });
}

const FIELD_KEYS = { 장비명: "equipment", 담당자: "inspector", 일자: "date" };

function parseChecklist(ws) {
  let hr = 0, ic = 0;
  ws.eachRow((row, r) => {
    row.eachCell((cell, c) => {
      if (!hr && cellValueText(cell.value).replace(/\s/g, "") === "검사항목") { hr = r; ic = c; }
    });
  });
  if (!hr) throw new Error(`첫 번째 시트(${ws.name})에서 '검사 항목' 머리글을 찾지 못했습니다.`);

  const fields = {};
  for (let r = 1; r < hr; r++) {
    ws.getRow(r).eachCell((cell) => {
      const t = cellValueText(cell.value).trim();
      const m = t.match(/^(장비명|담당자|일자)\s*:/);
      if (m) fields[FIELD_KEYS[m[1]]] = { addr: cell.address, prefix: m[0] };
    });
  }

  const items = [];
  for (let r = hr + 1; r <= ws.rowCount; r++) {
    const text = cellText(ws, r, ic);
    if (!text) continue;
    items.push({
      row: r,
      category: cellText(ws, r, ic - 1).replace(/\s*\n\s*/g, " ") || "기타",
      text,
    });
  }
  return {
    sheet: ws.name,
    title: cellText(ws, 2, 2) || ws.name,
    cols: { c1: ic + 1, c2: ic + 2, action: ic + 3, note: ic + 4 },
    fields,
    items,
  };
}

function parsePhotoSheet(ws) {
  const merges = mergeRanges(ws);
  const boxes = merges
    .filter((m) => m.bottom - m.top + 1 >= 5 && m.right - m.left + 1 >= 3 && !cellText(ws, m.top, m.left))
    .sort((a, b) => a.top - b.top || a.left - b.left);
  if (!boxes.length) return null;

  const inBox = (r, c) => boxes.some((b) => r >= b.top && r <= b.bottom && c >= b.left && c <= b.right);
  const mergeAt = (r, c) =>
    merges.find((m) => r >= m.top && r <= m.bottom && c >= m.left && c <= m.right) ||
    { top: r, left: c, bottom: r, right: c };

  // 사진 칸마다 바로 위 '칸 제목'과 그 위 '구역 제목'을 찾음
  const sections = [];
  const hdrOf = new Map(); // 사진 칸 → 구역 제목
  for (const b of boxes) {
    const lr = b.top - 1;
    if (lr < 2) continue;
    let hdr = null;
    for (let r = lr - 1; r >= 1; r--) {
      if (inBox(r, b.left)) {
        // 바로 위가 사진 칸이면 칸 제목이 있을 때만 같은 구역의 다음 줄 (설비 Check 사진 1~21). 제목 없는 칸은 여분으로 제외
        if (cellText(ws, lr, b.left)) hdr = hdrOf.get(boxes.find((x) => r >= x.top && r <= x.bottom && b.left >= x.left && b.left <= x.right)) || null;
        break;
      }
      const t = cellText(ws, r, b.left);
      if (t) { hdr = { ...mergeAt(r, b.left), title: t.replace(/\s*\n\s*/g, " ") }; break; }
    }
    if (!hdr) continue; // 구역 제목 범위 밖의 여분 칸은 제외
    hdrOf.set(b, hdr);
    const key = `${hdr.top}:${hdr.left}`;
    let sec = sections.find((s) => s.key === key);
    if (!sec) sections.push((sec = { key, title: hdr.title, band: hdr.top, hdr, slots: [] }));
    const lm = mergeAt(lr, b.left);
    sec.slots.push({
      ...b, id: ws.getCell(b.top, b.left).address,
      label: cellText(ws, lr, b.left), labelKey: `${lm.top}:${lm.left}`, labelAddr: ws.getCell(lm.top, lm.left).address,
    });
  }
  if (!sections.length) return null;
  sections.sort((a, b) => a.band - b.band || a.hdr.left - b.hdr.left);

  // 칸 제목 하나를 사진 여러 장이 같이 쓰면 (1), (2) 번호, 제목 없는 칸은 '사진 n'
  for (const sec of sections) {
    const groups = {};
    sec.slots.forEach((s) => { (groups[s.labelKey] ||= []).push(s); });
    sec.slots.forEach((s, i) => {
      if (!s.label) s.label = `사진 ${i + 1}`;
      else if (groups[s.labelKey].length > 1) s.label = `${s.label} (${groups[s.labelKey].indexOf(s) + 1})`;
    });
  }

  // 엑셀에 다시 그릴 때 쓸 크기/서식 정보 (첫 구역, 첫 칸 기준)
  const s0 = sections[0], b0 = s0.slots[0];
  const rowH = (r) => ws.getRow(r).height ?? ws.properties.defaultRowHeight ?? 15;
  let w = 0, h = 0;
  for (let c = b0.left; c <= b0.right; c++) w += colPx(ws, c);
  for (let r = b0.top; r <= b0.bottom; r++) h += rowPx(ws, r);
  const perRow = {}; // 한 줄(같은 행에서 시작하는 사진 칸)에 들어가는 칸 수
  sections.forEach((s) => s.slots.forEach((x) => { perRow[x.top] = (perRow[x.top] || 0) + 1; }));
  const geom = {
    startRow: s0.hdr.top,
    startCol: Math.min(...sections.flatMap((s) => s.slots.map((x) => x.left))),
    headerRows: s0.hdr.bottom - s0.hdr.top + 1,
    boxCols: b0.right - b0.left + 1,
    boxRows: b0.bottom - b0.top + 1,
    headerH: rowH(s0.hdr.top),
    labelH: rowH(b0.top - 1),
    boxH: rowH(b0.top),
    gapH: rowH(b0.bottom + 1),
    maxPerLine: Math.max(...Object.values(perRow)),
  };
  const styles = {
    header: ws.getCell(s0.hdr.top, s0.hdr.left).address,
    label: b0.labelAddr,
    box: b0.id,
  };

  const m = ws.name.match(/\(([^)]*)\)/);
  return {
    name: ws.name,
    title: (m ? m[1] : ws.name).trim(),
    ratio: +(w / h).toFixed(4),
    geom, styles,
    sections: sections.map((s) => ({
      id: `t${s.key.replace(":", "_")}`, title: s.title, band: s.band,
      slots: s.slots.map((x) => ({ id: x.id, label: x.label })),
    })),
  };
}

// 점검 기록별 사진 배치의 기본값 (양식 그대로). 예전 버전에서 바꾼 사진 설명이 있으면 반영
export function defaultLayout(ps, captions = {}) {
  return {
    sections: ps.sections.map((s) => ({
      id: s.id, title: s.title, band: s.band,
      slots: s.slots.map((x) => ({ id: x.id, label: captions[x.id] || x.label })),
    })),
  };
}

export async function parseTemplate(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = wb.worksheets;
  if (!sheets.length) throw new Error("시트가 없는 엑셀 파일입니다.");
  const checklist = parseChecklist(sheets[0]);
  const photoSheets = sheets.slice(1).map(parsePhotoSheet).filter(Boolean);
  return { checklist, photoSheets };
}

// 체크리스트 없이 사진 시트만 있는 양식 (설비 Check 사진)
export async function parsePhotoBook(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return { checklist: { items: [] }, photoSheets: wb.worksheets.map(parsePhotoSheet).filter(Boolean) };
}
