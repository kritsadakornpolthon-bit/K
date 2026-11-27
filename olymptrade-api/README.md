# olymptrade-api: โปรแกรมอ่านข้อมูลตลาด (อ่านอย่างเดียว)

โปรแกรม Python สำหรับอ่านราคาจาก WebSocket ของ Olymptrade แล้วบันทึกเป็นไฟล์ CSV
รายละเอียดโปรโตคอลที่ถอดได้อยู่ใน [PROTOCOL.md](PROTOCOL.md)

> ⚠️ **อ่านก่อนใช้**
> - Service Agreement ของ Olymptrade (Part 1 และ 2) ระบุว่าบริษัทเรียกค่าเสียหายจากลูกค้าได้ ถ้าใช้ "robotized and automated transaction algorithms and/or special software tools" และห้ามการ sniping ด้วยโปรแกรม บัญชีอาจถูกระงับ
> - เว็บมีระบบตรวจจับบอท (ดู PROTOCOL.md ข้อ 5)
> - **ใช้บัญชี Demo** และใช้แค่ดูข้อมูลเท่านั้น
> - โปรแกรมนี้**ไม่ส่งคำสั่งเทรด** ถ้ามีการเรียก event เปิด/ปิดดีล จะถูกปฏิเสธ (`ALLOWED_OUT` ใน `olymp_reader.py`)
> - ข้อมูลราคาไม่ได้ช่วยทำนายตลาด และการเทรดแบบ Fixed Time มีความเสี่ยงสูงมาก

## ติดตั้ง

```bash
cd olymptrade-api
pip install -r requirements.txt
cp .env.example .env
```

## เอา token มาใส่ใน `.env`

1. login **บัญชี Demo** ที่ olymptrade.com ด้วย Chrome
2. กด F12 แล้วไปที่ **Application → Cookies → https://olymptrade.com**
3. copy ค่าของ cookie ชื่อ `access_token` ไปใส่ใน `.env`: `OLYMP_ACCESS_TOKEN=...`
4. ห้ามส่ง token ให้ใคร และห้าม commit ไฟล์ `.env` (ไฟล์นี้อยู่ใน `.gitignore` แล้ว)

token มีอายุจำกัด เมื่อหมดอายุโปรแกรมจะแจ้ง `invalid_token` หรือ `expired_token` ให้ copy token ใหม่มาใส่

## วิธีใช้

```bash
# 1) ทดสอบว่า token ใช้ได้ โดยขอเวลาของเซิร์ฟเวอร์ (event 14)
python olymp_reader.py request --event 14

# 2) ดูทุกข้อความที่เข้ามา 60 วินาที และบันทึกเฟรมดิบไว้ตรวจรูปแบบ
python olymp_reader.py --raw raw.jsonl listen --events 2 74 --duration 60

# 3) บันทึกราคาเรียลไทม์ของคู่เงินหนึ่งตัวเป็น CSV (กด Ctrl+C เพื่อหยุด)
python olymp_reader.py --raw raw.jsonl stream --pair EURUSD --csv ticks.csv -v

# 4) ขอประวัติแท่งเทียน 1 นาที
python olymp_reader.py history --pair EURUSD --size 60 --csv candles.csv
```

ชื่อสินทรัพย์ (`--pair`) ต้องตรงกับที่แพลตฟอร์มใช้ ดูได้จากไฟล์ `raw.jsonl` หรือจากแท็บ WS ใน DevTools

### ถ้าคำสั่ง `stream` หรือ `history` ได้ error

รูปแบบ payload ของ event 10 และ 12 **ยังไม่ได้ยืนยันกับเซิร์ฟเวอร์จริง** (ดู PROTOCOL.md ข้อ 3.2) วิธีแก้:

1. เปิด DevTools → Network → WS → `otp` → Messages ในหน้ากราฟ
2. ดูข้อความที่หน้าเว็บส่งด้วย `"e":12` หรือ `"e":10`
3. copy ค่า `d[0]` มาใส่แทนค่าเดา เช่น:

```bash
python olymp_reader.py stream --pair EURUSD --tick-payload '{"pair":"{pair}","size":{size}}'
python olymp_reader.py history --pair EURUSD --payload '{"pair":"{pair}","size":{size},"to":{to},"solid":true}'
```

`{pair}`, `{size}` และ `{to}` จะถูกแทนด้วยค่าจาก option อื่นโดยอัตโนมัติ

## ใช้ในโค้ด Python ของคุณเอง

```python
import asyncio
from olymp_reader import OlympReader, FTT, load_token

async def main():
    async with OlympReader(load_token()) as r:
        r.on(FTT["tick"], lambda m: print(m["data"]))
        await r.chart_tick_subscribe({"pair": "EURUSD", "size": 60})
        await asyncio.sleep(30)

asyncio.run(main())
```

## ทดสอบ

```bash
python -m unittest discover -s tests -v
```

ชุดทดสอบใช้เซิร์ฟเวอร์จำลองในเครื่อง ไม่ต่ออินเทอร์เน็ตและไม่ใช้บัญชีจริง จึงตรวจได้แค่ตรรกะของโปรแกรม (รูปแบบเฟรม การจับคู่ uuid การบล็อก event เทรด การเขียน CSV และการแจ้งเมื่อ token เสีย) แต่พิสูจน์ไม่ได้ว่าเซิร์ฟเวอร์จริงจะยอมรับ payload ที่เดาไว้
