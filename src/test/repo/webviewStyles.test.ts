import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { listFiles } from '../support/files';

/**
 * Only a source scan can check motion and forced colours: jsdom applies no stylesheet. It runs
 * in a node project because the webview tsconfig has no node types, and there
 * `import.meta.glob` with `?raw` returns an empty string for a `.css` file: Vite's CSS
 * pipeline claims it first.
 */

const WEBVIEW = fileURLToPath(new URL('../../webview', import.meta.url));

const MOTION_GUARD = '@media (prefers-reduced-motion: no-preference)';

/** The text with every reduced-motion block taken out, its braces counted so nested rules go too. */
function outsideMotionGuards(text: string): string {
    let rest = text;
    for (let at = rest.indexOf(MOTION_GUARD); at >= 0; at = rest.indexOf(MOTION_GUARD)) {
        const open = rest.indexOf('{', at);
        if (open < 0) {
            return rest;
        }
        let depth = 0;
        let end = open;
        for (; end < rest.length; end++) {
            if (rest[end] === '{') {
                depth++;
            } else if (rest[end] === '}' && --depth === 0) {
                break;
            }
        }
        rest = rest.slice(0, at) + rest.slice(end + 1);
    }
    return rest;
}

const styled = (): { path: string; text: string }[] =>
    listFiles(WEBVIEW, /\.(vue|css)$/).map(path => ({ path, text: readFileSync(`${WEBVIEW}/${path}`, 'utf8') }));

describe('what the webview does with motion and with a forced palette', () => {
    it('reads more than a handful of files, so a passing scan means something', () => {
        // Without this the whole file passes when the walk returns nothing.
        const files = styled();

        expect(files.length).toBeGreaterThan(10);
        expect(files.some(file => file.path.endsWith('global.css'))).toBe(true);
    });

    it('animates nothing outside a reduced-motion guard', () => {
        const unguarded = styled().filter((file) => {
            const outside = outsideMotionGuards(file.text);
            return outside.includes('animation:') || outside.includes('transition:');
        });

        expect(unguarded.map(file => file.path.split('/').pop())).toEqual([]);
    });

    it('names the system palette wherever a forced-colours theme would take ours', () => {
        // The focus ring, the progress bar and the pressed filter chip: everything whose
        // only signal is a colour we chose. A state badge and a hint carry text beside the
        // colour and survive the forcing untouched, so neither needs a block here.
        const guarded = styled()
            .filter(file => file.text.includes('@media (forced-colors: active)'))
            .map(file => file.path.split('/').pop());

        expect(guarded.sort()).toEqual(['ProgressBar.vue', 'Toolbar.vue', 'global.css']);
    });
});

describe('what the webview takes from the theme', () => {
    const DEV_THEME = 'devTheme.css';
    const exceptDevTheme = (): { path: string; text: string }[] => styled().filter(file => !file.path.endsWith(`/${DEV_THEME}`));

    it('defines no theme colour of its own outside the dev server\'s stand-in', () => {
        // VS Code passes a webview only the colours the theme defines; a fallback declared
        // here would replace every colour a theme leaves out, dark or light.
        const declaring = exceptDevTheme().filter(file => /--vscode-[\w-]+\s*:/.test(file.text));

        expect(declaring.map(file => file.path.split('/').pop())).toEqual([]);
    });

    it('writes no colour literal outside the dev server\'s stand-in', () => {
        const literal = /(?<![\w-])(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\()/;

        expect(exceptDevTheme().filter(file => literal.test(file.text)).map(file => file.path.split('/').pop())).toEqual([]);
    });

    it('loads the stand-in in the dev server and nowhere else', () => {
        const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');

        expect(read('index.html')).toContain(DEV_THEME);
        expect(read('media/webview.html')).not.toContain(DEV_THEME);
        expect(read('src/webview/main.ts')).not.toContain(DEV_THEME);
        expect(styled().filter(file => file.text.includes(DEV_THEME))).toEqual([]);
    });

    it('gives a fallback to the colours a standard theme leaves undefined', () => {
        // An undefined variable inside a border shorthand drops the whole border.
        const bare = /var\(--vscode-(input-border|button-border|inputValidation-errorForeground)\)/;

        expect(styled().filter(file => bare.test(file.text)).map(file => file.path.split('/').pop())).toEqual([]);
    });
});

describe('the chips row of a unit card', () => {
    it('has one rule, which starts the row where the values start', () => {
        const card = styled().find(file => file.path.endsWith('/UnitCard.vue'))?.text ?? '';
        const rules = card.match(/^\.chips \{[^}]*\}/gm) ?? [];

        expect(rules).toHaveLength(1);
        expect(rules[0]).toContain('var(--label-column)');
    });
});

describe('the target field of a unit card', () => {
    const card = (): string => styled().find(file => file.path.endsWith('/UnitCard.vue'))?.text ?? '';

    it('takes the whole row in edit mode, while a read-only box keeps to its strings', () => {
        // Read-only, a column of boxes as wide as their strings is what stays scannable.
        expect(card().match(/^\.box \{[^}]*\}/m)?.[0]).toContain('align-self: flex-start;');
        expect(card().match(/^\.unit-card\.editing \.box \{[^}]*\}/m)?.[0]).toContain('align-self: stretch;');
    });

    it('fills its column, and folds to one line and no further', () => {
        // `resize: vertical` has no floor of its own, so a drag could take a field to nothing.
        // One line rather than the height it opened at: a long target is worth folding away
        // when it is not the one being read.
        const field = card().match(/^\.target-input \{[^}]*\}/m)?.[0] ?? '';

        expect(field).toMatch(/(?<![\w-])inline-size: 100%;/);
        expect(field).not.toMatch(/(?:min|max)-inline-size/);
        expect(field).toContain('min-block-size: calc(1lh + var(--field-chrome));');
    });
});
