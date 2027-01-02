// 使い方: node scripts/validate.mjs
// data/posts/*.json をチェックする。エラーがあれば終了コード1（Pull Requestのチェックが✗になる）
import { loadPosts, validateAll, DATA_DIR, loadAreas, validateAreas } from './lib.mjs';

const entries = loadPosts();
const now = process.env.BUILD_NOW ? new Date(process.env.BUILD_NOW) : new Date();
const { errors, warnings } = validateAll(entries, { now });
// エリアマスタ（data/areas.json：エリアごとの宿・飲食リンク）
const areaCheck = validateAreas(loadAreas(), { now });
errors.push(...areaCheck.errors);
warnings.push(...areaCheck.warnings);

console.log(`チェック対象: ${entries.length}件（${DATA_DIR}）`);
for (const w of warnings) console.log(`⚠ 注意: ${w}`);
for (const e of errors) console.log(`✗ エラー: ${e}`);

// GitHub Actions 上では Pull Request の画面にも表示する
if (process.env.GITHUB_ACTIONS) {
  const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  for (const w of warnings) console.log(`::warning title=データの注意::${esc(w)}`);
  for (const e of errors) console.log(`::error title=データのエラー::${esc(e)}`);
}

if (errors.length) {
  console.log(`\n✗ エラーが${errors.length}件あります。直してからもう一度コミットしてください。`);
  process.exit(1);
}
console.log(`\n✓ OK（注意 ${warnings.length}件）`);
