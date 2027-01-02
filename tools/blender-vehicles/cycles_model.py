"""Step-through Guangzhou share bike and compact electric scooter."""
from shop import *


def cycle(bike, ridden=False):
    r = .328 if bike else .235
    ys = [-.554,.585] if bike else [-.599,.634]
    for y in ys:
        with axle(y,r):
            tyre = .023 if bike else .052
            def tire(u,v):
                a = v*tau
                d = r-tyre+tyre*cos(a)
                return (tyre*sin(a),y+d*cos(tau*u),r+d*sin(tau*u))
            grid('Pneumatic tyre','rubber',72,20,tire,loop=True,wrap_v=True)
            rim = r-1.94*tyre
            mat = 'paint' if bike else 'metal'
            for s in SIDES:
                grid('Rim',mat,48,1,lambda u,v:(s*tyre*.64,y+(rim-.018*v)*cos(u*tau),r+(rim-.018*v)*sin(u*tau)),s<0,True)
            grid('Rim channel',mat,48,1,lambda u,v:((v-.5)*tyre*1.28,y+(rim-.018)*cos(u*tau),r+(rim-.018)*sin(u*tau)),True,True)
            for i in range(5):
                a = tau*i/5
                for s in SIDES:
                    rod(mat,(s*.018,y+.035*cos(a),r+.035*sin(a)),(0,y+(rim-.01)*cos(a+s*.088),r+(rim-.01)*sin(a+s*.088)),.005 if bike else .012)
            rod('trim',(-.052,y,r),(.052,y,r),.056 if bike else .068,32)
            rod(mat,(-.054,y,r),(.054,y,r),.04,28)
            if not bike:
                rod('rotor',(-.058,y,r),(-.053,y,r),.096,36)
                for i in range(20):
                    a=tau*i/20
                    rod('trim',(-.059,y+.084*cos(a),r+.084*sin(a)),(-.055,y+.084*cos(a),r+.084*sin(a)),.005,6)
        def guard(u,v):
            a=(.026+(.967 if y<0 else .755)*u)*pi
            d=r+.018+.017*sin(pi*v)
            return (tyre*2.73*(v-.5),y+d*cos(a),r+d*sin(a))
        grid('Mudguard','trim' if bike or y<0 else 'paint',42,8,guard,True).modifiers.new('Lip','SOLIDIFY').thickness=.006
        rod('metal',(-.074,y,r),(.074,y,r),.016,12)
    if bike:
        bicycle()
    else:
        scooter()
    for s in SIDES:
        x = s*(.057 if bike else .083)
        pipe('pale' if bike else 'rotor',[(x,ys[1],r),(x,.484,.561),(0,.45,.757)],.019 if bike else .024,12,'Fork')
        pipe('trim',sweep([(0,.356,1.037),(s*.122,.355,1.072),(s*.183,.368,1.125),(s*.325,.308,1.125)],16),.018,12,'Bar')
        rod('rubber',(s*.221,.351,1.125),(s*.337,.299,1.125),.023,16)
        rod('metal',(s*.206,.38,1.109),(s*.299,.375,1.117),.009)
        pipe('trim',sweep([(s*.2,.361,1.111),(s*.119,.484,.985),(s*.074,.458,.81),(x,.481,.51)],22),.004)
    rod('trim',(0,.45,.753),(0,.356,1.052),.029,16)
    if ridden:
        return
    rod('rotor',(-.041,-.218,.324),(-.214,-.372,.011),.011,name='Stand')
    box('trim',(-.214,-.372,.01),(.048,.062,.02),.007,name='Stand foot')


