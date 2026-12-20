import sys

import json,re, urllib.request,urllib.parse,datetime,collections,os

base='https://services7.arcgis.com/v8XBa2naYNQGOjlG/arcgis/rest/services/PS_AST_PARKINGBAYSEXPLODED_PV/FeatureServer/0'
layer_portal='https://geohub-perth.opendata.arcgis.com/datasets/f0224db0c0784dd88fb5820676eced5f_0'
params=urllib.parse.urlencode({'f':'geojson','where':"RESTRICT_TYPE LIKE 'ACROD%'",'outFields':'*','outSR':4326,'orderByFields':'OBJECTID ASC'})
headers={'User-Agent':'Mozilla/5.0'}
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=20) as response:
        return json.load(response)
data=get(base+'/query?'+params)
metadata=get(base+'?f=json')
features=data['features']
now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z')
def edit_date():
    info=metadata.get('editingInfo',{})
    value=info.get('dataLastEditDate') or info.get('lastEditDate')
    return datetime.datetime.fromtimestamp(value/1000,datetime.timezone.utc).isoformat(timespec='seconds').replace('+00:00','Z') if value else None
source_key='city-of-perth-acrod'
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
used=set()
sites=[]
for feature in features:
    p=feature['properties']; oid=str(p['OBJECTID'])
    if oid in used: raise ValueError(f'duplicate ID {oid}')
    used.add(oid)
    lon,lat=representative_point(feature['geometry'])
    assert -32.08 < lat < -31.85 and 115.78 < lon < 116
    signage=(p.get('RESTRICT_DESC') or '').strip() or None
    code=(p.get('RESTRICT_CODE') or '').strip() or None
    query='?'+urllib.parse.urlencode({'f':'pjson','where':f'OBJECTID = {oid}','outFields':'*','outSR':4326})
    label='ACROD parking restriction '+oid
    details='City of Perth parking restriction polygon, represented by a point within the mapped area. Individual bay count and occupancy are unknown.'
    if code: details+=' Restriction code: '+code+'.'
    sites.append(dict(id='perth-acrod-'+oid,name=label,lat=lat,lon=lon,spaces=None,details=details,sourceId=oid,sourceKey=source_key,centre='perth',jurisdiction='WA',suburb=None,address=None,widthM=None,lengthM=None,signage=signage,auditDate=None,sideOfStreet=None,angle=None,placement='Point derived from a mapped parking restriction polygon',evidenceUrl=base+'/query'+query))
assert len(sites)==102, len(sites)
data={'sources':[dict(key=source_key,label='City of Perth ACROD parking restrictions',publisher='City of Perth',portal=layer_portal,license='https://creativecommons.org/licenses/by/4.0/',retrievedAt=now,layerDataLastEditAt=edit_date(),attribution='City of Perth, CC BY 4.0. ACROD restrictions filtered from source polygons; a representative mapped point is derived for each record.',sourceFeatureCount=len(sites),mappedSpaces=None,live=False)],'sites':sites}
target=sys.argv[1] if len(sys.argv) > 1 else '/tmp/mapable-other-capital-inventory.json'
with open(target+'.tmp','w') as handle:
    json.dump(data,handle,ensure_ascii=False,indent=2);handle.write('\n')
os.replace(target+'.tmp',target)
print(len(sites),data['sources'][0])
