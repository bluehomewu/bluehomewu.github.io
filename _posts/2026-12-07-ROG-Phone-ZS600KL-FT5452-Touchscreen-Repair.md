---
title: "從 Android 9 觸控失靈追到 FT5452 第 15 區，第一代 ROG Phone 修復手記"
description: "第一代 ROG Phone（ZS600KL）在 Android 9 下觸控失靈。我從 FocalTech 韌體的 ECC 錯誤追到被原廠擦除流程跳過的 4 KiB，單獨擦除並寫回 V0x4A，最後移除暫時的觸控補丁驗證。"
date: 2026-12-07
categories: [Android]
tags: [Android, ASUS, ROG Phone, ZS600KL, FocalTech, Firmware, Kernel]
mermaid: true
---

# 從 Android 9 觸控失靈追到 FT5452 第 15 區，第一代 ROG Phone 修復手記

## 前言

我這台初代 ROG Phone 有個很怪的症狀。Android 8.1 上，原本那塊螢幕可以正常點按和滑動。刷回市售版 Android 9，畫面照常顯示，手指碰到螢幕卻完全沒反應。

這台手機之前回滾刷過一份介面接近 AOSP 的工廠包，症狀是在後來回到市售韌體時發現的。起初我也懷疑過面板版本，畢竟同一款手機的不同批次，驅動可能會選到不同的觸控韌體。但這塊螢幕就是原廠的，而且同一塊面板在 8.1 能用。這條線索讓我把注意力移到升級時究竟寫了什麼。

最後，我在觸控晶片裡找到一塊每次更新都沒擦到的 4 KiB。清掉那一區、寫入原廠的 `V0x4A`，再移除暫時加在 Android boot 的觸控補丁後，手機就能用原廠驅動正常觸控。

## 裝置與修復路線

| 項目 | 這次使用的裝置與版本 |
|---|---|
| 手機 | 第一代 ASUS ROG Phone，ZS600KL／ASUS_Z01QD |
| 觸控 IC | FocalTech FT5452 |
| Android 8.1 對照 | `15.1618.1810.77`，驅動內含 `ASUS_JEDI_V0x40_app.i` |
| Android 9 驗證版本 | WW `16.0420.2009.39`，這台由原廠驅動選到 `V0x4A` |
| 最後狀態 | 原廠螢幕的點按、滑動恢復，開機的觸控補丁已移除 |

