const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.join(__dirname, '..');

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'dist-electron') continue;
      walkFiles(full, out);
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('Overscroll / 2-finger swipe navigation and edge chevron indicator are completely removed', () => {
  const hookPath = path.join(APP_ROOT, 'src', 'hooks', 'useNavigationGestures.ts');
  const indicatorPath = path.join(APP_ROOT, 'src', 'components', 'layout', 'NavigationGestureIndicator.tsx');
  assert.equal(fs.existsSync(hookPath), false, 'useNavigationGestures.ts must stay deleted');
  assert.equal(fs.existsSync(indicatorPath), false, 'NavigationGestureIndicator.tsx must stay deleted');

  const appShell = fs.readFileSync(path.join(APP_ROOT, 'src', 'components', 'layout', 'AppShell.tsx'), 'utf8');
  assert.equal(appShell.includes('useNavigationGestures'), false);
  assert.equal(appShell.includes('NavigationGestureIndicator'), false);

  const forbidden = [
    'useNavigationGestures',
    'NavigationGestureIndicator',
    'onNavGestureBegin',
    'onNavGestureEnd',
    'onNavSwipe',
    'nav:gesture-begin',
    'nav:gesture-end',
    'nav:swipe',
    'nav-gesture-shell',
    'navGestureSnap',
    'HYSTERESIS_RESET',
    'overscrollX',
    'navigator.vibrate',
  ];

  const files = [
    ...walkFiles(path.join(APP_ROOT, 'src')),
    ...walkFiles(path.join(APP_ROOT, 'electron')),
  ];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const token of forbidden) {
      assert.equal(
        content.includes(token),
        false,
        `Forbidden gesture token "${token}" found in ${path.relative(APP_ROOT, file)}`
      );
    }
  }

  // Native Electron/Chromium 2-finger horizontal swipe MUST stay suppressed via CSS
  const css = fs.readFileSync(path.join(APP_ROOT, 'src', 'index.css'), 'utf8');
  const htmlBlock = css.match(/html\s*\{[\s\S]*?\}/);
  const bodyBlock = css.match(/body\s*\{[\s\S]*?\}/);
  assert.ok(htmlBlock && htmlBlock[0].includes('overscroll-behavior-x: none'), 'html must keep overscroll-behavior-x: none');
  assert.ok(bodyBlock && bodyBlock[0].includes('overscroll-behavior-x: none'), 'body must keep overscroll-behavior-x: none');
});
