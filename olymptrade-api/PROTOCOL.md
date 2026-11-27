# Olymptrade web protocol notes

ถอดจากโค้ด JavaScript สาธารณะของหน้า login (`cfcdn.olymptrade.com/v6/v0.2.45/public/js/login.2a71130b.js`) และจาก request ที่หน้าเว็บส่งเองตอนเปิดดูแบบไม่ login (วันที่ 27 พ.ย. 2026)

ระดับความมั่นใจ:
- ✅ **ยืนยันแล้ว**: เห็นในโค้ดหรือในทราฟฟิกจริง
- ⚠️ **ยังไม่ยืนยัน**: เดาจากชื่อในโค้ด ต้องตรวจกับข้อมูลจริงจากบัญชีที่ login แล้ว

## 1. รายชื่อเซิร์ฟเวอร์ (topology) ✅

`GET https://olymptrade.com/platform/topology/v10?fallback_domain=0` (ไม่ต้อง login)

| บทบาท | URL |
|---|---|
| api | `https://api.olymptrade.com` |
| gateway (REST หลัก) | `https://gw.olymptrade.com` |
| ws.common (ข้อมูลเรียลไทม์) | `wss://ws.olymptrade.com/otp` |
| ws_chat | `wss://olymptrade.com/ws_chat` |
| static / content / upload | `stc.` / `content.` / `upload.olymptrade.com` |
| chart (โมดูลกราฟ) | `https://cfcdn.olymptrade.com/chart/3.35.0` |

## 2. การยืนยันตัวตน ✅

- ใช้ **cookie** ไม่ใช่ header: เบราว์เซอร์ส่ง `access_token` ไปกับทุก request เอง (`credentials: "include"`) รวมถึงตอนเปิด WebSocket
- มี cookie `access_token_exp` (unix time หมดอายุ) ที่ JavaScript อ่านได้
- token ต่ออายุที่ `POST gw.olymptrade.com/api/token/renew/web/v1` และ login ที่ `v2/user/login-by-password`
- ทุก request แนบ header ระบุตัวแอป (โมดูล 188124):
  - `X-CID-Ver: 1`
  - `X-CID-App: web@OlympTrade@<ปี>.<ไตรมาส>.3647918@3647918`
  - `X-CID-OS: <os>@<version>`
  - `X-CID-Device: @@desktop`

## 3. WebSocket `wss://ws.olymptrade.com/otp` ✅

**URL:** `wss://ws.olymptrade.com/otp?cid_ver=1&cid_app=...&cid_device=@@desktop&cid_os=...`

**รูปแบบเฟรม:** ข้อความ JSON ที่เป็น array ของ message (โมดูล 225245)

```json
[{"t": 2, "e": 12, "uuid": "Ab3_x9", "d": [ { ...payload... } ]}]
```

| ฟิลด์ | ความหมาย |
|---|---|
| `t` | ชนิด: `1` = push (server แจ้งเอง), `2` = request, `3` = response (ไม่มี `t` ถือเป็น push) |
| `e` | หมายเลข event |
| `uuid` | รหัสสุ่ม 6 ตัว (nanoid) ไว้จับคู่ request กับ response |
| `d` | ข้อมูล เป็น array เสมอ (ถ้าส่งเป็น object จะถูกห่อด้วย `[...]`) |
| `ts` | เวลา (มีเฉพาะบาง message) |
| `err` | `[{"mess": "...", "code": N}]` เมื่อเกิดข้อผิดพลาด |

**การ subscribe:**
- event `98` ใช้สมัครรับ push: `{"t":2,"e":98,"d":[2,74]}`
- event `99` ใช้ยกเลิก
- เว็บรวมคำขอ 98/99 ทั้งหมดในรอบเดียวกันเป็น message เดียว แล้ววางไว้ท้ายเฟรม
- เว็บรวมข้อความเป็นชุดทุก 200 ms

**Request/response:** ส่ง `t=2` พร้อม `uuid` แล้วรอคำตอบที่มี `uuid` เดียวกัน หมดเวลาที่ 60 วินาที

**รหัสปิดการเชื่อมต่อ (โมดูล 511245):**

| รหัส | ความหมาย |
|---|---|
| `1008` | userLogout: reason เป็น `invalid_token` หรือ `expired_token` (ยืนยันแล้วว่าได้ `1008 invalid_token` เมื่อต่อโดยไม่ login) |
| `1012` | serviceRestart |
| `4999` | ฝั่ง client ปิดเอง |

**การต่อใหม่:** รอ `min(1000*ครั้งที่, 5000)` ms บวกลบสุ่ม 20%

### 3.1 Event ของ Fixed Time Trade (`ftt`, โมดูล 359035) ✅

