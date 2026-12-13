from PIL import Image, ImageDraw
import sys
S=1024
im=Image.new('RGB',(S,S))
d=ImageDraw.Draw(im)
top=(22,28,56); bot=(52,62,104)
for y in range(S):
    t=y/S; d.line([(0,y),(S,y)],fill=tuple(int(top[i]+(bot[i]-top[i])*t) for i in range(3)))
# tank (inside safe zone ~ 60%)
x0,y0,x1,y1=262,300,762,700
d.rounded_rectangle([x0,y0,x1,y1],radius=26,fill=(48,96,150))
d.rectangle([x0+6,y0+40,x1-6,y0+48],fill=(127,182,216))
# sand
d.polygon([(x0+6,600),(400,585),(560,598),(x1-6,580),(x1-6,y1-6),(x0+6,y1-6)],fill=(217,196,156))
# rock
d.ellipse([330,555,450,625],fill=(139,143,153))
# plant
for dx,h in [(640,180),(665,140),(615,120)]:
    d.line([(dx,600),(dx-10,600-h)],fill=(79,154,92),width=16)
# fish
d.ellipse([440,420,580,490],fill=(255,140,66))
d.polygon([(445,455),(395,420),(395,490)],fill=(255,140,66))
d.ellipse([545,440,560,455],fill=(20,20,20))
# glass rim
d.rounded_rectangle([x0,y0,x1,y1],radius=26,outline=(230,240,255),width=10)
# stand
d.rounded_rectangle([x0-30,y1+6,x1+30,y1+50],radius=10,fill=(74,51,38))
# glow
d.ellipse([350,520,380,550],fill=(255,226,160))
out=sys.argv[1]
for n,s in [('icon-512.png',512),('icon-192.png',192),('apple-touch-icon.png',180),('maskable-512.png',512)]:
    im.resize((s,s),Image.LANCZOS).save(f'{out}/{n}')