Android 9 的版本號也可在 ASUS 的更新公告對到。[ASUS ZenTalk 的 WW .39 更新公告](https://zentalk.asus.com/t5/release-notes/201027-rog-phone-zs600kl-ww-16-0420-2009-39-android-p/ba-p/91153)

```mermaid
flowchart TD
    A["Android 8.1 觸控正常"] --> B["刷回 Android 9，觸控韌體校驗失敗"]
    B --> C["暫停自動升級，先用 V0x40 恢復觸控"]
    C --> D["讀回 128 KiB，找出原廠擦除略過的第 15 區"]
    D --> E["用 RAM 載入器只擦第 15 區"]
    E --> F{"第 15 區全 FF，其他 31 區與備份一致？"}
    F -->|是| G["用原廠驅動寫入 V0x4A，再完整讀回"]
    F -->|否| H["停止後續寫入"]
    G --> I["移除觸控補丁，重開、喚醒與實體點滑"]
```

## 先把手機救到能用

Android 的 boot 映像裡有 Linux 核心和觸控驅動。FT5452 則是另一顆晶片，透過 I²C 跟手機溝通，裡面有自己的 Flash 和韌體。Android 9 的驅動會檢查晶片版本，必要時把內建的觸控韌體寫進去。這台當時能進 Android，問題出在這段更新流程的 ECC 校驗。

我用手上的 ASUS `.39` 核心原始碼對照這條路徑。`focaltech_config.h` 指向 `ASUS_JEDI_V0x4A_app.i`，`focaltech_upgrade_ft5452.c` 負責呼叫擦除、寫入，再比較手機端和晶片端的 ECC。驅動送出的是更新請求，實際擦哪幾個區還得看觸控晶片裡的 bootloader。

我先把 Android 8.1 `.77` 的 `V0x40` 寫回觸控晶片，再暫時停掉 Android 9 開機時的觸控自動更新。這樣同一塊螢幕在 Android 9 上就有反應，熄屏喚醒後也還能滑。這給了我一個能操作的環境，也證明這版 Android 的驅動可以跟正在跑 `V0x40` 的晶片通訊。

這個做法有個很實際的限制。只要重刷原廠 boot，自動更新又會照原樣執行。要讓修復留得住，得回頭弄懂晶片為什麼寫不進 `V0x4A`。

## 第 15 區是什麼

我把這顆 FT5452 可讀回的 Flash 全部備份下來。這次讀到的是 **128 KiB**，按每區 **4 KiB** 算有 **32 區**，從 0 開始編號。第 15 區就是晶片實體位址 `0xF000–0xFFFF` 這一段。觸控應用韌體從實體位址 `0x2000` 開始，所以第 15 區對應到應用映像內的 `0xD000–0xDFFF`。

把備份跟已經寫過的 `V0x40` 映像逐位元組比對，結果很整齊。整份 `V0x40` 映像涵蓋的範圍裡，第 15 區有 **3,832 個位元組不同**，其餘位址全都對得上。版號讀得到，觸控也能跑，但版號本身只能告訴我一個欄位的值，無法證明整份韌體的每一段都寫對了。

接著看原廠 Flash bootloader，也就是在這台回報 `0x545C` 的那個載入器。我用 80251 指令集反組譯，發現原廠的應用區擦除命令 `0x61` 有兩段迴圈。第一段擦第 2 到第 14 區，第二段從第 16 區開始。**第 15 區被跳過了。** 兩段跑完後，bootloader 一樣會回 `0xF0AA`。這個狀態只表示它跑完自己的擦除流程，實際擦到哪些位址要靠讀回才能知道。

問題就在 Flash 的寫入方式。一般 NOR Flash 寫入可把位元從 `1` 變成 `0`，要把 `0` 變回 `1` 得先擦除。在這台的第 15 區，把原本的資料改成 `V0x4A` 所需的內容，有 **17,741 個位元**需要從 `0` 變回 `1`。在未擦除的區域直接寫入，這些位元無法到位，這與當時的 ECC 失敗吻合。[Infineon 的 NOR Flash 擦除說明](https://community.infineon.com/t5/Knowledge-Base-Articles/How-Erase-Operation-Works-in-NOR-Flash/ta-p/251756)

這能解釋為什麼原廠更新流程一直卡住。至於 ASUS 當初為什麼跳過第 15 區，以及最早是哪一次工廠工具留下這些資料，現有備份和紀錄還不能回答。

## 用 Pramboot 單獨擦掉 4 KiB

直接試了一輪底層命令後，我發現同一顆晶片在不同模式下，會由不同的程式處理指令。這台的 ROM Boot 回報 `0x5452`，Flash 裡的原廠 bootloader 回報 `0x545C`。我另外找到同型 IC 的公開 Pramboot。它可以載進觸控 IC 的 RAM 裡執行，重設晶片後就會離開。原版載入成功時回報 `0x545B`。[Smartisan 核心樹裡的 FT5452 Pramboot](https://github.com/MoKee/android_kernel_smartisan_sdm710/blob/b10df666622803458327ec7d99d760de292d7b98/drivers/input/touchscreen/focaltech_touch/include/pramboot/FT5452_Pramboot_20170731.i)

幾次嘗試把路線縮到更明確的範圍：

- 在我測試的 ROM Boot 和原廠 bootloader 裡，`0x63` 沒有讓整份 128 KiB 的讀回內容產生變化。
- 公開 Pramboot 有一條指定範圍的擦除路徑，但實機診斷讀到控制這條路徑的旗標為 `00`。維持原版邏輯時，這台會略過指定範圍的擦除。
- 反組譯還看得到一個底層 SPI 單區擦除函式。原廠 bootloader 擦其他區時，也用了相同的 `0x20` 擦除指令和每區 4 KiB 的位址換算。

最後做的版本只修改 RAM 載入器。我把擦除目標寫死為第 15 區，移除整片擦除分支，再給它一個可辨識的回應 ID `0x54BE`。手機端透過既有的 Android 驅動偵錯介面走 I²C。發出擦除前，程式要先對上 ROM ID、載入器 XOR、`0x54BE`，還要確認 32 區的讀回都跟備份相同。擦除後再做第二輪全晶片比對。

實機輸出的關鍵幾行如下，省略了中間的進度訊息。

```text
Initial firmware=0x8d-0x40 irq=1
ROM ID=5452
Pramboot XOR=04 expected=04
Pramboot ID=54be
before: 32 chunks verified
Requesting erase of sector 15 (0xF000-0xFFFF).
Erase status=f0aa
after: 32 chunks verified
Restored firmware=0x8d-0x40 irq=1
```

單區擦除完成時，第 15 區的 **4,096 位元組全是 `FF`**，其餘 **31 區跟備份一致**。通過這一關後，才交給 ASUS 驅動的 `fts_upgrade_bin` 執行一般的應用區更新，寫入原廠 `V0x4A`。寫完除了確認晶片回報 `0x8d-0x4a`、觸控中斷已啟用，還把實體位址 `0x2000–0x1958F` 的 **95,632 位元組**完整讀回，與原廠映像比對一致。

實機修復腳本也放在 Gist。它會讓 ADB shell 透過 `su` 取得 root 權限，再實際擦除並寫入觸控晶片。它需要這次案例的 128 KiB 備份與原廠 `V0x4A` 映像，兩個檔案的 SHA-256 都必須相符。手機也要在 ASUS Android 9 `16.0420.2009.39`，晶片回報 `V0x40`。[GitHub Gist · repair-ft5452.py](https://gist.github.com/bluehomewu/afbee3d939f2665eb4d66043571d9fa6#file-repair-ft5452-py)

```bash
python3 repair-ft5452.py before.bin v4a-app.bin
```

### 用備份檔離線驗證

如果手上有兩份 128 KiB 的 Flash 讀回，可以用下面這幾行重做單區擦除檢查。`before` 是擦除前的讀回，`after` 是擦除後、寫入 `V0x4A` 之前的讀回。這次實機測試在手機端比較各區的 SHA-256，保留了檢查結果。下面則直接比較兩份完整檔案的位元組。

```python
start = 15 * 4096
end = start + 4096
assert len(before) == len(after) == 128 * 1024
assert after[start:end] == b"\xff" * 4096
assert before[:start] == after[:start]
assert before[end:] == after[end:]
```

我也把它整理成一支可用 Python 3.10 以上執行的腳本。只提供擦除前備份和原廠韌體時，腳本會算第 15 區的 SHA-256、重算需要從 `0` 變回 `1` 的位元數，並核對原廠映像。提供另外兩份讀回檔，就能加驗擦除範圍和寫入結果。[GitHub Gist · verify-ft5452.py](https://gist.github.com/bluehomewu/afbee3d939f2665eb4d66043571d9fa6#file-verify-ft5452-py)

```bash
python3 verify-ft5452.py before.bin v4a-app.bin \
  --after-erase after-erase.bin \
  --readback v4a-readback.bin
```

`--readback` 可以接完整晶片讀回，或已切出的 95,632 位元組應用區。若給完整晶片讀回，腳本會從 `0x2000` 切出應用區再比對。這次使用的原廠 `V0x4A` 映像的 SHA-256 如下。

```text
600a302a205a406ecbb017ded814b5109878b06435dc027b207175e46d9ba827
```

## 拿掉觸控補丁再重開

最後，我把 `boot_a` 還原成修復前的備份。原本的 Magisk 保留，這次加上去、用來停掉觸控自動升級的改動已移除。我有把修復前的映像解開跟原廠映像比過，既有 Magisk 在解壓後核心的差異是 `skip_initramfs` 變成 `want_initramfs`，觸控驅動的原廠更新路徑照常執行。

重開之後，原廠驅動自己讀到晶片裡的 `4A`，也選出它要的 `4A`。最想看到的就是這三行。

```text
[FTS][Info]fw version in tp:4a, host:4a
[FTS][Info]fw upgrade flag:0
[FTS][Info]fw don't need upgrade
```

接著熄屏再喚醒，驅動回報 `TP Ready`，又從晶片讀到 `4A`，觸控中斷也恢復。最後我直接在原廠螢幕上點按、滑動，兩者都正常。

日誌裡還有幾條容易誤判的訊息。第一輪測試太早讀版本，觸控尚未完成喚醒，出現了 `i2c_transfer(write) error, ret=-107`。第二輪等完全喚醒再讀，成功取得 `V0x4A`，也沒有新增 I²C 錯誤。另有一條 `gesture in suspend is failed`，對應的是這次睡眠沒有進入螢幕手勢模式，隨後走一般觸控喚醒。ASUS 開機腳本建立版本捷徑 `/data/data/touch_fw_vesion` 時也有權限錯誤，直接從原來的 sysfs 節點仍可讀到版本。

## 總結

這次最容易被騙的是兩種看起來都像成功的訊號。舊韌體能回報 `V0x40`，但完整讀回才發現 4 KiB 沒有寫對。原廠 bootloader 會回擦除完成，但反組譯和實際讀回才告訴我它跳過了哪一區。

實際修完的是這台 ZS600KL 的觸控晶片。單區擦除的範圍有前後讀回可以核對，原廠 `V0x4A` 也已逐段比對過。還原觸控驅動後再重開一次，才確認這份修復可以留在晶片裡，讓 Android 9 `.39` 直接使用。其他面板批次和第三方 ROM 則各有自己的韌體選擇，這次的實機結果只涵蓋手上這台和同版原廠驅動。
