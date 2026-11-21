import os
from PIL import Image, ImageDraw, ImageFont
HERE=os.path.dirname(os.path.abspath(__file__))
P=os.path.join(HERE,'..','..','apps','web','public')+os.sep; O=os.path.join(HERE,'work')+os.sep
os.makedirs(O,exist_ok=True)
rows=[('current: logo-mark.png',P+'logo-mark.png'),('current: logo-bust.png',P+'logo-bust.png'),('reference: logo.png',P+'logo.png'),
('bust-shifted-a',O+'bust-shifted-a.png'),('bust-shifted-b',O+'bust-shifted-b.png'),
('mark-wide-a',O+'mark-wide-a.png'),('mark-wide-b',O+'mark-wide-b.png'),
('icon-pin-1024',O+'icon-pin-1024.png'),('icon-mark-1024',O+'icon-mark-1024.png')]
bgs=[('cream #fbf6ec',(0xfb,0xf6,0xec)),('app bar #cdede6',(0xcd,0xed,0xe6)),('dark #14201f',(0x14,0x20,0x1f))]
sizes=[260,180,40]; pad=14; lab=18
try: f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',12)
except: f=ImageFont.load_default()
bw=sum(sizes)+pad*(len(sizes)+1); rowh=260+2*pad+lab; labw=150
W=labw+bw*3; Hh=rowh*len(rows)+30
sh=Image.new('RGB',(W,Hh),(255,255,255)); d=ImageDraw.Draw(sh)
for j,(bn,bc) in enumerate(bgs):
    d.rectangle((labw+j*bw,0,labw+(j+1)*bw,Hh),fill=bc)
    tc=(0x1f,0x2a,0x2e) if j<2 else (0xf2,0xed,0xe2)
    d.text((labw+j*bw+pad,8),bn,fill=tc,font=f)
for i,(n,p) in enumerate(rows):
    im=Image.open(p).convert('RGBA'); y0=30+i*rowh
    d.text((8,y0+rowh//2),n,fill=(0x1f,0x2a,0x2e),font=f)
    for j,(bn,bc) in enumerate(bgs):
        x=labw+j*bw+pad
        for sz in sizes:
            t=im.resize((sz,sz),Image.LANCZOS)
            sh.paste(t,(x,y0+pad+(260-sz)//2),t)
            d.text((x,y0+pad+262),str(sz),fill=(0x1f,0x2a,0x2e) if j<2 else (0xa9,0xb8,0xb4),font=f)
            x+=sz+pad
sh.save(O+'contact-sheet.png'); print(sh.size)
