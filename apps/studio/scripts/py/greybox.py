# person -> smooth grey mannequin (body volume kept, face/hair/clothes identity removed); background kept
import cv2, numpy as np, sys, os
W=sys.argv[1]; n=len(os.listdir(W+'/f'))
for i in range(1,n+1):
    f=cv2.imread(f'{W}/f/{i:04d}.png'); a=cv2.imread(f'{W}/m/{i:05d}.png',0).astype(np.float32)/255
    a=cv2.GaussianBlur(a,(0,0),1.5)
    lum=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY).astype(np.float32)
    shade=cv2.GaussianBlur(lum,(0,0),9)                 # heavy blur: keeps limbs/volume, kills facial features
    grey=np.clip(150+0.35*(shade-shade.mean()),90,215)
    g3=np.dstack([grey]*3)
    out=f.astype(np.float32)*(1-a[...,None])+g3*a[...,None]
    cv2.imwrite(f'{W}/o/{i:05d}.png',out.astype(np.uint8))
print('ok',n)