def bicycle():
    pipe('paint',sweep([(0,.424,.825),(0,.161,.53),(0,.03,.389),(0,-.082,.356),(0,-.187,.356)],24),.055,20,'Downtube')
    rod('paint',(0,.466,.697),(0,.397,.931),.052,24)
    rod('pale',(0,-.186,.341),(0,-.277,.816),.047,20)
    rod('trim',(0,-.262,.793),(0,-.296,.926),.031,18)
    oval('rubber',(0,-.299,.934),(.109,.147,.044),'Saddle')
    oval('rubber',(0,-.214,.935),(.062,.135,.028),'Nose')
    box('paint',(.06,-.367,.339),(.051,.487,.099),.025,name='Chain case')
    for s in SIDES:
        x = .061*s
        rod('pale',(x,-.554,.328),(0,-.249,.737),.019)
        rod('paint',(x,-.554,.328),(0,-.186,.348),.021)
        rod('trim',(s*.034,-.868,.427),(x,-.554,.328),.006)
        rod('trim',(s*.047,-.56,.681),(x,-.554,.328),.006)
        rod('trim',(0,-.181,.346),(s*.091,-.181,.346),.034)
        rod('trim',(s*.092,-.181,.346),(s*.092,-.181+s*.115,.346+s*.103),.013)
        box('rubber',(s*.139,-.181+s*.115,.346+s*.103),(.104,.069,.027),.006)

        rod('trim',(s*.068,.462,.792),(s*.118,.718,.773),.012)
    box('tail',(0,-.892,.454),(.062,.022,.047),.01)
    box('trim',(0,.669,.799),(.367,.267,.023),.009,name='Basket base')
    # Open lattice with a tapered lip.
    def basket(s,t,u):
        return (s*(.175+.028*u),.673+t*(.13+.024*u),.808+.199*u)
    for u in (0,.36,.87,1):
        pipe('trim',[basket(s,t,u) for s,t in ((1,1),(-1,1),(-1,-1),(1,-1))],.009,closed=True)
    for s in SIDES:
        for i in range(-4,5):
            rod('trim',basket(i/4,s,0),basket(i/4,s,1),.005)
            rod('trim',basket(s,i/4,0),basket(s,i/4,1),.005)
    box('lamp',(0,.796,.771),(.087,.038,.031),.012)


def scooter():
    # Superellipse lofts for the underseat fairing and curved leg shield.
    def body(name,mat,sections):
        def at(u,v):
            z=sections[0][0]+(sections[-1][0]-sections[0][0])*v
            w,y,d=sample(sections,z)
            def curve(x):
                return (1 if x>0 else -1)*abs(x)**.58
            return (w*curve(cos(tau*u)),y+d*curve(sin(tau*u)),z)
        grid(name,mat,40,26,at,loop=True)
    body('Rear shell','paint',[(.302,.149,-.184,.133),(.438,.202,-.211,.164),(.54,.215,-.388,.398),(.682,.217,-.398,.411),(.724,.185,-.38,.376)])
    body('Seat','rubber',[(.708,.184,-.378,.375),(.754,.199,-.37,.39),(.801,.178,-.368,.365),(.831,.123,-.404,.286),(.834,.001,-.414,.003)])
    body('Leg shield','paint',[(.219,.141,.267,.077),(.309,.189,.337,.109),(.56,.206,.443,.083),(.86,.206,.435,.132),(.953,.177,.411,.118),(.979,.002,.421,.002)])
    box('trim',(0,.106,.253),(.376,.561,.102),.048,name='Footboard')
    for x in range(-3,4):
        box('rotor',(x*.044,.111,.304),(.009,.321,.009),.004)
    for s in SIDES:
        rod('rotor',(s*.089,-.576,.249),(s*.136,-.412,.586),.021)
        for i in range(8):
            y=-.563+i*.016
            rod('trim',(s*.1,y,.271+.033*i),(s*.1,y+.006,.287+.033*i),.032)
        rod('trim',(s*.092,-.615,.224),(s*.092,-.191,.291),.049,18)
        pipe('trim',sweep([(s*.181,.361,1.115),(s*.265,.423,1.197),(s*.296,.434,1.315)],8),.011)
        oval('trim',(s*.327,.432,1.343),(.076,.032,.049),'Mirror')
        oval('metal',(s*.327,.415,1.343),(.067,.024,.042))
        oval('trim',(s*.173,.526,.722),(.025,.018,.076),'Turn bezel')
        oval('amber',(s*.176,.535,.722),(.020,.017,.066),'Turn lens')
        rod('metal',(s*.158,-.632,.682),(s*.15,-.836,.823),.016)

    rod('trim',(0,.526,.831),(0,.586,.831),.115,48)
    rod('metal',(0,.586,.831),(0,.592,.831),.099,48)
    rod('lamp',(0,.592,.831),(0,.599,.831),.088,48)
    rod('glass',(0,.599,.831),(0,.602,.831),.075,48)
    box('trim',(0,-.794,.654),(.318,.038,.088),.018,name='Tail housing')
    box('tail',(0,-.809,.654),(.212,.024,.062),.011,name='Tail lamp')
    for s in SIDES:
        box('amber',(s*.126,-.807,.654),(.044,.022,.058),.009,name='Rear blinker')
    box('trim',(0,-.778,.917),(.417,.336,.204),.071,name='Top box')
    box('paint',(0,-.778,1.014),(.422,.342,.11),.051,name='Lid')
    box('trim',(0,-.938,.958),(.322,.016,.046),.009,name='Box reflector trim')
    box('tail',(0,-.945,.958),(.296,.014,.032),.006,name='Box reflector')
    oval('trim',(0,.341,1.068),(.128,.089,.047),'Instrument cluster')