ชนิด: **push** = server ส่งมาเอง, **req** = client ขอแล้วได้คำตอบ, **send** = client ส่งไปฝ่ายเดียว

| e | ชื่อในโค้ด | ชนิด | หมายเหตุ |
|---|---|---|---|
| 1 | fttTickChanged | push | ราคาเรียลไทม์ ส่งมาหลังขอ event 12 |
| 2 | fttCandleChange | push | ต้องส่ง 98 `[2]` ก่อน |
| 8 / 9 | fttCandlesSubscribe / Unsubscribe | req | |
| 10 | fttCandlesHistory | req | ประวัติแท่งเทียน |
| 11 | fttServerTimeChange | push | |
| 12 / 13 | fttChartTickSubscribe / Unsubscribe | req | เริ่ม/หยุดรับ tick ของคู่เงิน |
| 14 | fttServerTimeGet | req | ใช้ทดสอบว่า token ใช้ได้ |
| 72 / 73 | fttPairWinpercChange / SentimentChange | push | |
| 74 / 76 | fttInstrumentChange / Disable | push | 74 ต้องส่ง 98 ก่อน |
| 80 | fttStrikeChange | push | |
| 161–163 | fttTrends* | req/push | |
| 170–173 | fttAnalyzer* | req/push | |
| 280–283 | fttVolumes* | req/push | |
| 21, 22, 26 | fttDealsProceedMin / Open / Closed | push | สถานะดีลของคุณ |
| **23, 27, 28, 29** | DealsOpening / Canceling / Extending / Flipping | req | **การเทรด: โปรแกรมนี้ไม่ส่ง** |
| **40, 41** | OrdersOpening / Canceling | req | **การเทรด: โปรแกรมนี้ไม่ส่ง** |
| 30, 31, 32, 42, 43 | Deals/Orders reconnect, subscribe | send/req | |

ผลิตภัณฑ์อื่นใช้เลข event คนละชุด เช่น "db" (4001 tick, 4002 candle, 4010 history, 4012 chart tick, 4023 deal opening) รวมถึง fx, nfx, spt, aviator และ tap trading ชื่อทั้งหมดอยู่ในโมดูล 31352

### 3.2 รูปแบบ payload ⚠️ ยังไม่ยืนยัน

โค้ดที่เรียก event 10/12 อยู่ในส่วนของแพลตฟอร์มหลัง login ซึ่งดาวน์โหลดไม่ได้ตอนไม่ login ค่าเริ่มต้นในโปรแกรมจึงเป็นการเดา:

- event 12: `{"pair": "<asset>", "size": 60}`
- event 10: `{"pair": "<asset>", "size": 60, "to": <unix>, "solid": true}`
- tick (e=1): ตัวแยกข้อมูลลองหาฟิลด์ `p`/`pair`, `q`/`price` และ `t`/`ts` ตามลำดับ ถ้าไม่เจอ ข้อมูลดิบยังอยู่ในคอลัมน์ `raw`

วิธียืนยัน: รัน `listen` หรือ `stream --raw raw.jsonl` แล้วเทียบกับเฟรมที่หน้าเว็บส่งจริงในแท็บ DevTools → Network → WS → `otp` → Messages

## 4. REST

รายการ endpoint ทั้งหมด 212 รายการที่พบในโค้ดอยู่ในไฟล์ `rest_endpoints.txt` ส่วนใหญ่เป็น `POST` ไปที่ `gw.olymptrade.com` ตัวอย่างที่เกี่ยวกับข้อมูลตลาด:

- `/api/quote-history/ftt/v1`
- `/api/instrument/details/summary/ftt/v1`
- `/api/instrument/details/schedule/ftt/v1`
- `/api/instrument/recommended/ftt/v1`
- `/api/history/deals/ftt/v1`

ที่เห็นทำงานจริงตอนไม่ login:
- `POST api.olymptrade.com/v7/platform/values` ส่ง body `{"list":[...]}`
- `POST gw.olymptrade.com/api/locale/list/v1`
- `GET olymptrade.com/p/auth/probe/v1` ได้ `{"auth":false}`

## 5. ระบบตรวจจับบอท ✅

- `POST gw.olymptrade.com/api/user/fp-data/v2` ส่งลายนิ้วมือเบราว์เซอร์ รวมถึงค่า `webdriver`
- มี WS event `riskBotMouseActivityStart` / `riskBotMouseActivitySend` ใช้เก็บการขยับเมาส์ไปให้ระบบตรวจความเสี่ยง
- client ที่ไม่ใช่เบราว์เซอร์อย่างโปรแกรมนี้ไม่มีการขยับเมาส์ จึงอาจถูกจับได้ว่าเป็นโปรแกรมอัตโนมัติ
