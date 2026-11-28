"""Survey geometry in CC-11/12 sheet coordinates, with metres and RL at export.
A common plan grid aligns the three storeys. Each paint entry belongs to a drawn face.
"""
import json, math
from collections import defaultdict
from pathlib import Path

S=46.77165
def px(x): return (x-799.8)/S
def pz(z): return (z-293.0)/S
def v(x,h,z): return [round(px(x),4),round(h-6,4),round(pz(z),4)]
def inside(x,z,r): return r[0]<x<r[2] and r[1]<z<r[3]
def spans(xs): return zip(sorted(set(xs))[:-1],sorted(set(xs))[1:])
def rect(x,z,X,Z): return (x,z,X,Z)
def tag(i,en,ko): names[i]=[en,ko];return i
names={}
faces=defaultdict(list); strokes=defaultdict(list); ledger=[]
def quad(k,a,b,c,d):
    faces[k].extend([a,b,c,d])
def line(k,a,b): strokes[k].extend([a,b])
def plate(k,x,z,X,Z,h):
    f=h if callable(h) else lambda x,z:h
    quad(k,v(x,f(x,z),z),v(x,f(x,Z),Z),v(X,f(X,Z),Z),v(X,f(X,z),z))
def side(k,x,z,X,Z,h,H,top2=None,bot2=None):
    quad(k,v(x,h,z),v(X,h if bot2 is None else bot2,Z),v(X,H if top2 is None else top2,Z),v(x,H,z))
def box(k,x,z,X,Z,h,H):
    plate(k,x,z,X,Z,H);plate(k,x,z,X,Z,h)
    for a,b,c,d in [(x,z,X,z),(X,z,X,Z),(X,Z,x,Z),(x,Z,x,z)]:side(k,a,b,c,d,h,H)
def key(l,grp,mat,obj): return '|'.join(map(str,(l,grp,mat,obj)))
def record(l,cat,obj,net,gross=0,deduct=0,sidecode='',ref='',dims=''):
    if net>0.00001: ledger.append(dict(l=l,c=cat,o=obj,n=round(net,5),g=round(gross or net,5),d=round(deduct,5),a=sidecode,ref=ref,dim=dims))
def roof(x):return 17.50-(x-903)/S*math.tan(math.radians(10))
def lowroof(x):return 13.24+(x-771)/S*.10
lower=[(771,265,933,710),(933,516,1036,710),(930,710,1036,899),(1036,757,1099,899),
       (933,265,1101,295),(933,516,1036,546),(1036,757,1120,787),(1099,869,1120,899)]
rooms=[{}, {}, {}]
def room(l,id,en,ko,rl,*rs):
    tag(id,en,ko);rooms[l][id]=(rl,rs)
room(0,'garage','Garage','가라지',6,(1306,590,1647,842),(1361,842,1647,866))
room(0,'st0','Stair & under-stair store','계단실 · 계단 하부 창고',6,(1306,590,1361,842))
room(1,'living','Living, dining & kitchen','거실 · 다이닝 · 주방',10,(805,298,1091,518),(889,518,1091,685),(974,685,1107,865),(1091,585,1107,685))
room(1,'study','Study & under-stair store','서재 · 계단 하부 창고',9,(1091,410,1282,516))
room(1,'entry','Entry, lobby & steps','현관 · 복도 · 단차 계단',9,(1091,516,1473,585),(1282,512,1473,516),(1255,585,1307,682),(1362,585,1473,613))
room(1,'bath1','Ground bathroom','1층 욕실',9,(1107,585,1255,682))
room(1,'laundry','Laundry','세탁실',10,(1107,682,1223,865),(1077,780,1107,865))
room(1,'bed1','Bedroom 01 & robe','침실 01 · 옷장',9,(1223,682,1307,865),(1307,727,1429,865))
room(1,'st1','Basement stairwell','가라지 연결 계단실',9,(1307,585,1362,727))
room(2,'master','Main bedroom','안방',13.35,(933,295,1101,516),(1101,408,1120,516))
room(2,'wir','Walk-in robe','드레스룸',13.35,(1036,516,1120,757))
room(2,'hall2','Landing & stairwell','2층 복도 · 계단실',12.30,(1120,408,1285,516),(1223,516,1285,728),(1285,671,1308,728))
room(2,'bath2','Upper bathroom','2층 욕실',13.35,(1120,516,1223,686))
room(2,'ens','Ensuite','안방 욕실',13.35,(1120,686,1223,869),(1099,757,1120,869))
room(2,'bed2','Bedroom 02 & robe','침실 02 · 옷장',12.30,(1223,728,1446,869),(1308,697,1446,728))
room(2,'bed3','Bedroom 03 & robe','침실 03 · 옷장',12.30,(1285,510,1487,671),(1308,671,1446,697))
# Bath opening onto the lower landing places this bathroom on the front datum (CC-12/33).
rooms[2]['bath2']=(12.30,rooms[2]['bath2'][1])
wet={'bath1','bath2','ens'}
bounds={};walls=[[],[],[]]
def which(l,x,z):
    for id,(_,rs) in reversed(list(rooms[l].items())):
        if any(inside(x,z,r) for r in rs):return id
    return ''
