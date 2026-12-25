// Builds the PR comment for .github/workflows/pr-screenshots.yml from capture.mjs's manifest.
//
//   node tools/screenshots/comment.mjs <shots-dir> <image-base-url> <commit-sha> <run-url> [desktop-dir] > comment.md
//
// <image-base-url> is where the images were published (raw.githubusercontent.com/<repo>/ci-screenshots/pr-N/<sha>).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const [shotsDir, imageBase, sha, runUrl, desktopDir] = process.argv.slice(2);
const MARKER = '<!-- pr-screenshots -->';
const { shots, problems } = JSON.parse(readFileSync(join(shotsDir, 'manifest.json'), 'utf8'));
const img = (file, width) => `<a href="${imageBase}/${file}"><img src="${imageBase}/${file}" width="${width}"></a>`;
const VARIANTS = [['light', 'desktop', '淺色・電腦'], ['dark', 'desktop', '深色・電腦'], ['light', 'phone', '淺色・手機'], ['dark', 'phone', '深色・手機']];

function table(group) {
    const names = [...new Map(shots.filter(s => s.group === group).map(s => [s.name, s])).values()];
    const rows = names.map(entry => {
        const cells = VARIANTS.map(([theme, device]) => {
            const shot = shots.find(s => s.group === group && s.name === entry.name && s.theme === theme && s.device === device);
            return shot ? img(shot.file, device === 'phone' ? 90 : 170) : '';
        });
        return `| **${entry.title}**<br><code>${entry.path}</code> | ${cells.join(' | ')} |`;
    });
    return [`| 頁面 | ${VARIANTS.map(v => v[2]).join(' | ')} |`, '| --- | --- | --- | --- | --- |', ...rows].join('\n');
}

const out = [MARKER, '## 測試截圖（自動產生）', ''];
out.push(`這些截圖由 CI 在本機啟動網站、填入**假資料**後拍下（commit \`${sha.slice(0, 7)}\`），不會連到正式網站。點圖片看完整大圖；全部原圖也在[這次執行的 Artifacts](${runUrl})。`);
out.push('');
if (problems.length) {
    out.push(`> [!WARNING]\n> 截圖時發現 ${problems.length} 個問題（頁面回應 5xx 或執行時出現 JavaScript 錯誤）：`);
    for (const problem of problems.slice(0, 20)) out.push(`> - ${problem.replace(/[<>]/g, '')}`);
    out.push('');
} else {
    out.push('✅ 所有頁面都正常開啟，沒有 5xx 回應或 JavaScript 錯誤。', '');
}
out.push('### 公開網站', '', table('public'), '');
out.push('<details open><summary><b>後台（以社長身分登入，每個分頁）</b></summary>', '', table('admin'), '', '</details>', '');

if (desktopDir && existsSync(desktopDir)) {
    const files = readdirSync(desktopDir).filter(f => f.endsWith('.png')).sort();
    if (files.length) {
        out.push('<details><summary><b>桌面版 ClubDesk（這個 PR 有改到 desktop/）</b></summary>', '');
        out.push('Linux 上以 offscreen 模式、連到模擬伺服器拍下，字型與視窗外框和 Windows 實機略有不同。', '');
        out.push(files.map(f => `<a href="${imageBase}/desktop/${f}"><img src="${imageBase}/desktop/${f}" width="260" title="${f}"></a>`).join(' '));
        out.push('', '</details>', '');
    }
}
out.push('<sub>每次推送新的 commit 都會更新這則留言。圖片放在本 repo 的 <code>ci-screenshots</code> 分支，PR 關閉 30 天後移除（Artifacts 保留 14 天）。</sub>');
console.log(out.join('\n'));
