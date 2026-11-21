import os, colorsys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=os.path.join(HERE,'logo-bust-source.jpg')
OUT=os.path.join(HERE,'work')+os.sep
os.makedirs(OUT,exist_ok=True)
S=np.array(Image.open(SRC).convert('RGB')).astype(np.float32)/255
H,W,_=S.shape
def rgb2hsv(a):
    mx=a.max(-1); mn=a.min(-1); d=mx-mn
    r,g,b=a[...,0],a[...,1],a[...,2]
    h=np.zeros_like(mx)
    m=d>1e-6
    hr=((g-b)/np.where(m,d,1))%6; hg=(b-r)/np.where(m,d,1)+2; hb=(r-g)/np.where(m,d,1)+4
    h=np.where(mx==r,hr,np.where(mx==g,hg,hb)); h=np.where(m,h,0)*60
    s=np.where(mx>0,d/np.where(mx>0,mx,1),0)
    return h,s,mx
def hsv2rgb(h,s,v):
    h=(h%360)/60; c=v*s; x=c*(1-np.abs(h%2-1)); m=v-c
    z=np.zeros_like(h)
    conds=[(h<1),(h<2),(h<3),(h<4),(h<5),(h>=5)]
    R=np.select(conds,[c,x,z,z,x,c]);G=np.select(conds,[x,c,c,x,z,z]);B=np.select(conds,[z,z,x,c,c,x])
    return np.stack([R+m,G+m,B+m],-1)
def ss(x,a,b): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
h,s,v=rgb2hsv(S); lum=S.mean(-1)*255
yy=np.arange(H)[:,None]*np.ones((1,W))
# ---- background mask: flood from border over near-white
white=(S.min(-1)>0.90)
lab,n=ndi.label(white)
border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
bg=np.isin(lab,list(border))
# edge band: non-bg pixels within 4px of bg -> unmix against white
near=ndi.binary_dilation(bg,iterations=4)&~bg
o=np.array([0x1f,0x34,0x43],np.float32)/255; olum=o.mean()*255
alpha=np.ones((H,W),np.float32); alpha[bg]=0
a_edge=np.clip((255-lum)/(255-olum),0,1)
alpha[near]=a_edge[near]
rgb=S.copy()
sel=near&(a_edge<1)
rgb[sel]=o
# ---- recolour masks
def clean(m0,r,grow,relax):
    st=ndi.generate_binary_structure(2,1)
    mo=ndi.binary_opening(m0,st,iterations=r)
    m=ndi.binary_dilation(mo,st,iterations=grow)&relax
    return ndi.gaussian_filter(m.astype(np.float32),1.2)
blue=(h>165)&(h<225)
relax=blue&(s>0.10)
hair0=blue&(s>0.2)&(lum>70)&(yy<1250)
dress0=blue&(s>0.14)&(s<0.46)&(lum>56)&(yy>1250)
hairm=clean(hair0,3,3,relax&(yy<1250)); dressm=clean(dress0,6,4,relax&(yy>1250))
# outline weight (for variant b)
out0=blue&(s>0.3)&(lum<62)
outm=ndi.gaussian_filter(out0.astype(np.float32),1.0)*(1-hairm)*(1-dressm)
def variant(hair_dh,hair_s,hair_v,dr_h,dr_s,dr_v,out_mix):
    nh,ns,nv=h.copy(),s.copy(),v.copy()
    # hair
    th=h+hair_dh; ts=np.minimum(1,s*hair_s); tv=v*hair_v
    # dress -> fixed hue
    dh=np.full_like(h,dr_h); ds=np.minimum(1,s*dr_s); dv=v*dr_v
    out=np.empty_like(S)
    base=S
    hr=hsv2rgb(th,ts,tv); dr=hsv2rgb(dh,ds,dv)
    r=base*(1-hairm[...,None]-dressm[...,None]) + hr*hairm[...,None] + dr*dressm[...,None]
    r=np.clip(r,0,1)
    if out_mix>0:
        ch=np.array([0x2b,0x3b,0x3e],np.float32)/255
        k=(outm*out_mix)[...,None]
        r=r*(1-k)+(ch*(r.mean(-1,keepdims=True)/0.20).clip(0.8,1.3))*k
    return np.clip(r,0,1)
A=variant(-12,1.35,0.92, 175,1.2,1.07, 0.0)
B=variant(-9,1.15,0.96, 177,1.0,1.10, 0.45)
rgb_edge=sel[...,None]
def finish(r,name):
    r=np.where(rgb_edge,r*0+ (r if False else r),r)
    # edge pixels use outline colour (recoloured outline for b)
    ol=r[(S.mean(-1)*255<48)&~near&(S.min(-1)<0.3)].mean(0) if False else None
    img=np.dstack([r,alpha])
    # crop to content
    ys,xs=np.where(alpha>0.02); y0,y1,x0,x1=ys.min(),ys.max(),xs.min(),xs.max()
    pad=int(0.04*max(y1-y0,x1-x0))
    cx,cy=(x0+x1)//2,(y0+y1)//2; side=max(y1-y0,x1-x0)+2*pad
    can=np.zeros((side,side,4),np.float32)
    ox,oy=side//2-cx,side//2-cy
    can[oy+y0:oy+y1+1,ox+x0:ox+x1+1]=img[y0:y1+1,x0:x1+1]
    np.save(OUT+name+'_full.npy',can)
    # premultiplied downscale
    pm=can.copy(); pm[...,:3]*=pm[...,3:4]
    ims=[Image.fromarray(pm[...,i]).resize((1024,1024),Image.LANCZOS) for i in range(4)]
    p=np.stack([np.array(i) for i in ims],-1)
    al=p[...,3].clip(0,1)
    c=p[...,:3]/np.maximum(al[...,None],1e-4)
    out=np.dstack([c.clip(0,1),al])
    Image.fromarray((out*255+0.5).astype(np.uint8),'RGBA').save(OUT+name+'.png')
# edge colour: apply the outline colour used in edge pixels per variant
for r,name,om in((A,'bust-shifted-a',0),(B,'bust-shifted-b',0.45)):
    r=r.copy()
    oc=o if om==0 else (o*(1-om)+np.array([0x2b,0x3b,0x3e])/255*om)
    r[sel]=oc
    finish(r,name)
print('done',hairm.mean(),dressm.mean(),bg.mean())
