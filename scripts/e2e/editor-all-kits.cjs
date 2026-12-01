// Editor walkthrough on every local kit page. Needs a temporary harness page
// (/zz-editor?f=<file>, kit JSON in public/zz-kits/, /zz- paths skipped by the
// middleware) running on :3200 — see PROGRESS.md Phase 2. Do not commit the harness.
const { chromium } = require('playwright');
const BASE = 'http://localhost:3200';
const SHOTS = process.argv[2];
(async () => {
  const pages = await (await fetch(BASE + '/zz-kits/index.json')).json();
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
  await ctx.route(u => !u.href.startsWith(BASE), r => r.abort());
  const summary = { pages: 0, loadErrors: [], interact: { ok: 0, fail: [] } };
  for (const [i, f] of pages.entries()) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    const errs = []; let stage = 'load';
    p.on('pageerror', e => errs.push(e.message.slice(0, 160)));
    p.on('dialog', d => d.dismiss());
    try {
      await p.goto(`${BASE}/zz-editor?f=${encodeURIComponent(f)}`, { waitUntil: 'domcontentloaded' });
      await p.waitForSelector('[data-testid=canvas]');
      const canvas = async () => {
        for (let k = 0; k < 40; k++) {
          const fr = p.mainFrame().childFrames()[0];
          if (fr && (await fr.$('#sf-label').catch(() => null)) && (await fr.$('[data-id]').catch(() => null))) return fr;
          await p.waitForTimeout(250);
        }
        const fr = p.frames().filter(x => x !== p.mainFrame());
        const st = [];
        for (const x of fr) st.push(x.url() + ':' + x.isDetached() + ':' + (await x.evaluate(() => document.readyState + '/' + document.body?.children.length).catch(e => 'E ' + e.message.slice(0, 40))));
        const sd = await p.$eval('[data-testid=canvas]', i => i.srcdoc.length).catch(() => 'none');
        throw new Error('canvas never showed elements at ' + stage + ' frames=' + JSON.stringify(st) + ' srcdoc=' + sd);
      };
      const frame = await canvas();
      const ids = await frame.$$eval('[data-id]', els => els.length);
      summary.pages++;
      const warn = await p.$('text=could not be drawn');
      if (warn) errs.push('render warning: ' + (await warn.innerText()).slice(0, 120));

      const extra = [];
      // (a) Focusing a text block's rich text and leaving must not create a change.
      stage = 'rich text blur';
      const teLoc = frame.locator('[data-widget_type="text-editor.default"]:visible').first();
      if (await teLoc.count()) {
        await teLoc.dispatchEvent('click');
        const rt = p.locator('[data-testid=properties] [role=textbox]');
        await rt.waitFor();
        await rt.click();
        await p.locator('[data-testid=properties] .truncate.text-sm.font-medium').first().click();
        await p.waitForTimeout(200);
        extra.push(['focus+blur rich text leaves page unchanged', await p.locator('button:has-text("Save")').isDisabled()]);
        extra.push(['no undo step from focus+blur', await p.locator('button[aria-label=Undo]').isDisabled()]);
      }

      // Interaction test on the first heading
      stage = 'heading';
      const hLoc = (await canvas()).locator('[data-widget_type="heading.default"]:visible').first();
      const h = (await hLoc.count()) ? await hLoc.elementHandle() : null;
      if (h) {
        const hid = await h.getAttribute('data-id');
        const before = (await h.innerText()).trim();
        await h.click();
        const ta = p.locator('[data-testid=properties] [data-field="title"] textarea');
        await ta.waitFor();
        const panelVal = await ta.inputValue();
        const steps = [];
        steps.push(['panel shows real heading text', panelVal.trim().length > 0 && before.replace(/\s+/g,' ').toLowerCase().includes(panelVal.replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim().slice(0, 10).toLowerCase())]);
        await ta.click(); await ta.press('End'); await p.keyboard.type(' XYZ', { delay: 30 });
        steps.push(['textbox keeps typing', (await ta.inputValue()).endsWith(' XYZ')]);
        await p.waitForTimeout(700);
        stage = 'after typing'; const f2 = await canvas();
        const after = await f2.$eval(`[data-id="${hid}"]`, e => e.innerText).catch(() => '');
        steps.push(['canvas shows the edit', after.toUpperCase().includes('XYZ')]);
        steps.push(['heading still selected after re-render', await f2.$eval(`[data-id="${hid}"]`, e => e.classList.contains('sf-selected')).catch(() => false)]);
        // undo (button) -> one step removes whole typing
        await p.click('button[aria-label=Undo]');
        steps.push(['undo restores in one step', (await ta.inputValue()) === panelVal]);
        await p.click('button[aria-label=Redo]');
        steps.push(['redo re-applies', (await ta.inputValue()).endsWith(' XYZ')]);
        // duplicate
        await p.click('button[aria-label=Duplicate]');
        await p.waitForTimeout(700);
        stage = 'after duplicate'; const f3 = await canvas();
        const ids2 = await f3.$$eval('[data-id]', els => els.length);
        const dupIds = await f3.$$eval('[data-id]', els => { const s = els.map(e => e.getAttribute('data-id')); return s.length - new Set(s).size; });
        steps.push(['duplicate adds element', ids2 === ids + 1]);
        steps.push(['no duplicate ids', dupIds === 0]);
        // delete the copy
        await p.click('button[aria-label=Delete]');
        await p.waitForTimeout(700);
        stage = 'after delete'; const f4 = await canvas();
        steps.push(['delete removes it', (await f4.$$eval('[data-id]', els => els.length)) === ids]);
        // save
        const saveBtn = p.locator('button:has-text("Save")');
        await saveBtn.click();
        await p.waitForTimeout(300);
        const saved = await p.evaluate(() => JSON.stringify(window.__saved || null));
        steps.push(['save sends edited tree', saved.includes('XYZ')]);
        steps.push(['clean after save', await saveBtn.isDisabled()]);
        // (b) Shortcuts work while focus is inside the canvas.
        stage = 'shortcuts';
        let fk = await canvas();
        const n0 = await fk.$$eval('[data-id]', els => els.length);
        await fk.locator(`[data-id="${hid}"]`).click();
        await p.keyboard.press('Delete');
        await p.waitForTimeout(700);
        fk = await canvas();
        const n1 = await fk.$$eval('[data-id]', els => els.length);
        steps.push(['Delete key after canvas click removes element', n1 < n0]);
        await p.keyboard.press('Control+z');
        await p.waitForTimeout(700);
        fk = await canvas();
        steps.push(['Ctrl+Z after canvas click restores it', (await fk.$$eval('[data-id]', els => els.length)) === n0]);
        // (c) Backspace in Preview does nothing.
        await fk.locator(`[data-id="${hid}"]`).click();
        await p.click('button:has-text("Preview")');
        await p.waitForTimeout(300);
        await p.keyboard.press('Backspace');
        await p.waitForTimeout(700);
        fk = await canvas();
        steps.push(['Backspace in Preview deletes nothing', (await fk.$$eval('[data-id]', els => els.length)) === n0]);
        await p.click('button:has-text("Back to editing")');
        steps.push(...extra);
        const failed = steps.filter(s => !s[1]).map(s => s[0]);
        if (failed.length) summary.interact.fail.push({ f, failed }); else summary.interact.ok++;
        if (i === 0 || f.includes('creato__templates__home') || f.includes('digicy-digital-agency-elementor-template-kit__home')) {
          await p.screenshot({ path: `${SHOTS}/editor-${f.replace('.json','').slice(0,60)}.png` });
        }
      }
    } catch (e) {
      errs.push('script at ' + stage + ': ' + e.message.split('\n')[0].slice(0, 200));
    }
    if (errs.length) summary.loadErrors.push({ f, errs: [...new Set(errs)].slice(0, 3) });
    await p.close();
  }
  console.log(JSON.stringify(summary, null, 1));
  await b.close();
})();
