import sys

import datetime,json,os,urllib.parse,urllib.request
base='https://services.arcgis.com/3vStCH7NDoBOZ5zn/ArcGIS/rest/services/ParkingBays/FeatureServer/0'
portal='https://www.arcgis.com/home/item.html?id=ec4cb6b6ea2a4b4d99905b029d38cade'
source_key='city-of-gold-coast-accessible-parking'
attrs=['OBJECTID','GLOBALID','PARKING_TYPE','STREET_NAME','SUBURB','DESCRIPTION','MARKED_BAY','COMMENTS']
def read(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=30) as response:
        return json.load(response)
def query(params):
    return base+'/query?'+urllib.parse.urlencode(params)
where="PARKING_TYPE = 'DISABLED'"
expected=read(query({'f':'json','where':where,'returnCountOnly':'true'}))['count']
data=read(query({'f':'geojson','where':where,'outFields':','.join(attrs),'outSR':4326,'orderByFields':'OBJECTID ASC'}))
meta=read(base+'?f=json')
now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
version=meta.get('editingInfo',{}).get('dataLastEditDate')
edited=datetime.datetime.fromtimestamp(version/1000,datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z') if version else None

def representative_point(geometry):
    if geometry['type'] not in ('Polygon','MultiPolygon'):
        raise ValueError('Expected parking restriction polygon')
    polygons=geometry['coordinates'] if geometry['type']=='MultiPolygon' else [geometry['coordinates']]
    best=None
    for polygon in polygons:
        ys=sorted({point[1] for ring in polygon for point in ring})
        for bottom,top in zip(ys,ys[1:]):
            y=(bottom+top)/2
            xs=[]
            for ring in polygon:
                for (ax,ay),(bx,by) in zip(ring,ring[1:]+ring[:1]):
                    if (ay<=y<by) or (by<=y<ay):
                        xs.append(ax+(y-ay)*(bx-ax)/(by-ay))
            xs.sort()
            if len(xs)%2: raise ValueError('Invalid polygon intersection count')
            for x0,x1 in zip(xs[::2],xs[1::2]):
                width=x1-x0
                if width>0 and (best is None or width>best[0]):
                    best=(width,(x0+x1)/2,y)
    if best is None: raise ValueError('No interior point found')
    return best[1],best[2]

def tidy(v):
    return v.strip() or None if isinstance(v,str) else None

rows=[]
uuids=set()
points=set()
for feature in data['features']:
    a=feature['properties']; oid=str(a['OBJECTID'])
    uid=a['GLOBALID'].strip('{}').lower()
    if uid in uuids: raise ValueError(f'Duplicate GLOBALID {uid}')
    uuids.add(uid)
    lon,lat=representative_point(feature['geometry'])
    assert -28.19<lat<-27.72 and 153.22<lon<153.56,(lat,lon)
    street=tidy(a.get('STREET_NAME'))
    suburb=tidy(a.get('SUBURB'))
    description=tidy(a.get('DESCRIPTION'))
    remarks=tidy(a.get('COMMENTS'))
    context=' '.join(x for x in [street,suburb] if x)
    details='Point derived from inside the City of Gold Coast mapped parking bay polygon. Occupancy and transfer clearance are unknown.'
    if description: details+=' '+description
    if remarks: details+=' '+remarks
    rows.append(dict(id='gold-coast-accessible-'+uid,name=street.title()+' accessible parking' if street else 'Accessible parking '+oid,lat=lat,lon=lon,spaces=None,details=details,sourceId=uid,sourceKey=source_key,centre='gold-coast-tweed-heads',jurisdiction='QLD',suburb=suburb.title() if suburb else None,address=context.title() if context else None,widthM=None,lengthM=None,signage=None,auditDate=None,sideOfStreet=None,angle=None,placement='Point derived from a mapped parking bay polygon',evidenceUrl=query({'f':'pjson','where':f'OBJECTID = {oid}','outFields':','.join(attrs),'outSR':4326})))
    points.add((lat,lon))
assert len(rows)==expected and len(rows)==len(uuids),(len(rows),expected,len(uuids))
out={'sources':[dict(key=source_key,label='City of Gold Coast designated accessible parking',publisher='City of Gold Coast',portal=portal,license='https://creativecommons.org/licenses/by/3.0/au/',retrievedAt=now,layerDataLastEditAt=edited,attribution='City of Gold Coast, CC BY 3.0 Australia. Filtered designated disabled parking polygons; derived an interior map point for each record.',sourceFeatureCount=len(rows),mappedSpaces=None,live=False)],'sites':rows}
path=sys.argv[1] if len(sys.argv) > 1 else '/tmp/mapable-gold-coast-inventory.json'
with open(path+'.tmp','w') as fp:
    json.dump(out,fp,ensure_ascii=False,indent=2); fp.write('\n')
os.replace(path+'.tmp',path)
print('features',len(rows),'unique_points',len(points),'updated',edited)
