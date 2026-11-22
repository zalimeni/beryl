import numpy as np
from PIL import Image, ImageDraw, ImageFont
import os
HERE=os.path.dirname(os.path.abspath(__file__))+'/'  # this folder
P=HERE+'../../apps/web/public/'; O=HERE  # O: the variants, read and written here
CREAM=(0xfb,0xf6,0xec); RING=(0x22,0x35,0x45); RIM=(219,199,174); INNER=(243,231,215)
logo=Image.open(P+'logo.png').convert('RGBA')
def bbox(im,t=8): return im.getchannel('A').point(lambda v:255 if v>t else 0).getbbox()
# ---- mark-wide-a: logo.png circle above the rolling pin
cx,cy,R=255.5,248.0,242.5
top=442  # first row of the pin's top edge (checked visually)
a=np.array(logo)
yy,xx=np.mgrid[:512,:512]
inside=((xx-cx)**2+(yy-cy)**2<=(R+1.5)**2)&(yy<top)
a[...,3]=np.where(inside,a[...,3],0)
# any remaining pin pixels are below `top`, so they are gone; keep cap pixels that poke above the ring
cap_poke=(yy<cy-R+30)&(np.array(logo)[...,3]>0)&(np.abs(xx-cx)<200)
a[...,3]=np.where(cap_poke,np.array(logo)[...,3],a[...,3])
m=Image.fromarray(a); bb=bbox(m); m=m.crop(bb)
s=0.94*1024/max(m.size)
m=m.resize((round(m.width*s),round(m.height*s)),Image.LANCZOS)
c=Image.new('RGBA',(1024,1024),(0,0,0,0)); c.alpha_composite(m,((1024-m.width)//2,(1024-m.height)//2)); c.save(O+'mark-wide-a.png')
# ---- mark-wide-b: shifted bust in a cream circle with logo.png's ring weight
SS=2; N=1024*SS
Rout=496*SS; ringw=0.0186*2*Rout; rimw=ringw
cc=N/2
def disc(r):
    im=Image.new('L',(N,N),0); ImageDraw.Draw(im).ellipse((cc-r,cc-r,cc+r,cc+r),fill=255); return im
canvas=Image.new('RGBA',(N,N),(0,0,0,0))
def fill(r,col): canvas.paste(Image.new('RGBA',(N,N),col+(255,)),(0,0),disc(r))
fill(Rout,RING); fill(Rout-ringw,RIM); r_in=Rout-ringw-rimw; fill(r_in,INNER)
bust=Image.open(O+'bust-shifted-a.png'); bb=bbox(bust); bust=bust.crop(bb)
inner_d=2*r_in
sc=(0.90*inner_d+0.03*inner_d)/bust.height  # cap top 0.09 below rim, body runs off the bottom
bust=bust.resize((round(bust.width*sc),round(bust.height*sc)),Image.LANCZOS)
bx=round(cc-bust.width/2); by=round(cc-r_in+0.09*inner_d)
layer=Image.new('RGBA',(N,N),(0,0,0,0)); layer.alpha_composite(bust,(bx,by))
clip=disc(r_in-1); la=layer.getchannel('A'); from PIL import ImageChops
layer.putalpha(ImageChops.multiply(la,clip))
canvas.alpha_composite(layer)
canvas.resize((1024,1024),Image.LANCZOS).save(O+'mark-wide-b.png')
# ---- icons
def icon(src,name,fit_circle):
    im=Image.open(src).convert('RGBA'); bb=bbox(im); im=im.crop(bb)
    w,h=im.size; al=np.array(im)[...,3]>8
    ys,xs=np.where(al); d=np.hypot(xs-w/2,ys-h/2).max()
    s=min(0.80*1024/w, 0.40*1024/d)
    im=im.resize((round(w*s),round(h*s)),Image.LANCZOS)
    c=Image.new('RGBA',(1024,1024),CREAM+(255,)); c.alpha_composite(im,((1024-im.width)//2,(1024-im.height)//2))
    c.convert('RGB').save(O+name); print(name,'badge',im.size,'scale',round(s,2))
# icon-pin-1024.png and logo-icon.png now come from icon.py (zoomed in), not from here
icon(O+'mark-wide-a.png','icon-mark-1024.png',1)