def base(l,id,x,z):
    if l==2 and id=='hall2' and x<1169 and z>466:return 13.35
    return rooms[l][id][0]
def externalbase(l,id,x,z):
    if l==2:
        # The exposed band covers the floor edge. Rear walls stop at the intersecting low roof.
        edge=base(l,id,x,z)-(.38 if base(l,id,x,z)<13 else .23)
        return max(edge,lowroof(x)) if any(inside(x,z,r) for r in lower) else edge
    return base(l,id,x,z)-(.18 if l else .1)
def ceil(l,id,x,z):
    return roof(x)-.25 if l==2 else (8.60 if l==0 else (13.05 if rooms[l][id][0]==10 else 11.95))
def openpair(a,b):
    return frozenset((a,b)) in [frozenset(('living','entry')),frozenset(('entry','st1')),frozenset(('master','wir'))]
for l in range(3):
    rs=[r for _,rects in rooms[l].values() for r in rects]
    xx=sorted(set(i for r in rs for i in (r[0],r[2])));zz=sorted(set(i for r in rs for i in (r[1],r[3])))
    bounds[l]=(xx,zz)
    for axis,positions,cuts in [('x',zz,xx),('z',xx,zz)]:
        for pos in positions:
            pieces=[]
            for a,b in spans(cuts):
                mid=(a+b)/2
                if axis=='x': ids=(which(l,mid,pos-.01),which(l,mid,pos+.01))
                else: ids=(which(l,pos-.01,mid),which(l,pos+.01,mid))
                if ids[0]==ids[1] or openpair(*ids):continue
                if pieces and pieces[-1][2]==ids and pieces[-1][1]==a:pieces[-1][1]=b
                else:pieces.append([a,b,ids])
            for a,b,ids in pieces:
                thick=(.2 if l==0 else (.24 if l==1 else .10)) if '' in ids else .09
                walls[l].append(dict(axis=axis,p=pos,a=a,b=b,ids=ids,t=thick*S,ops=[]))
# Small offsets between contiguous plan runs are the wall skins, not separate rooms.
# Openings are located by their wall and centre read from the floor plan. Size in metres from CC-41.
def op(l,id,axis,p,c,w,h,sill=0,panes=1,sty='awn'):
    ws=[k for k in walls[l] if k['axis']==axis and k['p']==p and k['a']<=c<k['b']]
    if len(ws)!=1:raise ValueError((id,axis,p,c,ws))
    ws[0]['ops'].append((id,c,w,h,sill,panes,sty))
def W(l,n,ax,p,c,w,h,s,np=1,style='awn'):op(l,'W'+str(n),ax,p,c,w,h,s,np,style)
W(1,101,'x',512,1320,.73,1.4,1)
W(1,102,'z',1282,438,.73,1.4,1)
W(1,103,'x',410,1255,.73,1.4,1)
W(1,104,'z',1091,360,1.21,1.7,1)
W(1,105,'z',805,408,3.97,2.7,0,4,'slide')
W(1,106,'z',889,593,3.01,2.7,0,3,'slide')
W(1,107,'x',685,931,1.45,2.3,0,1,'fixed')
W(1,108,'z',974,778,3.13,1.5,.9,4,'fold')
W(1,109,'x',865,1040,1.21,.6,.9,2,'slide')
W(1,110,'x',865,1154,.97,2.1,0,1,'swing')
W(1,111,'x',865,1279,.85,2.4,0,1,'low')
W(1,112,'z',1429,797,2.05,2.7,0,2,'slide')
W(1,113,'z',1362,669,1.69,2.7,0,2,'fixed')
W(2,201,'x',510,1320,.73,2.4,0,1,'low')
W(2,202,'z',1285,438,.73,1.4,1)
W(2,203,'x',408,1255,.73,2.4,0,1,'low')
W(2,204,'z',1101,360,1.21,1.4,1)
W(2,205,'z',933,436,2.8,1.4,1,3)
W(2,206,'x',516,998,1.2,1.4,1)
W(2,207,'x',757,1077,.40,1.4,1)
W(2,208,'z',1099,796,1.60,.6,1.8,2,'slide')
W(2,209,'x',869,1176,.40,1.4,1)
W(2,210,'x',869,1279,.85,2.4,0,1,'low')
W(2,211,'z',1446,785,2.2,2.4,0,2,'slide')
W(2,212,'z',1487,635,.90,2.4,0,1,'swing')
W(2,213,'z',1487,543,1.21,1.4,1)
def D(l,id,ax,p,c,w=.9,h=2.1):op(l,id,ax,p,c,w,h,0,1,'door')
D(0,'D1-1','z',1361,817)
D(1,'D1-2','x',682,1280)
D(1,'D2-1','z',1255,658)
D(1,'D2-2','z',1077,807)
D(1,'D3-1','x',516,1224,.82)
D(2,'D1-3','z',1120,492)
D(2,'D1-4','x',728,1248)
D(2,'D1-5','z',1285,649)
D(2,'D2-3','z',1223,585)
D(2,'D2-4','z',1120,711)
D(1,'D4','z',1473,550,1.21,2.7)
D(0,'D5','z',1647,731,4.80,2.50)
def addline(l,grp,mat,obj,x,z,h,X,Z,H):line(key(l,grp,mat,obj),v(x,h,z),v(X,H,Z))
def wface(k,axis,p,a,b,lo,hi,lo2=None,hi2=None):
    if axis=='x':side(k,a,p,b,p,lo,hi,hi2,lo2)
    else:side(k,p,a,p,b,lo,hi,hi2,lo2)
