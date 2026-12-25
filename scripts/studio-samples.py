"""Build a small, redistributable set of original stereo WAVs. No network or sound packs."""
import math as m, sys,random,wave,array
from pathlib import Path
out=Path(sys.argv[1])
sr=44100
packs=[
("01  Form & Motion",["Air Sweep","Silk Reverse","Capsule Flyby","Glass Transition","Wide Orbit","Vacuum Pull","Short Whip","Deep Rush"]),
("02  Alloy",["Metal Latch","Iron Gate","Key Click","Steel Bell","Tin Drop","Bronze Gong","Coin Ring","Chain Hit"]),
("03  Pulse",["Soft Confirm","Radar Ping","Neon Pop","Switch On","Pixel Bounce","Signal Lost","Crystal Select","Wake Tone"]),
("04  Aftershock",["Sub Impact","Kick Punch","Distant Boom","Dry Knock","Bass Drop","Low Rumble","Cinematic Hit","Dust Burst"])]
tau=m.tau
for g,(pack,names) in enumerate(packs):
 for j in range(16):
  d=out/pack/("Designed" if j<8 else "Variations")
  d.mkdir(exist_ok=True,parents=True)
  name=names[j%8]; path=d/(name+"  "+("01" if j<8 else "02")+".wav")
  if path.exists():continue
  r=random.Random(g*103+j); samples=array.array('f')
  dur=[1.2,.82,.54,1.13][g]*(1+(j*7%11)*.104)
  n=int(dur*sr); freq=(170+80*(j*3%11))*(.78 if j>=8 else 1)
  lp=bp=ph=0.; peak=.001
  for i in range(n):
   x=i/n;t=i/sr;z=r.uniform(-1,1); s=m.sin
   lp+=.08*(z-lp)
   if g==0:
    center=.35+.07*(j%7)
    env=m.exp(-((x-center)/(.09+.035*(j%5)))**2)
    bp+=(.012+.39*env)*(z-bp)
    ph+=(.5+x if j%2 else 1.5-x)*freq*tau/sr
    a=env*(bp+.45*lp+.094*s(ph))
   elif g==1:
    a=0
    for k in range(1+(j%3)):
     q=t-k*.14
     if q>=0:a+=.72**k*(s(tau*freq*q)+.61*s(tau*freq*2.68*q)+.24*s(tau*freq*4.1*q)+z*.65*m.exp(-q*92))*m.exp(-q*(5+j%4*4))
   elif g==2:
    a=0
    for k in range(1+(j%3)):
     q=t-k*.118
     if q>=0:a+=(s(tau*freq*(1,1.25,1.5)[k]*q)+.21*s(tau*freq*3*q))*(1-m.exp(-q*430))*m.exp(-q*(9+j%4*3))
   else:
    a=(s(tau*((45+4*(j%6))*t+3*(1-m.exp(-t*50))))+.7*lp+z*.4*m.exp(-t*20))*m.exp(-x*(4+j%4*2))
   a*=min(1,i/50,(n-i)/1100)
   samples.append(a);peak=max(peak,abs(a))
  pcm=array.array('h')
  for i,a in enumerate(samples):
   b=samples[max(0,i-(6+g*7))]
   pcm.extend([int(19600*a/peak),int(19600*(.33*b+.67*a)/peak)])
  with wave.open(str(path),'wb') as f:
   f.setparams((2,2,sr,n,'NONE','')); f.writeframes(pcm.tobytes())
print('Generated',len(list(out.rglob('*.wav'))),'files')
