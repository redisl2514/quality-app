// 점검 기록을 양식 엑셀에 채워 넣기
/* global ExcelJS */
import { colPx, rowPx, defaultLayout } from "./template.js";

const EMU_PER_PX = 9525;
const PAD = 1;          // 사진 칸 테두리가 가려지지 않도록 남기는 여백(px)
const IMG_SCALE = 3;    // 칸 크기 대비 사진 해상도 배율 (확대/인쇄 대비)

const clone = (o) => JSON.parse(JSON.stringify(o || {}));

// 사진을 칸 비율에 맞게 가운데 기준으로 잘라 칸을 가득 채우는 JPEG(base64)로 변환
async function coverImage(blob, w, h) {
  const bmp = await createImageBitmap(blob);
  const target = w / h;
  let sw = bmp.width, sh = bmp.height;
  if (sw / sh > target) sw = sh * target; else sh = sw / target;
  const sx = (bmp.width - sw) / 2, sy = (bmp.height - sh) / 2;
  const scale = Math.max(1, Math.min(IMG_SCALE, sw / w));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL("image/jpeg", 0.85);
}

async function placePhoto(wb, ws, box, blob) {
  let boxW = 0, boxH = 0;
  for (let c = box.left; c <= box.right; c++) boxW += colPx(ws, c);
  for (let r = box.top; r <= box.bottom; r++) boxH += rowPx(ws, r);
  const w = Math.round(boxW - PAD * 2), h = Math.round(boxH - PAD * 2);
  const id = wb.addImage({ base64: await coverImage(blob, w, h), extension: "jpeg" });
  // 사진의 네 모서리를 칸 경계에 고정 → 화면/인쇄 어디서든 칸을 정확히 채움
  ws.addImage(id, {
    tl: { nativeCol: box.left - 1, nativeColOff: PAD * EMU_PER_PX, nativeRow: box.top - 1, nativeRowOff: PAD * EMU_PER_PX },
    br: {
      nativeCol: box.right - 1, nativeColOff: Math.round((colPx(ws, box.right) - PAD) * EMU_PER_PX),
      nativeRow: box.bottom - 1, nativeRowOff: Math.round((rowPx(ws, box.bottom) - PAD) * EMU_PER_PX),
    },
    editAs: "oneCell",
  });
}

// 사진 시트 내용을 모두 비움 (열 너비·인쇄 설정 등 시트 설정은 유지)
function clearSheet(ws) {
  for (const m of Object.values(ws._merges || {})) {
    const x = m.model || m;
    ws.unMergeCells(x.top, x.left, x.bottom, x.right);
  }
  const last = ws.rowCount;
  for (let r = 1; r <= last; r++) {
    const row = ws.getRow(r);
    row.height = undefined;
    row.eachCell({ includeEmpty: true }, (cell) => { cell.value = null; cell.style = {}; });
  }
}

function fillRange(ws, top, left, bottom, right, style, value) {
  for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) ws.getCell(r, c).style = clone(style);
  if (bottom > top || right > left) ws.mergeCells(top, left, bottom, right);
  ws.getCell(top, left).value = value;
}

function drawBox(ws, top, left, bottom, right, edge) {
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) {
      const border = {};
      if (r === top) border.top = edge;
      if (r === bottom) border.bottom = edge;
      if (c === left) border.left = edge;
      if (c === right) border.right = edge;
      ws.getCell(r, c).style = Object.keys(border).length ? { border: clone(border) } : {};
    }
  }
}

// 구역 배치를 줄 단위로 나눔: 양식에서 같은 줄이던 구역은 같은 줄, 너무 넓으면 다음 줄로
function bandsOf(sections, maxPerLine) {
  const bands = [];
  for (const sec of sections) {
    const n = sec.slots.length;
    if (!n) continue;
    const w = Math.min(n, maxPerLine);
    const cur = bands[bands.length - 1];
    if (cur && cur.band === sec.band && cur.width + w <= maxPerLine) { cur.secs.push(sec); cur.width += w; }
    else bands.push({ band: sec.band, width: w, secs: [sec] });
  }
  return bands;
}

