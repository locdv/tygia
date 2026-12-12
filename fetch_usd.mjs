import fs from "node:fs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36";
const today = new Date().toISOString().slice(0, 10);

// "25,840.00" | "25.840" | "25840" -> 25840
function toNum(s) {
  s = String(s).replace(/[^\d.,]/g, "").replace(/[.,]0{1,2}$/, "");
  return Number(s.replace(/[.,]/g, ""));
}

async function getVCB() {
  const res = await fetch(`https://www.vietcombank.com.vn/api/exchangerates?date=${today}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const usd = data.Data?.find(r => r.currencyCode === "USD");
  if (!usd) throw new Error("Không thấy USD");
  return {
    date: data.Date.slice(0, 10), bank: "VCB", updatedAt: data.UpdatedDate,
    cash: toNum(usd.cash), transfer: toNum(usd.transfer), sell: toNum(usd.sell),
  };
}

async function getAgribank() {
  const res = await fetch("https://www.agribank.com.vn/vn/ty-gia", {
    headers: { "User-Agent": UA, "Accept-Language": "vi-VN,vi;q=0.9" },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  // Tìm dòng <tr> chứa USD, bỏ thẻ HTML, lấy các số theo thứ tự cột
  const tr = (html.match(/<tr[\s\S]*?<\/tr>/gi) || []).find(r => /\bUSD\b/.test(r));
  if (!tr) throw new Error("Không thấy dòng USD (trang có thể tải bằng JavaScript)");
  const cells = [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
    .map(m => m[1].replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim());
  const nums = cells.map(toNum).filter(n => n > 1000); // bỏ cột chữ
  if (nums.length < 3) throw new Error("Không đọc đủ 3 giá: " + cells.join(" | "));
  return {
    date: today, bank: "AGRIBANK", updatedAt: new Date().toISOString(),
    cash: nums[0], transfer: nums[1], sell: nums[2],
  };
}

const rows = [];
let failed = 0;
for (const [name, fn] of [["VCB", getVCB], ["AGRIBANK", getAgribank]]) {
  try {
    const r = await fn();
    console.log(name, "OK:", r.cash, r.transfer, r.sell);
    rows.push(r);
  } catch (e) {
    console.error(name, "LỖI:", e.message);
    failed++;
  }
}

// 1) Ghi CSV chung, mỗi (ngày + ngân hàng) chỉ một dòng
if (rows.length) {
  fs.mkdirSync("data", { recursive: true });
  const file = "data/usd.csv";
  const header = "date,bank,updated_at,cash,transfer,sell";
  let lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : [header];
  for (const r of rows) {
    lines = lines.filter(l => !l.startsWith(`${r.date},${r.bank},`));
    lines.push([r.date, r.bank, r.updatedAt, r.cash, r.transfer, r.sell].join(","));
  }
  fs.writeFileSync(file, lines.join("\n") + "\n");
}

// 2) (Tuỳ chọn) đẩy lên Google Sheet
if (rows.length && process.env.SHEET_URL) {
  const out = await fetch(process.env.SHEET_URL, {
    method: "POST",
    body: JSON.stringify({ secret: process.env.SHEET_SECRET, rows }),
  });
  console.log("Sheet:", out.status, await out.text());
}

if (failed) process.exitCode = 1; // báo đỏ để bạn biết có nguồn lỗi