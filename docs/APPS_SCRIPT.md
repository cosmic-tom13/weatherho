# Automatic 2 PM Google Sheet append — setup

The deployed 2 PM pull POSTs the assembled board to a Google Apps Script bound to
one evergreen spreadsheet. The script writes a **new dated tab** each day
(overwriting that tab if the day is re-run). No service-account keys required.

**Target spreadsheet (already created, owned by you):**
**WeatherHQ — KRDU Model Board (daily)**
https://docs.google.com/spreadsheets/d/1oVgpTuu3CiYhUcGOnqarpLXwMlFJHoYV_2FCdvFjQVc/edit

## One-time setup (~5 min)

### 1. Add the script to that sheet
Open the sheet → **Extensions → Apps Script** → delete any boilerplate → paste
the code below → replace `REPLACE_WITH_YOUR_SECRET` with a long random string of
your choosing (keep a copy) → **Save**.

```javascript
// WeatherHQ — daily Model Board writer. Bound to the "…(daily)" spreadsheet.
const SECRET = "REPLACE_WITH_YOUR_SECRET";

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.secret !== SECRET) {
      return json({ ok: false, error: "unauthorized" });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const name = String(body.tabName || "board");
    let sh = ss.getSheetByName(name);
    if (sh) sh.clear();
    else sh = ss.insertSheet(name, 0);
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(1); // newest day first

    const values = body.values || [];
    const width = values.reduce((w, r) => Math.max(w, r.length), 1);
    const grid = values.map((r) => {
      const c = r.slice();
      while (c.length < width) c.push("");
      return c;
    });
    if (grid.length) sh.getRange(1, 1, grid.length, width).setValues(grid);

    sh.getRange(1, 1).setFontWeight("bold").setFontSize(12); // title
    sh.getRange(2, 1).setFontColor("#666"); // run line
    sh.getRange(4, 1, 1, width).setFontWeight("bold").setWrap(true); // day headers
    // model-name column: bold + left aligned
    sh.getRange(1, 1, grid.length, 1).setFontWeight("bold").setHorizontalAlignment("left");
    // center the numbers (headers + data), leave the label column left
    sh.getRange(4, 2, grid.length - 3, width - 1).setHorizontalAlignment("center");
    // zebra-stripe the model rows
    const firstModel = 5, lastModel = grid.length - 2;
    for (let r = firstModel; r <= lastModel; r++) {
      sh.getRange(r, 1, 1, width).setBackground((r - firstModel) % 2 ? "#eef2f7" : "#ffffff");
    }
    // set the summary rows apart
    sh.getRange(lastModel + 1, 1, 1, width).setBackground("#e9f3ec").setFontWeight("bold"); // Consensus
    sh.getRange(lastModel + 2, 1, 1, width).setBackground("#fbecec").setFontWeight("bold"); // Spread
    sh.setFrozenRows(4);
    sh.setFrozenColumns(1);
    setLayout(sh, grid.length);
    return json({ ok: true, tab: name, rows: grid.length });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

// Fixed column widths (pixels) and single-height rows. Column A overflows rather
// than wrapping, so long model names never make a row taller.
function setLayout(sh, rows) {
  sh.setColumnWidth(1, 115); // A
  sh.setColumnWidths(2, 10, 55); // B-K
  sh.getRange(1, 1, rows, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  sh.setRowHeights(5, rows - 4, 21); // model, Consensus and Spread rows
}

// Open the spreadsheet on the newest dated tab. Google runs this for people
// with edit access, in a desktop browser.
function onOpen() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const newest = ss.getSheets()
    .filter((sh) => /^\d{4}-\d{2}-\d{2}$/.test(sh.getName()))
    .sort((a, b) => (a.getName() < b.getName() ? 1 : -1))[0];
  if (newest) ss.setActiveSheet(newest);
}

// Run once from the editor to give every existing tab the same widths.
function resizeAllTabs() {
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach((sh) => {
    const rows = sh.getLastRow();
    if (rows >= 8) setLayout(sh, rows); // skip empty/non-board tabs
  });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
```

### 2. Deploy it as a Web app
**Deploy → New deployment** → gear icon → **Web app**. Set:
- **Execute as:** Me
- **Who has access:** Anyone

Click **Deploy**, authorize when prompted, and **copy the Web app URL**
(looks like `https://script.google.com/macros/s/AKfyc…/exec`).

### 3. Add two env vars in Vercel
Vercel → project **weatherho** → **Settings → Environment Variables** (Production):
- `SHEETS_WEBHOOK_URL` = the Web app URL from step 2
- `SHEETS_WEBHOOK_SECRET` = the same secret from step 1

Save, then **redeploy** (Deployments → ⋯ → Redeploy) so the new env vars load.

### 4. Test it
Wait for the next 2 PM ET pull. A tab named for that date (e.g. `2026-07-22`)
should appear in the sheet with the full board, and each day's pull adds a fresh
one. Only the scheduled pull writes to the sheet: opening the dashboard,
**Refresh now** and `/api/cron/pull?force=1` leave it alone, so they can't
overwrite the 2 PM record. You can delete the empty default `Sheet1`.

## Updating the script later
Always update via **Deploy → Manage deployments → ✏️ edit the existing
deployment → Version: New version → Deploy**. This keeps the **same Web app URL**
so Vercel keeps working untouched. *"New deployment" mints a brand-new URL* — if
you use it, the pull keeps hitting the old code until you update
`SHEETS_WEBHOOK_URL` in Vercel.

## Reformat existing tabs (one-off)
To re-apply the current formatting (centered numbers, zebra rows, tinted
Consensus/Spread) to **every** tab — e.g. after changing the styling, or to bring
older tabs in line — paste this helper below `doPost`, then run it once from the
editor (function dropdown → `formatAllTabs` → ▶ Run). It changes appearance only,
never the data, and needs no redeploy.

```javascript
function formatAllTabs() {
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (sh) {
    const rows = sh.getLastRow(), width = sh.getLastColumn();
    if (rows < 8) return; // skip empty/non-board tabs
    sh.getRange(1,1).setFontWeight("bold").setFontSize(12);
    sh.getRange(2,1).setFontColor("#666");
    sh.getRange(4,1,1,width).setFontWeight("bold").setWrap(true);
    sh.getRange(1,1,rows,1).setFontWeight("bold").setHorizontalAlignment("left");
    sh.getRange(4,2,rows-3,width-1).setHorizontalAlignment("center");
    const firstModel = 5, lastModel = rows - 2;
    for (let r = firstModel; r <= lastModel; r++)
      sh.getRange(r,1,1,width).setBackground((r-firstModel)%2 ? "#eef2f7" : "#ffffff");
    sh.getRange(lastModel+1,1,1,width).setBackground("#e9f3ec").setFontWeight("bold");
    sh.getRange(lastModel+2,1,1,width).setBackground("#fbecec").setFontWeight("bold");
    sh.setFrozenRows(4); sh.setFrozenColumns(1); setLayout(sh, rows);
  });
}
```

## How it fits the code
- `lib/sheets.ts` — `boardToRows()` builds the grid (low/high, two-line day
  headers, Consensus/Spread), `mirrorBoardToSheet()` POSTs it. No-op and never
  throws when the env vars are absent, so the pull is unaffected until configured.
- `lib/runPull.ts` — calls `mirrorBoardToSheet(board)` after the scheduled 2 PM pull only.
