/**
 * Records .github/preview/preview.gif: an AL translation file opens as the structured viewer, a search
 * finds the units still to translate, and one gets its translation in edit mode. Run
 * `npm run preview`; needs VS Code and ffmpeg (see harness.mjs).
 *
 * The demo is the fixture corpus's Contoso App, with the weight units of the tariff objects not yet
 * translated and a few report units due for review, the way a file looks while an app is worked on.
 */

import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { record } from './harness.mjs';

const fixtures = fileURLToPath(new URL('../../../src/test/fixtures/', import.meta.url));

const UNTRANSLATED = /^(Table Contoso Tariff Line - Field Weight|Page Contoso Tariff Lines - (Control (Weight|Volume)|Action Weigh)) - /;
const REVIEW = /^Report Contoso Tariff - /;

/** The German fixture with the tariff work still open: some targets emptied, some due for review. */
function inProgress(xliff) {
    let reviews = 0;
    return xliff.replace(/<trans-unit [\s\S]*?<\/trans-unit>/g, unit => {
        const note = /<note from="Xliff Generator"[^>]*>([^<]*)<\/note>/.exec(unit)?.[1] ?? '';
        if (UNTRANSLATED.test(note)) {
            return unit.replace(/<target state="[^"]*">[^<]*<\/target>/, '<target state="needs-translation"/>');
        }
        if (REVIEW.test(note) && reviews < 3) {
            reviews++;
            return unit.replace('<target state="translated">', '<target state="needs-review-translation">');
        }
        return unit;
    });
}

await record({
    script: import.meta.url,
    name: 'xliff-viewer',
    prepare({ demo }) {
        const app = path.join(demo, 'Contoso App');
        cpSync(path.join(fixtures, 'al', 'Contoso App'), app, { recursive: true });
        mkdirSync(path.join(app, 'Translations'));
        cpSync(path.join(fixtures, 'xliff', 'Contoso App.g.xlf'), path.join(app, 'Translations', 'Contoso App.g.xlf'));
        writeFileSync(path.join(app, 'Translations', 'Contoso App.de-DE.xlf'), inProgress(readFileSync(path.join(fixtures, 'xliff', 'Contoso App.de-DE.xlf'), 'utf8')));
        return app;
    },
    async scenario(vs) {
        await vs.explorerItem('Translations').waitFor({ timeout: 90000 });
        await vs.explorerItem('Translations').click();
        await vs.explorerItem('Contoso App.de-DE.xlf').waitFor();
        await vs.wait(1500);

        await vs.startRecording();
        await vs.wait(700);
        await vs.click(vs.explorerItem('Contoso App.de-DE.xlf'), { anchor: 'left', offsetX: 60 });
        const view = vs.page.locator('iframe.webview.ready').first().contentFrame().locator('#active-frame').contentFrame();
        await view.locator('.toolbar').waitFor({ timeout: 60000 });
        await vs.wait(1800);
        // The first click into a webview focuses the webview, not always the field: type through the field itself
        const search = view.locator('.search-input');
        await vs.click(search, { anchor: 'left', offsetX: 90 });
        await vs.wait(200);
        await search.pressSequentially('weight', { delay: 90 });
        await view.locator('.match-count').waitFor();
        await vs.wait(1400);
        await vs.click(view.locator('.edit-toggle'));
        await vs.wait(600);
        const inputs = view.locator('.target-input');
        const target = inputs.nth(Math.max(0, await inputs.evaluateAll(fields => fields.findIndex(field => field.value === ''))));
        await vs.click(target, { anchor: 'left', offsetX: 40 });
        await vs.wait(200);
        await target.pressSequentially('Gewicht', { delay: 90 });
        await vs.wait(500);
        await vs.press('Tab');
        await vs.wait(2300);
        await vs.stopRecording();
    }
});
