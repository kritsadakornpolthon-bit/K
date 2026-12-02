#!/usr/bin/env python3
"""ใส่บล็อกน้ำหนัก (EVALW) จากไฟล์เอนจินที่ build.js สร้าง ลงในเอนจินอีกไฟล์: inject.py from.js base.js out.js"""
import sys,re
a=open(sys.argv[1],encoding='utf8').read(); b=open(sys.argv[2],encoding='utf8').read()
m=re.search(r'/\*EVALW<\*/[\s\S]*?/\*>EVALW\*/',a); assert m
assert re.search(r'/\*EVALW<\*/[\s\S]*?/\*>EVALW\*/',b)
open(sys.argv[3],'w',encoding='utf8').write(re.sub(r'/\*EVALW<\*/[\s\S]*?/\*>EVALW\*/',lambda _:m.group(0),b))
