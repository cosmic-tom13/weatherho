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
    sh.autoResizeColumns(1, width);
    return json({ ok: true, tab: name, rows: grid.length });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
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
Open the live dashboard and click **Refresh now** (or hit
`/api/cron/pull?force=1`). A tab named for today's date (e.g. `2026-07-22`)
should appear in the sheet with the full board. From then on the 2 PM cron adds
a fresh dated tab automatically. You can delete the empty default `Sheet1`.

## How it fits the code
- `lib/sheets.ts` — `boardToRows()` builds the grid (low/high, two-line day
  headers, Consensus/Spread), `mirrorBoardToSheet()` POSTs it. No-op and never
  throws when the env vars are absent, so the pull is unaffected until configured.
- `lib/runPull.ts` — calls `mirrorBoardToSheet(board)` after each pull.
