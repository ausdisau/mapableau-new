#!/usr/bin/env python3
"""Fetch the licensed Latrobe City Council accessible parking inventory."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ITEM_ID = "15026e4348d94504b0e4c018d174f2fe"
ITEM = f"https://www.arcgis.com/sharing/rest/content/items/{ITEM_ID}?f=json"
PORTAL = f"https://www.arcgis.com/home/item.html?id={ITEM_ID}"
LAYER = "https://services-ap1.arcgis.com/AtixmNNZDz8cwc9l/arcgis/rest/services/Accessible_Parking%20View/FeatureServer/0"
SOURCE_KEY = "latrobe-city-accessible-parking"
FIELDS = "OBJECTID,Locality,Access_To_,Timed,Unload_to_"


def fetch(url):
    with urlopen(url, timeout=20) as response:
        payload = json.load(response)
    if payload.get("error"):
        raise RuntimeError(f"ArcGIS query rejected: {payload['error']}")
    return payload


def query(**fields):
    return fetch(LAYER + "/query?" + urlencode({"where": "1=1", **fields}))


def stamp(milliseconds):
    if milliseconds is None:
        return None
    return datetime.fromtimestamp(milliseconds / 1_000, timezone.utc).isoformat()


def optional_text(value):
    return value.strip() or None if isinstance(value, str) else None


def normalise(feature):
    properties = feature["properties"]
    identifier = int(properties["OBJECTID"])
    geometry = feature["geometry"]
    if geometry["type"] != "Point":
        raise ValueError(f"Unexpected geometry for source record {identifier}")
    lon, lat = (float(value) for value in geometry["coordinates"][:2])
    if not 145 <= lon <= 148 or not -39 <= lat <= -37:
        raise ValueError(f"Unexpected location for source record {identifier}")
    locality = optional_text(properties["Locality"])
    suburb = locality.title() if locality else None
    published_angle = optional_text(properties["Access_To_"])
    angle = "Parallel" if published_angle == "Parrallel" else published_angle
    timing = optional_text(properties["Timed"])
    unload = optional_text(properties["Unload_to_"])
    details = ["Council-mapped accessible parking location. The source does not provide a bay count or indicate occupancy."]
    if unload:
        details.append(f"Recorded unload side: {unload}. Check transfer clearance and the path to your destination.")
    if timing:
        details.append(f"Published parking timing code: {timing}. Check current signs before parking.")
    return {
        "id": f"latrobe-city-{identifier}",
        "name": f"{suburb} accessible parking point {identifier}" if suburb else f"Latrobe accessible parking point {identifier}",
        "lat": lat,
        "lon": lon,
        "spaces": None,
        "details": " ".join(details),
        "sourceId": str(identifier),
        "sourceKey": SOURCE_KEY,
        "centre": "traralgon-morwell",
        "jurisdiction": "VIC",
        "suburb": suburb,
        "address": None,
        "widthM": None,
        "lengthM": None,
        "signage": None,
        "auditDate": None,
        "sideOfStreet": None,
        "angle": angle,
        "placement": None,
        "evidenceUrl": PORTAL,
    }


def main(path):
    item = fetch(ITEM)
    if "CC-BY" not in item.get("licenseInfo", "") or "4.0" not in item["licenseInfo"]:
        raise ValueError("No verified CC BY 4.0 licence on the publisher item")
    if item.get("owner") != "gis_latrobecc":
        raise ValueError("Unexpected source publisher")
    layer = fetch(f"{LAYER}?f=json")
    count = int(query(f="json", returnCountOnly="true")["count"])
    if count < 1:
        raise ValueError("The publisher did not return any features")
    features = []
    page_size = min(int(layer.get("maxRecordCount", 1000)), 1000)
    while len(features) < count:
        page = query(
            f="geojson",
            outSR="4326",
            outFields=FIELDS,
            orderByFields="OBJECTID",
            resultRecordCount=str(page_size),
            resultOffset=str(len(features)),
        )
        entries = page.get("features")
        if not entries:
            raise ValueError(f"Expected {count} features, received {len(features)}")
        features.extend(entries)
    confirmed = fetch(f"{LAYER}?f=json")
    edit = layer.get("editingInfo", {}).get("dataLastEditDate")
    if edit != confirmed.get("editingInfo", {}).get("dataLastEditDate"):
        raise ValueError("Layer changed during download")
    sites = [normalise(feature) for feature in features]
    if len(sites) != count or len({s["id"] for s in sites}) != count:
        raise ValueError("Feature count or source ids disagree with metadata")
    coverage = sorted({s["suburb"] for s in sites if s["suburb"]})
    source = {
        "key": SOURCE_KEY,
        "label": "Accessible Parking View",
        "publisher": "Latrobe City Council",
        "portal": PORTAL,
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "retrievedAt": datetime.now(timezone.utc).isoformat(),
        "layerDataLastEditAt": stamp(edit),
        "attribution": "Latrobe City Council, Accessible Parking View, CC BY 4.0. Adapted by MapAble.",
        "sourceFeatureCount": len(sites),
        "mappedSpaces": None,
        "live": False,
        "apiEndpoint": LAYER,
        "licenceEvidenceUrl": ITEM,
        "coverageLocalities": coverage,
        "verification": "Publisher ArcGIS item ownership and explicit CC BY 4.0, live metadata and WGS84 feature query, and total count reconciled. Council inventory only.",
        "spaceCountEvidence": "The item and schema do not specify one marked bay per feature or an explicit count. Spaces remain unknown for every feature.",
        "coverageDescription": "Source features in Latrobe City localities. The application groups this source under Traralgon–Morwell as a regional hub, including Moe and surrounding localities.",
    }
    path.write_text(json.dumps({"sources": [source], "sites": sites}, indent=2, ensure_ascii=False) + "\n")
    print(f"{count} records in {len(coverage)} localities. Data edit {source['layerDataLastEditAt']}. {path}")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path("/tmp/mapable-regional-inventory.json"))