/** 사진 시트를 점검 기록의 사진 배치대로 다시 그림. 서식은 양식 시트(src)에서 가져옴 */
async function renderPhotoSheet(wb, ws, ps, layout, getPhoto, onProgress, src = ws, label = {}) {
  const g = ps.geom;
  const st = {
    header: clone(src.getCell(ps.styles.header).style),
    label: clone(src.getCell(ps.styles.label).style),
  };
  const edgeOf = (b = {}) => clone(b.left || b.top || b.right || b.bottom || { style: "thin", color: { argb: "FF000000" } });
  const edge = edgeOf(src.getCell(ps.styles.box).style?.border);
  // 병합 칸은 첫 칸에만 테두리 일부가 있을 수 있으므로 네 변 테두리를 모두 채움
  for (const s of [st.header, st.label]) {
    const e = edgeOf(s.border);
    s.border = { top: e, left: e, bottom: e, right: e };
  }
  if (label.size) st.label.font = { ...(st.label.font || {}), size: label.size };
  const labelH = label.height || g.labelH;

  clearSheet(ws);
  const jobs = [];
  let row = g.startRow, maxCol = g.startCol;
  for (const band of bandsOf(layout.sections, g.maxPerLine)) {
    let col = g.startCol, lines = 1;
    for (const sec of band.secs) {
      const per = Math.min(sec.slots.length, g.maxPerLine);
      const width = per * g.boxCols;
      fillRange(ws, row, col, row + g.headerRows - 1, col + width - 1, st.header, sec.title);
      sec.slots.forEach((slot, i) => {
        const line = Math.floor(i / per), k = i % per;
        const lr = row + g.headerRows + line * (1 + g.boxRows);
        const c0 = col + k * g.boxCols, c1 = c0 + g.boxCols - 1;
        fillRange(ws, lr, c0, lr, c1, st.label, slot.label);
        const box = { top: lr + 1, left: c0, bottom: lr + g.boxRows, right: c1 };
        drawBox(ws, box.top, box.left, box.bottom, box.right, edge);
        jobs.push({ slot, box });
      });
      lines = Math.max(lines, Math.ceil(sec.slots.length / per));
      col += width;
    }
    maxCol = Math.max(maxCol, col - 1);
    for (let i = 0; i < g.headerRows; i++) ws.getRow(row + i).height = g.headerH;
    for (let l = 0; l < lines; l++) {
      const lr = row + g.headerRows + l * (1 + g.boxRows);
      ws.getRow(lr).height = labelH;
      for (let r = lr + 1; r <= lr + g.boxRows; r++) ws.getRow(r).height = g.boxH;
    }
    row += g.headerRows + lines * (1 + g.boxRows);
    ws.getRow(row).height = g.gapH;
    row += 1;
  }

  let done = 0;
  for (const { slot, box } of jobs) {
    const blob = await getPhoto(ps.name, slot.id);
    if (blob) await placePhoto(wb, ws, box, blob);
    onProgress?.(++done / jobs.length);
  }

  // 인쇄: 그린 영역 전체, 페이지 너비에 맞춤
  ws.pageSetup.printArea = `A1:${ws.getColumn(maxCol + 1).letter}${Math.max(row - 1, 1)}`;
  ws.pageSetup.fitToPage = true;
  ws.pageSetup.fitToWidth = 1;
  ws.pageSetup.fitToHeight = 0;
}

/**
 * @param templateBuf 양식 xlsx (ArrayBuffer)
 * @param model parseTemplate 결과
 * @param rec 점검 기록
 * @param getPhoto (sheetName, slotId) => Promise<Blob|undefined>
 */
export async function buildWorkbook(templateBuf, model, rec, getPhoto, onProgress) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(templateBuf);

  // 1) 체크리스트 시트
  const cl = model.checklist;
  const ws = cl.sheet && wb.getWorksheet(cl.sheet);
  if (ws) {
  for (const [key, f] of Object.entries(cl.fields)) {
    const v = (rec.info[key] || "").trim();
    if (v) ws.getCell(f.addr).value = `${f.prefix} ${v}`;
  }
  for (const item of cl.items) {
    const a = rec.answers[item.row] || {};
    const set = (col, v) => {
      const cell = ws.getCell(item.row, col);
      cell.value = v || null;
      if (!v) return;
      // 서식 객체는 여러 칸이 공유하므로 복사본을 만든 뒤 바꿔야 다른 칸에 번지지 않음
      const style = clone(cell.style);
      if (v === "NG") style.font = { ...(style.font || {}), bold: true, color: { argb: "FFE00000" } };
      if (col === cl.cols.action || col === cl.cols.note) {
        style.alignment = { ...(style.alignment || {}), wrapText: true, vertical: "middle" };
      }
      cell.style = style;
    };
    set(cl.cols.c1, a.c1);
    set(cl.cols.c2, a.c2);
    set(cl.cols.action, a.action);
    set(cl.cols.note, a.note);
  }
  // 양식의 인쇄 영역이 마지막 점검 항목보다 짧으면 항목이 인쇄에서 빠지므로 늘려줌
  const lastRow = Math.max(...cl.items.map((it) => it.row));
  const pa = ws.pageSetup.printArea;
  const m = pa && pa.match(/^(.*:\$?[A-Z]+\$?)(\d+)$/);
  if (m && Number(m[2]) < lastRow) ws.pageSetup.printArea = m[1] + lastRow;
  }

  // 2) 사진 시트: 기록의 사진 시트마다 양식 시트 설정을 복사한 새 시트를 만들어 그리고, 양식 시트는 지움
  const bases = model.photoSheets.map((ps) => wb.getWorksheet(ps.name)).filter(Boolean);
  bases.forEach((b, i) => { b.name = `__base${i}`; }); // 같은 이름의 새 시트를 만들 수 있게 비켜 둠
  const used = new Set(wb.worksheets.map((s) => s.name.toLowerCase()));
  const sheets = rec.sheets || [];
  for (const [i, sh] of sheets.entries()) {
    const ps = model.photoSheets.find((p) => p.name === sh.base);
    const src = ps && bases[model.photoSheets.indexOf(ps)];
    if (!src) continue;
    const ws2 = wb.addWorksheet(uniqueName(sheetName(ps, sh.name), used), {
      properties: clone(src.properties), pageSetup: clone(src.pageSetup), headerFooter: clone(src.headerFooter),
      views: (src.views || []).map((v) => ({ ...clone(v), tabSelected: false })),
    });
    (src.columns || []).forEach((c, k) => { if (c.width) ws2.getColumn(k + 1).width = c.width; });
    const layout = rec.layouts?.[sh.id] || defaultLayout(ps, rec.captions?.[sh.id]);
    await renderPhotoSheet(wb, ws2, ps, layout, (_, slotId) => getPhoto(sh.id, slotId),
      (p) => onProgress?.((i + p) / sheets.length), src,
      rec.kind === "equip" ? { height: 40, size: 18 } : {}); // 설비 사진: 사진 칸 제목(회색 줄)을 크게
  }
  bases.forEach((b) => wb.removeWorksheet(b.id));
  // 시트를 지운 뒤 선택 탭 번호가 범위를 벗어나면 Excel이 파일을 열지 못하므로 첫 시트로 맞춤
  wb.views = (wb.views?.length ? wb.views : [{}]).map((v) => ({ ...v, activeTab: 0, firstSheet: 0 }));
  wb.worksheets.forEach((s, i) => { s.views = (s.views || []).map((v) => ({ ...v, tabSelected: i === 0 })); });
  return wb.xlsx.writeBuffer();
}

