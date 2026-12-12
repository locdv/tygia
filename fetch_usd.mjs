import fs from "node:fs";

const date = new Date().toISOString().slice(0, 10);
const res = await fetch(`https://www.vietcombank.com.vn/api/exchangerates?date=${date}`, {
  headers: { Accept: "application/json" },
  signal: AbortSignal.timeout(30000), // tránh treo vô hạn
});
if (!res.ok) throw new Error(`VCB HTTP ${res.status}`);

const data = await res.json();
const usd = data.Data?.find(r => r.currencyCode === "USD");
if (!usd) throw new Error("Không tìm thấy USD");

const row = [data.Date.slice(0, 10), data.UpdatedDate, Number(usd.cash), Number(usd.transfer), Number(usd.sell)];
console.log(row.join(","));

// 1) Ghi lịch sử vào CSV trong repo
fs.mkdirSync("data", { recursive: true });
const file = "data/usd.csv";
if (!fs.existsSync(file)) fs.writeFileSync(file, "date,updated_at,cash,transfer,sell\n");
fs.appendFileSync(file, row.join(",") + "\n");

// 2) (Tuỳ chọn) đẩy lên Google Sheet qua web app Apps Script
if (process.env.SHEET_URL) {
  const out = await fetch(process.env.SHEET_URL, {
    method: "POST",
    body: JSON.stringify({
      secret: process.env.SHEET_SECRET,
      date: row[0], updatedAt: row[1], cash: row[2], transfer: row[3], sell: row[4],
    }),
  });
  console.log("Sheet:", out.status, await out.text());
}