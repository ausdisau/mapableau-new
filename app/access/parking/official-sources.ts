const PARK_N_PAY = "https://accessibility.parknpay.nsw.gov.au/";

export type OfficialLink = {
  label: string;
  href: string;
  kind: "live_portal" | "inventory";
  detail: string;
};

const parkNPay: OfficialLink = {
  label: "Check NSW Park’nPay accessible parking",
  href: PARK_N_PAY,
  kind: "live_portal",
  detail: "Shows live sensor information where participating NSW councils publish it. Coverage varies by location.",
};

export const officialLinks: Record<string, OfficialLink[]> = {
  sydney: [
    parkNPay,
    {
      label: "City of Sydney mobility parking",
      href: "https://www.cityofsydney.nsw.gov.au/lists-maps-inventories/mobility-parking",
      kind: "inventory",
      detail: "Council street inventory and parking information.",
    },
    {
      label: "NSW Parliament House accessibility",
      href: "https://www.parliament.nsw.gov.au/visit-parliament/visit-accessibility",
      kind: "inventory",
      detail: "For on-site accessible parking at functions, contact the event organiser to confirm a space and arrival route.",
    },
  ],
  melbourne: [{
    label: "City of Melbourne parking for people with disability",
    href: "https://www.melbourne.vic.gov.au/parking-people-disability",
    kind: "inventory",
    detail: "Council accessible parking information. The sensor dataset is published separately.",
  }],
  brisbane: [{
    label: "Brisbane City Council disability parking locations",
    href: "https://data.brisbane.qld.gov.au/explore/dataset/disability-permit-parking-locations/map/",
    kind: "inventory",
    detail: "Council points mark parking signs and locations. Adjacent signs can describe the same parking zone.",
  }],
  adelaide: [{
    label: "City of Adelaide accessible parking inventory",
    href: "https://gis.cityofadelaide.com.au/server/rest/services/External_Facing_Data/Disabled_Parking/MapServer",
    kind: "inventory",
    detail: "Council mapping service for designated parking.",
  }],
  perth: [{
    label: "City of Perth ACROD parking information",
    href: "https://geohub-perth.opendata.arcgis.com/datasets/f0224db0c0784dd88fb5820676eced5f_0",
    kind: "inventory",
    detail: "City of Perth parking geometry and listed restrictions.",
  }],
  hobart: [{
    label: "Check City of Hobart live parking map",
    href: "https://www.hobartcity.com.au/Services/Parking-and-transport/Parking/Live-parking-availability-map",
    kind: "live_portal",
    detail: "The council map includes selected accessible bays alongside other parking.",
  }, {
    label: "City of Hobart access map",
    href: "https://www.hobartcity.com.au/Services/Community-programs/Equal-access/Access-Map",
    kind: "inventory",
    detail: "Council map for parking and other accessibility features.",
  }],
  darwin: [{
    label: "City of Darwin parking map",
    href: "https://www.darwin.nt.gov.au/resident-services/parking/parking-zones/city-parking-location-map",
    kind: "inventory",
    detail: "Use the disability spaces filter in the council map.",
  }],
  "newcastle-maitland": [{
    label: "City of Newcastle parking for people with disability",
    href: "https://newcastle.nsw.gov.au/living/transport-and-parking/parking/find-parking/parking-for-people-with-disability",
    kind: "inventory",
    detail: "Newcastle council information and parking map. For Maitland, check the relevant local operator.",
  }],
  wollongong: [{
    label: "City of Wollongong accessible parking",
    href: "https://www.wollongong.nsw.gov.au/places/parking-transport/parking/accessible-parking",
    kind: "inventory",
    detail: "Council information for designated accessible parking.",
  }],
  "gold-coast-tweed-heads": [{
    label: "City of Gold Coast mobility maps",
    href: "https://www.goldcoast.qld.gov.au/Services/Supporting-our-community/People-with-disability/Mobility-maps",
    kind: "inventory",
    detail: "Gold Coast council information. The Tweed Heads part of the centre has a different council.",
  }],
  geelong: [{
    label: "City of Greater Geelong accessible parking information",
    href: "https://www.geelongcity.vic.gov.au/services/parking/disabled-parking-information",
    kind: "inventory",
    detail: "Council information for designated accessible parking.",
  }],
  canberra: [{
    label: "ACT Government parking information and maps",
    href: "https://www.cityservices.act.gov.au/roads-and-paths/traffic/parking",
    kind: "inventory",
    detail: "ACT parking information and city maps. Check local sources for Queanbeyan.",
  }],
};
