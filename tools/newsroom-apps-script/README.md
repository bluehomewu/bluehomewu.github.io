# NewsRoom Gmail 自動化（Google Apps Script）

把廠商新聞稿 Email 送到 GitHub，由 `.github/workflows/newsroom.yml` 轉成 `_newsroom/` 的文章並開 PR。

**原始信件只會存放在私人 repo `bluehomewu/newsroom-inbox`。** 部落格 repo 是公開的，只會收到轉換後的文章與圖片；`newsroom/*` 分支也已用 repository ruleset 封鎖，舊版程式無法再把信件推到公開 repo。

## 流程

1. Apps Script 每 15 分鐘找出要處理的信件，把原始信件存到私人 repo 的 `inbox/<message_id>/`，再發送 `repository_dispatch` 通知部落格 repo。
2. GitHub Actions 從私人 repo 讀取信件，由 Claude 判斷是否為新聞稿並整理 Markdown。程式處理圖片、檢查文章與 PR 說明是否含常見電話、Email 或雲端素材連結，通過後在本機建立原稿 commit。
3. 若已設定 OpenAI 金鑰，程式會將過濾後的新聞稿文字和標有行號的文章送到 OpenAI 審稿。程式會過濾常見郵件標頭、聯絡資料和網址，不附原始郵件檔或圖片。過濾規則無法辨識所有個資。請先確認兩家服務的資料保留條件符合需求。
4. OpenAI 只回傳問題類別及行號。程式可修正中英間距、標題層級、列點及註腳空格，移除完全重複的標題或相鄰段落。有修改才會產生第二筆 commit。價格、規格、日期、引述及圖片位置等問題會在 PR 留言提醒人工確認。
5. Actions 一次推送到 `press/<message_id>` 分支，建立或更新同一個 PR，寫回私人 repo 的 `inbox/<message_id>/result.json`，並建置修正後的 Cloudflare 預覽。公開 PR 和 commit 紀錄在合併前就能閱讀，預覽的登入保護不適用於 GitHub。
6. Apps Script 下次執行時讀取結果，把信件標成「已處理」「略過」或「錯誤」。確認 PR 留言和預覽後，手動按 Merge 發佈。

### 重跑與例外處理

- 到部落格 repo 的 Actions → NewsRoom → Run workflow，選擇 `main` 並輸入 Gmail message id。重跑會重新呼叫模型並保留之前的 Bot commit。若分支已有人工修改，或推送期間遠端分支有更新，流程會停止以保留既有修改。
- 如果本機檢查或 OpenAI 指出可能有私人資訊，流程會在公開推送前停止。請檢查 Actions 步驟、私人收件匣的結果及原信。
- 未設定 OpenAI 金鑰時只執行 Claude 轉換。OpenAI 逾時、拒絕或回覆未通過驗證時會保留原稿並在 PR 留言提醒。

## 處理哪些信件

| 來源 | 條件 |
|---|---|
| 白名單 | `Code.gs` 裡 `sourceLabels` 列出的標籤（目前是「華碩新聞」「asustor華芸」） |
| 手動 | 你自己加上「NewsRoom」標籤的信件 |
| 自動偵測 | 收件匣裡含「新聞稿」「台北訊」等關鍵字、有附件的信件；PR 會標註「未知寄件者」 |

只處理 `setup()` 執行當天之後收到的信件。

## Gmail 標籤

| 標籤 | 意思 |
|---|---|
| `NewsRoom` | 手動要求處理 |
| `NewsRoom/處理中` | 已送到 GitHub，等待轉換 |
| `NewsRoom/已處理` | 已開 PR |
| `NewsRoom/略過` | AI 判斷不是新聞稿 |
| `NewsRoom/錯誤` | 轉換失敗，或超過 24 小時沒有結果 |

標籤會在第一次執行 `setup()` 時自動建立。

## 安裝

1. 打開 https://script.google.com ，按「新專案」，專案名稱改成 `NewsRoom`。
2. 把 `Code.gs` 的內容整份貼上，取代原本的程式碼，按儲存。
3. 左側「專案設定」（齒輪圖示）→ 最下方「指令碼屬性」→「新增指令碼屬性」：
   - 屬性：`GITHUB_TOKEN`
   - 值：GitHub fine-grained token（授權 `bluehomewu.github.io` 與 `newsroom-inbox` 兩個 repo，Contents 為 Read and write，Pull requests 為 Read-only）
4. 回到「編輯器」，上方函式選單選 `setup`，按「執行」。
5. 第一次執行會要求授權：選你的 Google 帳號 →「進階」→「前往 NewsRoom（不安全）」→「允許」。這是因為程式是你自己寫的、沒有經過 Google 審核，屬於正常情況。
6. 執行記錄出現「設定完成」就完成了。

## GitHub 端需要的 Secret

部落格 repo 的 Settings → Secrets and variables → Actions：

| Secret | 用途 |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API 金鑰 |
| `OPENAI_API_KEY` | OpenAI 審稿金鑰（選用） |
| `CLOUDFLARE_API_TOKEN` | 上傳預覽網站 |
| `NEWSROOM_INBOX_TOKEN` | 讓 Actions 讀取私人收件匣、寫回處理結果；可以和 Apps Script 用同一個 token |

## 切換模型

在部落格 repo 的 Settings → Secrets and variables → Actions → Variables → New repository variable 設定。變數只填模型 ID，金鑰放在 Secrets。

| Repository variable | 預設值 | 用途 |
|---|---|---|
| `ANTHROPIC_MODEL` | `claude-opus-5-6` | 轉換新聞稿，可填 `claude-opus-5-5` 切回舊版 |
| `OPENAI_MODEL` | `gpt-6.1-terra` | 審稿，需支援 Responses API 和 Structured Outputs |

儲存的值會持續套用於之後的新工作，直到修改或刪除。刪除或留空時使用預設值。切換模型不會重新處理已開的 PR。

## 新增白名單廠商

在 `Code.gs` 的 `sourceLabels` 加上 Gmail 標籤名稱，例如：

```js
sourceLabels: ['華碩新聞', 'asustor華芸', 'Nothing 新聞'],
```

## 調整轉換格式

修改 `.github/newsroom/prompt.md` 調整 Claude 的轉換規則，修改 `.github/newsroom/review_prompt.md` 調整 OpenAI 的審稿規則。若要新增問題類別，請同步更新 `review.py` 和測試。

在 repo 根目錄使用 Python 3.12 執行離線測試，無須金鑰。

```bash
python -m pip install -r .github/newsroom/requirements.txt
python -m unittest discover -s .github/newsroom -v
```