def wline(k,axis,p,a,b,h,H):
    if axis=='x':line(k,v(a,h,p),v(b,H,p))
    else:line(k,v(p,h,a),v(p,H,b))
def wallmodel(l,w):
    ax,p,a,b=w['axis'],w['p'],w['a'],w['b'];t=w['t'];ids=w['ids']
    ext='' in ids
    di=(('E','W') if ax=='x' else ('N','S'))[0 if not ids[0] else 1] if ext else ''
    coord=lambda s: (s,p) if ax=='x' else (p,s)
    # Doors on the low side use the lower floor except for stairs opening onto the upper landing.
    def obase(id,c):
        if id=='D1-3':return 13.35
        return min(base(l,i,*coord(c)) for i in ids if i)
    openings=[(id,c-width*S/2,c+width*S/2,obase(id,c)+sill,obase(id,c)+sill+height,np,sty) for id,c,width,height,sill,np,sty in w['ops']]
    for id,u,U,lo,hi,np,sty in openings:
        if u<a-.75 or U>b+.75:raise ValueError(('opening span',id,a,u,U,b))
        door=id.startswith('D');mat=('garageDoor' if id=='D5' else 'entryDoor' if id=='D4' else 'door') if door else 'glass'
        k=key(l,'body',mat,id)
        wface(k,ax,p,u,U,lo,hi)
        jamb=key(l,'body','frame' if not door else 'reveal',id)
        # A recessed reveal and a narrow shadow joint, flush with the plaster face.
        for u0,u1 in [(u,u+(.045 if not door else .014)*S),(U-(.045 if not door else .014)*S,U)]:
            wface(jamb,ax,p+.05,u0,u1,lo,hi);wface(jamb,ax,p-.05,u0,u1,lo,hi)
        for depth in [-.09,.09]:
            at=p+depth
            for y,th in [(hi-.042,.042)]+([] if door else [(lo,.042)]):wface(jamb,ax,at,u,U,y,y+th)
            for i in range(1,np):
                frac=[0,.78/2.8,2.02/2.8,1][i] if id=='W205' else i/np
                m=u+(U-u)*frac;wface(jamb,ax,at,m-.019*S,m+.019*S,lo,hi)
            if sty=='low':wface(jamb,ax,at,u,U,lo+.98,lo+1.02)
            if not door:
                for s,y,S1,Y in [(u,lo,U,lo),(u,hi,U,hi),(u,lo,u,hi),(U,lo,U,hi)]:wline(key(l,'body','ink',id),ax,at,s,S1,y,Y)
            if door and id!='D5':
                wface(key(l,'body','metal',id),ax,at,U-.18*S,U-.05*S,lo+.97,lo+1.005)
        if id=='D5':
            for s in range(math.ceil(u),math.floor(U),4):wline(key(l,'body','slat',id),ax,p+.22,s,s,lo,hi)
        elif door and id!='D4':
            area=(U-u)/S*(hi-lo)*2
            record(l,'doors',id,area,ref='CC-41',dims=f'{(U-u)/S:.2f} × {hi-lo:.2f} × 2')
        # The four returns close the hole through the wall.
        for pos in [u,U]:
            wface(jamb,'z' if ax=='x' else 'x',pos,p-t/2,p+t/2,lo,hi)
        for y in [lo,hi]:
            if ax=='x':plate(jamb,u,p-t/2,U,p+t/2,y)
            else:plate(jamb,p-t/2,u,p+t/2,U,y)
    for n,id in enumerate(ids):
        other=ids[1-n]
        refid=id or other
        outside=not id
        def bottom(s):
            x,z=coord(s)
            step=-.02 if n==0 else .02
            return externalbase(l,refid,x+(step if ax=='z' else 0),z+(step if ax=='x' else 0)) if outside else base(l,refid,x,z)
        def top(s):return (roof(coord(s)[0])-.19 if outside and l==2 else ceil(l,refid,*coord(s)))
        cat='clad' if outside and l==2 else 'render' if outside else 'tile' if id in wet else 'walls'
        obj=('fac'+di if outside else id)
        mat=cat
        at=p+(-1 if n==0 else 1)*t/2
        # Trim the plaster face to the clear room at corners and wall junctions.
        A,B=a,b
        if not outside:
            for end in [a,b]:
                probes=[j for j in walls[l] if j['axis']!=ax and j['p']==end and (j['a']<at<j['b'] or j['a']==at or j['b']==at)]
                if probes:
                    trim=max(j['t'] for j in probes)/2
                    if end==a:A+=trim
                    else:B-=trim
        if B<=A:continue
        k=key(l,'body',mat,obj)
        firstquad=len(faces[k])//4
        split={A,B}
        for _,u,U,*_ in openings:
            split.update(t0 for t0 in [u,U] if A<t0<B)
        if l==2 and id=='hall2' and ax=='x' and A<1169<B:split.add(1169)
        gross=net=0
        for s,e in spans(split):
            mid=(s+e)/2;low=bottom(s+.00001);low2=bottom(e-.00001);high=top(s);high2=top(e)
            gross+=(e-s)/S*((high+high2-low-low2)/2)
            occ=next((o for o in openings if o[1]<=mid<=o[2]),None)
            bands=[(low,high,low2,high2)] if not occ else [(low,occ[3],low2,occ[3]),(occ[4],high,occ[4],high2)]
            for bot,up,bot2,up2 in bands:
                if (up-bot+up2-bot2)<=.00001:continue
                wface(k,ax,at,s,e,bot,up,bot2,up2)
                net+=(e-s)/S*(up-bot+up2-bot2)/2
                if cat=='walls' and bot==low and up>bot+.11:
                    wline(key(l,'body','joint',obj),ax,at+(-.02 if n==0 else .02),s,e,bot+.085,bot2+.085)
                if cat=='clad':
                    for j in range(math.ceil(s/(.4*S)),math.ceil(e/(.4*S))):
                        ss=j*.4*S;rr=(ss-s)/(e-s)
                        wline(key(l,'body','cladline',obj),ax,at+(-.025 if n==0 else .025),ss,ss,bot+(bot2-bot)*rr,up+(up2-up)*rr)
                if cat=='tile':
                    for j in range(math.ceil(s/(.6*S)),math.ceil(e/(.6*S))):
                        ss=j*.6*S;rr=(ss-s)/(e-s);wline(key(l,'body','grout',obj),ax,at+(-.025 if n==0 else .025),ss,ss,bot+(bot2-bot)*rr,up+(up2-up)*rr)
                    for j in range(1,20):
                        y=low+j*.6
                        if bot+.01<y<min(up,up2):wline(key(l,'body','grout',obj),ax,at+(-.025 if n==0 else .025),s,e,y,y)
        if cat in ('walls','clad','tile','render'):
            record(l,cat,obj,net,gross,max(0,gross-net),di,'CC-10–12 / CC-31–33 / CC-41',f'{(B-A)/S:.2f} m × {(gross*S/(B-A)):.2f} m')
            if net>.00001:ledger[-1].update(f0=firstquad,f1=len(faces[k])//4)
    # Wall cap visible in the open-top views.
    for pos in [a,b]:
        lows=[base(l,i,*coord(pos)) for i in ids if i]; highs=[ceil(l,i,*coord(pos)) for i in ids if i]
        wface(key(l,'body','cap',next(i for i in ids if i)), 'z' if ax=='x' else 'x',pos,p-t/2,p+t/2,min(lows),max(highs))
    hi=lambda s:max(ceil(l,i,*coord(s)) for i in ids if i)
    if ax=='x':quad(key(l,'body','cap',next(i for i in ids if i)),v(a,hi(a),p-t/2),v(b,hi(b),p-t/2),v(b,hi(b),p+t/2),v(a,hi(a),p+t/2))
    else:quad(key(l,'body','cap',next(i for i in ids if i)),v(p-t/2,hi(a),a),v(p+t/2,hi(a),a),v(p+t/2,hi(b),b),v(p-t/2,hi(b),b))
for l in range(3):
    for w in walls[l]:wallmodel(l,w)

# Split the plan at room edges, wall faces, voids and skylights; merge identical adjoining cells.
# This measures actual horizontal clear areas, including nonrectangular rooms.
def grid(xx,zz,classify):
    active={};out=[]
    for z,Z in spans(zz):
        row=[]
        for x,X in spans(xx):
            result=classify((x+X)/2,(z+Z)/2)
            if not result:continue
            if row and row[-1][0]==result and row[-1][2]==x:row[-1]=(result,row[-1][1],X)
            else:row.append((result,x,X))
        nxt={}
        for k in row:nxt[k]=active.pop(k,z)
        for (k,x,X),z0 in active.items():out.append((k,x,z0,X,z))
        active=nxt
    z=max(zz)
    for (k,x,X),z0 in active.items():out.append((k,x,z0,X,z))
    return out
skys=[(1159,566,1187.06,631.48),(1239,606,1267.06,671.48),(1161,734,1189.06,799.48)]
for l in range(3):
    xx,zz=map(list,bounds[l])
    wallrect=[]
    for w in walls[l]:
        a,b,p,t=[w[i] for i in ('a','b','p','t')]
        r=(a,p-t/2,b,p+t/2) if w['axis']=='x' else (p-t/2,a,p+t/2,b)
        wallrect.append(r)
    voids=[(1306,605,1361,767)] if l==0 else [(1091,410,1233,465)] if l==1 else skys
    voidFloor=[] if l==0 else [(1307,585,1362,727)] if l==1 else [(1120,410,1232,516)]
    for r in wallrect+voids+voidFloor+[(1169,466,1170,468)]:
        xx.extend([r[0],r[2]]);zz.extend([r[1],r[3]])
    def findspace(x,z,ceiling):
        id=which(l,x,z)
        if not id or any(inside(x,z,r) for r in (voids if ceiling else voidFloor)):return ''
        if ceiling and any(inside(x,z,r) for r in wallrect):return ''
        return (id,base(l,id,x,z))
    for ceilings in (False,True):
        areas=defaultdict(float)
        for (id,rl),x,z,X,Z in grid(xx,zz,lambda x,z:findspace(x,z,ceilings)):
            if ceilings:
                plate(key(l,'ceil','ceiling',id),x,z,X,Z,lambda x,z:ceil(l,id,x,z))
                areas[id]+=(X-x)*(Z-z)/S**2*(1/math.cos(math.radians(10)) if l==2 else 1)
            else:
                box(key(l,'slab','tileFloor' if id in wet or id=='laundry' else 'floor',id),x,z,X,Z,rl-.16,rl)
        for id,area in areas.items():record(l,'ceil',id,area,ref='CC-10–13 / CC-31–33',dims='10°' if l==2 else '0°')
# Each rectangular roof run follows the steps in the roof outline. The low roof terminates at the high wall.
upper=[(903,265,1132,546),(1006,377,1315,787),(1069,478,1553,899)]
terr=(1446,671,1538,869);canopy=(1487,510,1538,598)
tag('eaves','Eaves lining','이브스 하부');tag('balsoff','Covered balcony soffit','발코니 처마 하부')
tag('verandah','Verandah & landing','베란다 · 외부 계단참');tag('porch','Front steps & porch','현관 계단 · 포치');tag('terrace','Front terrace','전면 테라스');tag('balcony','Balcony','발코니');tag('canopy','Glass canopy','유리 캐노피')
for l,rects,roofH,slope in [(1,lower,lowroof,.10),(2,upper,roof,math.tan(math.radians(10)))]:
    xx,zz=map(list,bounds[l]);extra=rects+[terr,canopy]+(skys if l==2 else [])
    for r in extra:xx.extend([r[0],r[2]]);zz.extend([r[1],r[3]])
    def roofcell(x,z):
        if not any(inside(x,z,r) for r in rects):return ''
        if l==2 and any(inside(x,z,r) for r in skys):return 'skylight'
        if l==1 and which(2,x,z):return ''
        if which(l,x,z):return 'roof'
        if l==2 and inside(x,z,terr):return 'balsoff'
        return 'eaves'
    tiles=grid(xx,zz,roofcell);areas=defaultdict(float)
    for cat,x,z,X,Z in tiles:
        if cat=='skylight':continue
        plate(key(l,'roof','roof','roof'),x,z,X,Z,lambda x,z:roofH(x))
        if cat in ('eaves','balsoff'):
            plate(key(l,'roof','soffit',cat),x,z,X,Z,lambda x,z:roofH(x)-.18)
            areas[cat]+=(X-x)*(Z-z)/S**2*math.sqrt(1+slope**2)
        for zz0 in range(math.ceil(z/7),math.ceil(Z/7)):
            y0=zz0*7
            addline(l,'roof','roofline','roof',x,y0,roofH(x)+.005,X,y0,roofH(X)+.005)
    # Eliminate internal seams, then form upright fascia and a continuous gutter on the low edge.
    for axis,pp,cc in [('x',zz,xx),('z',xx,zz)]:
        for p in sorted(set(pp)):
            for a,b in spans(cc):
                m=(a+b)/2
                q,r=(roofcell(m,p-.02),roofcell(m,p+.02)) if axis=='x' else (roofcell(p-.02,m),roofcell(p+.02,m))
                if bool(q)==bool(r):continue
                x,z,X,Z=(a,p,b,p) if axis=='x' else (p,a,p,b)
                side(key(l,'roof','fascia','fascia'),x,z,X,Z,roofH(x)-.18,roofH(x),roofH(X),roofH(X)-.18)
                if axis=='z' and ((l==2 and q) or (l==1 and r)):
                    box(key(l,'roof','gutter','fascia'),x-2.8,z,x+2.8,Z,roofH(x)-.15,roofH(x)-.035)
    for cat,n in areas.items():record(l,'eaves',cat,n,ref='CC-11–13 / CC-23',dims=f'{math.degrees(math.atan(slope)):.1f}°')
for j,(x,z,X,Z) in enumerate(skys):
    id=tag('SK'+str(j+1),'Skylight '+str(j+1),'천창 '+str(j+1))
    plate(key(2,'roof','glass',id),x,z,X,Z,lambda x,z:roof(x)+.065)
    for a,b,c,d in [(x,z,X,z+2),(x,Z-2,X,Z),(x,z,x+2,Z),(X-2,z,X,Z)]:
        plate(key(2,'roof','frame',id),a,b,c,d,lambda x,z:roof(x)+.09)
tag('roof','Metal roofing','금속 지붕');tag('fascia','Colorbond fascia & gutter','컬러본드 페이샤 · 거터')
for di,n,k in [('N','North','북'),('S','South','남'),('E','East','동'),('W','West','서')]:tag('fac'+di,n+' elevation',k+'측 입면')
def steps(l,obj,x,z,X,Z,h,H,count,ax):
    for i in range(count):
        a=i/count;b=(i+1)/count
        xa,xb=(x+(X-x)*a,x+(X-x)*b) if ax=='x' else (x,X)
        za,zb=(z+(Z-z)*a,z+(Z-z)*b) if ax=='z' else (z,Z)
        level=h+(H-h)*b
        box(key(l,'body','steps',obj),min(xa,xb),min(za,zb),max(xa,xb),max(za,zb),min(h,level)-.13,level)
        addline(l,'body','joint',obj,xa,za,level+.004,xa if ax=='x' else xb,zb if ax=='x' else za,level+.004)
steps(0,'st0',1311,801,1358,613,6,9,17,'z')
steps(1,'entry',1141,518,1090,583,9,10,6,'x')
steps(1,'study',1094,411,1228,462,10,11.65,10,'x')
box(key(1,'body','steps','study'),1228,411,1280,514,11.5,11.65)
steps(2,'hall2',1228,466,1165,514,12.30,13.35,6,'x')
steps(1,'study',1228,462,1275,513,11.65,12.30,4,'z')
# Ground, exterior landings, railing and sloped site access.
box(key(1,'body','paving','terrace'),1429,624,1652,868,8.64,8.85)
box(key(1,'body','paving','terrace'),1363,621,1429,726,8.64,8.85)
box(key(1,'body','paving','porch'),1475,512,1566,585,8.65,8.85)
steps(1,'porch',1671,511,1566,585,7.1,8.85,10,'x')
box(key(1,'body','paving','verandah'),1078,872,1181,922,9.65,9.85)
steps(1,'verandah',1063,993,1132,922,8.1,9.85,10,'z')
# Rear verandah wraps around the stepped north facade to the diagonal boundary.
poly=[(689,246),(941,246),(941,292),(799,292),(799,523),(884,523),(884,691),(968,691),(968,871),(863,871),(594,415)]
def polyplane(l,grp,mat,obj,pts,h):
    # Ear clipping of a simple outline in the survey plane.
    pts=list(pts)
    area=sum(x*pts[(i+1)%len(pts)][1]-z*pts[(i+1)%len(pts)][0] for i,(x,z) in enumerate(pts))
    if area<0:pts.reverse()
    def cross(a,b,c):return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    while len(pts)>2:
        for i,b in enumerate(pts):
            a,c=pts[i-1],pts[(i+1)%len(pts)]
            if cross(a,b,c)<=0:continue
            if any(min(cross(a,b,d),cross(b,c,d),cross(c,a,d))>0 for d in pts if d not in (a,b,c)):continue
            f=h if callable(h) else lambda x,z:h
            vv=[v(x,f(x,z),z) for x,z in (a,b,c,c)]
            quad(key(l,grp,mat,obj),*vv)
            pts.pop(i);break
        else:raise ValueError('bad outline')
polyplane(1,'body','paving','verandah',poly,9.85)
box(key(2,'body','paving','balcony'),1446,671,1538,869,11.95,12.15)
box(key(2,'body','paving','balcony'),1487,598,1538,671,11.95,12.15)
box(key(1,'body','canopy','canopy'),1487,510,1538,598,11.97,12.015)
def rail(l,obj,x,z,X,Z,h):
    side(key(l,'body','railGlass',obj),x,z,X,Z,h+.04,h+1)
    addline(l,'body','metal',obj,x,z,h+1,X,Z,h+1)
    n=max(1,math.ceil(math.hypot(X-x,Z-z)/S/1.2))
    for i in range(n+1):
        a=x+(X-x)*i/n;b=z+(Z-z)*i/n
        box(key(l,'body','frame',obj),a-.6,b-.6,a+.6,b+.6,h,h+1)
rail(2,'balcony',1538,598,1538,868,12.15);rail(1,'terrace',1474,623,1646,623,8.85)
rail(1,'porch',1474,585,1565,585,8.85)
for l,x,z,X,Z,rl,h in [(1,1435,750,1435,846,8.85,2.7),(2,1446,869,1538,869,12.15,2.65),(1,1430,869,1650,869,8.85,1.0)]:
    ob='balcony' if l==2 else 'terrace'
    n=max(1,int(math.hypot(X-x,Z-z)/4))
    for i in range(n):
        xa=x+(X-x)*i/n;za=z+(Z-z)*i/n
        box(key(l,'body','batten',ob),xa-1,za-1,xa+1,za+1,rl,rl+h)
box(key(1,'body','masonry','terrace'),1638,623,1652,869,8.67,9.85)
# Thin garage-front facing as detailed on CC-21, kept outside the paint takeoff.
for a,b in [(586,731-2.4*S),(731+2.4*S,869)]:
    box(key(0,'body','masonry','garage'),1649,a,1653,b,6,8.7)
box(key(0,'body','masonry','garage'),1649,586,1653,869,8.5,8.74)
tag('drive','Driveway & ramp','드라이브웨이 · 차량 경사로');tag('path','Footpath & retaining wall','보행로 · 옹벽');tag('site','Site','대지')
drive=[(1652,586),(1980,586),(2098,599),(2168,642),(2223,691),(2289,706),(2327,869),(1652,869)]
def ramp(x,z):return 6.0-(min(x,1976)-1652)/324*.14-max(0,x-1976)/(2327-1976)*.56
polyplane(0,'site','drive','drive',drive,ramp)
foot=[(1671,506),(2019,506),(2019,586),(1671,586)]
polyplane(0,'site','path','path',foot,7.1)
for a in range(1700,2019,53):addline(0,'site','joint','path',a,506,7.106,a,586,7.106)
side(key(0,'site','retaining','path'),1671,585,2019,585,6.0,7.1,7.1,5.80)
side(key(0,'site','retaining','path'),2019,585,2098,599,5.8,7.1,6.65,5.67)
side(key(0,'site','retaining','drive'),1653,869,1977,869,5.87,6.65,6.1,5.66)
for x,z,X,Z in [(1975,588,1978,868),(1655,587,1657,868)]:
    plate(key(0,'site','metal','drive'),x,z,X,Z,lambda x,z:ramp(x,z)+.008)
# Landscaped shoulders trace the plan boundary and leave the garage and driveway exposed.
def grade(x,z):return max(5.25,min(10.05,9.93-(x-799)/S*.215))
polyplane(0,'site','land','site',[(444,223),(673,223),(592,414),(854,871),(831,922)],grade)
polyplane(0,'site','land','site',[(673,223),(2215,223),(2290,505),(1480,505),(1293,406),(1102,402),(1097,289),(941,289),(941,241),(687,241),(592,414)],grade)
polyplane(0,'site','land','site',[(858,874),(1652,874),(2328,874),(2354,992),(833,992)],grade)
# Rear retaining walls follow the actual verandah boundary.
for region,x,z,X,Z in grid([594,799,933,974,1091,1107,1223,1282,1306,1361,1429,1473,1652],
                            [293,410,506,585,613,682,727,842,869],
                            lambda x,z:'earth' if x<1652 and not which(0,x,z) and
                            (which(1,x,z) or (1282<x<1652 and 510<z<868)) else ''):
    height=lambda x,z:min(grade(x,z),8.65 if x>1091 else 9.76)
    plate(key(0,'site','land','site'),x,z,X,Z,height)
# Carry the exposed ground-floor perimeter down to the sloping terrain.
for w in walls[1]:
    if '' not in w['ids']:continue
    id=next(i for i in w['ids'] if i)
    ax,p,a,b=[w[k] for k in ('axis','p','a','b')]
    x,z,X,Z=(a,p,b,p) if ax=='x' else (p,a,p,b)
    top=rooms[1][id][0]-.16
    if min(grade(x,z),grade(X,Z))<top:
        side(key(1,'foundation','retaining','site'),x,z,X,Z,min(top,grade(x,z)),top,top,min(top,grade(X,Z)))
for (x,z),(X,Z) in zip([(863,871),(594,415),(689,246)],[(594,415),(689,246),(941,246)]):
    side(key(1,'body','retaining','verandah'),x,z,X,Z,9.67,10.34)
# Short vertical downpipes at roof outlets, excluded as unconfirmed finishes.
tag('drain','Downpipe · finish to verify','다운파이프 · 마감 확인')
for l,x,z,bot,top in [(2,1129,267,13.3,roof(1129)),(2,1312,380,12.1,roof(1312)),(2,1550,480,12.08,roof(1550)),(1,775,268,10,lowroof(775))]:
    box(key(l,'roof','frame','drain'),x-1.7,z-1.7,x+1.7,z+1.7,bot,top)
# Cut-plane drawings share the wall spans and scheduled openings with the perspective views.
def planstrip(l,mat,obj,ax,p,a,b,t,h):
    if ax=='x':plate(key(l,'plan',mat,obj),a,p-t/2,b,p+t/2,h)
    else:plate(key(l,'plan',mat,obj),p-t/2,a,p+t/2,b,h)
for l,ws in enumerate(walls):
    cut=[9.1,13.5,17.8][l]
    for w in ws:
        ax,p,a,b,t,ids=[w[k] for k in ('axis','p','a','b','t','ids')]
        id=next(i for i in ids if i)
        intervals=sorted((c-width*S/2,c+width*S/2,i,sty) for i,c,width,_,_,_,sty in w['ops'])
        start=a
        for u,U,i,sty in intervals:
            planstrip(l,'section',id,ax,p,start,u,t,cut)
            if i.startswith('W'):
                planstrip(l,'glass',i,ax,p,u,U,max(t*.5,1.7),cut+.02)
                for sign in (-1,1):wline(key(l,'plan','ink',i),ax,p+sign*t*.35,u,U,cut+.03,cut+.03)
            else:
                # Schematic swing; the glazing/opening register controls the quoted dimensions.
                rad=U-u;pts=[]
                if sty=='door' and not i.startswith(('D3','D5')):
                    for j in range(13):
                        angle=j*math.pi/24;sa=u+rad*math.cos(angle);pp=p+rad*math.sin(angle)
                        x,z=(sa,pp) if ax=='x' else (pp,sa)
                        pts.append(v(x,cut+.03,z))
                    for aa,bb in zip(pts,pts[1:]):line(key(l,'plan','swing',i),aa,bb)
                    x,z=(u,p) if ax=='x' else (p,u)
                    line(key(l,'plan','ink',i),v(x,cut+.03,z),pts[-1])
            start=U
        planstrip(l,'section',id,ax,p,start,b,t,cut)
# Irregular stone-joint outlines for the proposed south-facing terrace and garage surround.
import random
rng=random.Random(41)
for l,x,z0,z1,y0,y1 in [(0,1653.2,586,731-2.4*S,6,8.70),(0,1653.2,731+2.4*S,869,6,8.70),(0,1653.2,586,869,8.50,8.74),(1,1652.2,623,869,8.85,9.85)]:
    ncol=max(2,round((z1-z0)/(S*.34)));nrow=max(2,round((y1-y0)/.20))
    points={}
    for r in range(nrow+1):
        for c in range(ncol+1):
            z=z0+(z1-z0)/ncol*(c+(0 if c in (0,ncol) else rng.uniform(-.28,.28)))
            h=y0+(y1-y0)/nrow*(r+(0 if r in (0,nrow) else rng.uniform(-.24,.24)))
            points[r,c]=v(x,h,z)
    for (r,c),vv in points.items():
        for idx in [(r,c+1),(r+1,c)]:
            if idx in points:line(key(l,'body','stonejoint','terrace' if l else 'garage'),vv,points[idx])


# Door/window register with references and owning room(s) for object picking and quantity audit.
opens={}
for l,ww in enumerate(walls):
    for w in ww:
        for id,c,width,h,sill,np,sty in w['ops']:
            opens[id]=[l,width,h,sill,[i for i in w['ids'] if i],sty]
assert len([i for i in opens if i.startswith('W')])==26
assert len([i for i in opens if i.startswith(('D1-','D2-','D3-'))])==10
assert abs(sum(r['n'] for r in ledger if r['c']=='doors')-37.464)<.001
assert not any(r['n']<0 or r['d']<0 for r in ledger)
assert not any(r['o'] in wet and r['c']=='walls' for r in ledger)
out=dict(faces=faces,lines=strokes,rows=ledger,names=names,opens=opens,levels=[{id:rl for id,(rl,rs) in level.items()} for level in rooms])
Path(__file__).with_name('model.json').write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False),encoding='utf8')
for l in range(3):
    totals=defaultdict(float)
    for r in ledger:
        if r['l']==l:totals[r['c']]+=r['n']
    print(l,{k:round(v,2) for k,v in totals.items()})
print('Quads',sum(len(v)//4 for v in faces.values()),'groups',len(faces),'records',len(ledger))