/**
 * 지적 사항: 양식 11행을 본보기로 지적 사항 수만큼 행을 만들어 채움 (양식의 12행 이후 빈 행은 지움)
 * @param getPhoto (issueId, "photo"|"fix") => Promise<Blob|undefined>
 */
export async function buildIssueWorkbook(templateBuf, rec, getPhoto, onProgress) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(templateBuf);
  const ws = wb.worksheets[0];
  const i = rec.info, d = (i.date || "").replace(/-/g, ".");
  ws.getCell("C4").value = `■ 공장 / 장비명: ${i.equipment || ""}`;
  ws.getCell("C5").value = `■ 장비 Maker: ${i.maker || ""}`;
  ws.getCell("C6").value = `■ 심사일자: ${d}`;
  ws.getCell("C7").value = `■ Maker 담당자: ${i.makerPerson || ""}`;
  ws.getCell("C8").value = `■ V-ONE Tech 담당부서 / Eng'r: ${i.inspector || ""}`;

  const list = rec.issues || [];
  const n = Math.max(1, list.length);
  // 한 번에 여러 행을 지우면 ExcelJS 4.4가 아무것도 지우지 않아서 한 행씩 지움
  for (let r = ws.rowCount; r >= 12; r--) ws.spliceRows(r, 1);
  if (n > 1) ws.duplicateRow(11, n - 1, true);
  for (let k = 0; k < n; k++) {
    const r = 11 + k, it = list[k];
    ws.getCell(r, 3).value = k + 1;
    ws.getCell(r, 4).value = it?.item || null;
    ws.getCell(r, 6).value = `- 현상 : ${it?.symptom || ""}\n- 원인 : ${it?.cause || ""}`;
    ws.getCell(r, 7).value = it?.fix || null;
    ws.getCell(r, 9).value = null;
    if (!it) continue;
    for (const [col, kind] of [[5, "photo"], [8, "fix"]]) {
      const blob = await getPhoto(it.id, kind);
      if (blob) await placePhoto(wb, ws, { top: r, left: col, bottom: r, right: col }, blob);
    }
    onProgress?.((k + 1) / n);
  }
  return wb.xlsx.writeBuffer();
}

// 엑셀 시트 이름: 양식 이름의 괄호 안을 바꿈 (사진유첨(AOI_장비) → 사진유첨(1호기)). 엑셀 금지 문자·31자 제한 처리
export function sheetName(ps, name) {
  const n = (name || ps.title).replace(/[\\/?*[\]:]/g, "_").trim();
  return (/\([^)]*\)/.test(ps.name) ? ps.name.replace(/\([^)]*\)/, `(${n})`) : n).trim().slice(0, 31);
}
function uniqueName(name, used) {
  let out = name;
  for (let k = 2; used.has(out.toLowerCase()); k++) out = `${name.slice(0, 31 - String(k).length - 1)}_${k}`;
  used.add(out.toLowerCase());
  return out;
}

export function exportFileName(rec) {
  const clean = (s) => (s || "").replace(/[\\/:*?"<>|]/g, "_").trim();
  return `${{ equip: "설비사진", issue: "지적사항" }[rec.kind] || "포장점검"}_${clean(rec.info.equipment) || "미입력"}_${clean(rec.info.date)}.xlsx`;
}
