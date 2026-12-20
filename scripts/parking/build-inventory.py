"""Validate and combine the licensed non-Sydney parking snapshots."""
import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLISHER = "Brisbane City Council"
PORTAL = "https://data.brisbane.qld.gov.au/explore/dataset/disability-permit-parking-locations/"
DATASET = "https://data.brisbane.qld.gov.au/api/explore/v2.1/catalog/datasets/disability-permit-parking-locations"
CCBY = "https://creativecommons.org/licenses/by/4.0/"
KEY = "brisbane-access-signs"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def brisbane(geojson, metadata):
    delivery = metadata["metas"]["default"]
    if delivery["publisher"] != PUBLISHER or delivery["license_url"] != CCBY:
        raise ValueError("Brisbane publisher or licence changed")
    features = geojson["features"]
    if len(features) != delivery["records_count"] or not features:
        raise ValueError("Brisbane source count does not match its metadata")
    sites = []
    for feature in features:
        p = feature["properties"]
        if p["assetlifecycle"] != "In Service" or p["parkingrestrictioncode"] != "DIS":
            continue
        if feature["geometry"]["type"] != "Point" or not p.get("globalid"):
            raise ValueError("Brisbane sign geometry or ID missing")
        lon, lat = feature["geometry"]["coordinates"]
        signage = " · ".join(filter(None, [
            p.get("parkingrestrictiondescription"), p.get("parkingrestrictiondaysandtimes"),
        ])) or None
        details = "Council sign location. One sign may describe multiple spaces; multiple signs may describe the same zone."
        if p.get("signdirection"):
            details += f" Recorded sign direction: {p['signdirection']}."
        if signage:
            details += f" Published restriction: {signage}."
        sites.append({
            "id": "brisbane-sign-" + p["globalid"], "name": p["street"].title() + " accessible parking sign",
            "lat": lat, "lon": lon, "spaces": None, "details": details, "sourceId": p["globalid"],
            "sourceKey": KEY, "centre": "brisbane", "jurisdiction": "QLD",
            "suburb": p["suburb"].title(), "street": p["street"].title(), "signage": signage,
        })
    return ({
        "key": KEY, "centre": "brisbane", "label": "Disability Permit Parking locations",
        "publisher": PUBLISHER, "portal": PORTAL, "license": CCBY,
        "retrievedAt": datetime.now(timezone.utc).isoformat(), "layerDataLastEditAt": delivery["data_processed"],
        "attribution": "© Brisbane City Council, CC BY 4.0. Filtered to in-service accessible parking signs.",
        "sourceFeatureCount": len(sites), "publisherRecordCount": len(features),
        "coverageKind": "sign_locations", "mappedSpaces": None, "live": False, "apiEndpoint": DATASET,
    }, sites)


def combine(source, sites, additions):
    sources = [source]
    all_sites = list(sites)
    for path in additions:
        inventory = read(path)
        for addition in inventory["sources"]:
            addition["coverageKind"] = "mapped_locations"
            sources.append(addition)
        for site in inventory["sites"]:
            site["centre"] = site["centre"].lower()
            if site["sourceKey"] == "latrobe-city-accessible-parking" and site.get("suburb") in {"Moe", "Newborough"}:
                site["centre"] = "moe-newborough"
            all_sites.append(site)
    centres = {x["id"] for x in read(ROOT / "app/access/parking/centres.json")}
    keys = {x["key"] for x in sources}
    if len(keys) != len(sources) or len({x["id"] for x in all_sites}) != len(all_sites):
        raise ValueError("Duplicate national source or site IDs")
    if any(not x.get("license") or x.get("live") is not False for x in sources):
        raise ValueError("All added snapshots must have verified licences and inventory-only scope")
    for site in all_sites:
        if site["centre"] not in centres or site["sourceKey"] not in keys:
            raise ValueError(f"Missing centre or source for {site['id']}")
        if not all(math.isfinite(site[k]) for k in ("lat", "lon")) or not (-44 <= site["lat"] <= -9 and 112 <= site["lon"] <= 154):
            raise ValueError(f"Unexpected Australian coordinates for {site['id']}")
    for item in sources:
        if item["sourceFeatureCount"] != sum(x["sourceKey"] == item["key"] for x in all_sites):
            raise ValueError(f"Feature count changed for {item['key']}")
    return {"sources": sources, "sites": sorted(all_sites, key=lambda x: (x["centre"], x["name"], x["id"]))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brisbane_geojson", type=Path)
    parser.add_argument("brisbane_metadata", type=Path)
    parser.add_argument("additional", type=Path, nargs="*")
    args = parser.parse_args()
    source, sites = brisbane(read(args.brisbane_geojson), read(args.brisbane_metadata))
    combined = combine(source, sites, args.additional)
    target = ROOT / "lib/access/parking/national-inventory.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(combined, ensure_ascii=False, separators=(",", ":")) + "\n")
    temporary.replace(target)
    print(f"{len(combined['sites'])} records across {len(combined['sources'])} publishers, plus Sydney's separate snapshot.")
