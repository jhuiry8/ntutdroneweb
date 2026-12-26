# 手動 UI 檢查腳本

這些腳本會啟動模擬伺服器、以 offscreen 模式開啟桌面版頁面並截圖，用來人工檢查畫面。
它們不是單元測試（執行完會直接結束程式），所以放在 `tests/` 以外，避免
`python -m unittest discover -s tests` 匯入它們後提早結束、讓測試結果看起來像通過。

從 `desktop/` 資料夾執行，例如：

```bash
QT_QPA_PLATFORM=offscreen python -m tools.manual_checks.check_posts_page
```

`mock_server_ui.py` 也會在 GitHub Actions 自動執行：只要 PR 改到 `desktop/`，
`.github/workflows/pr-screenshots.yml` 就會用它截下每個頁面與對話框，貼到 PR 留言。
用 `CLUBDESK_SCREENSHOT_DIR` 可指定截圖資料夾。它只連到自己啟動的模擬伺服器，
設定存在暫存資料夾，不會碰到正式網站或您電腦上的登入設定。注意這是 Linux 上的
offscreen 畫面，字型與視窗外框和 Windows 實機略有不同。
