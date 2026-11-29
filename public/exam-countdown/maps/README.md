# India study map

`india-outline.geojson` is a locally served country outline, including the northern territories depicted by India's official boundary convention, Lakshadweep and Andaman & Nicobar. It replaces the CARTO raster tiles that started returning "API key required" images.

Source: [DataMeet's CC0 India composite](https://github.com/datameet/maps/blob/b3fbbde595310b397a55d718e0958ce249a4fa1f/Country/india-composite.geojson). Its [dataset documentation](https://github.com/datameet/maps/blob/b3fbbde595310b397a55d718e0958ce249a4fa1f/Country/README.md) identifies the public-domain inputs and explicitly licenses this composite under CC0. The outline was visually checked against Survey of India's [Political Map of India, English 13th edition (2026)](https://surveyofindia.gov.in/UserFiles/files/POLMAP_ENGLISH-2026.pdf). The official PDF is a reference and is not redistributed here. The on-map attribution links to DataMeet.

Pinned source revision: `b3fbbde595310b397a55d718e0958ce249a4fa1f`.
Original composite SHA-256: `5e44c39b18aa8fe57267d8018fa4ad4a10eaa3aa4cb7cb7382a1813ef8eb8c53`.

For the country overview, the source was simplified with mapshaper 0.7.82, `-explode -simplify dp interval=500 keep-shapes -o format=geojson precision=0.0001`. Splitting the source into polygon features before simplification preserves each island. The resulting polygons were combined into a MultiPolygon and wrapped in a single FeatureCollection with `properties.name = "India"`. The 500-metre display simplification retains the island groups and the full national extent; it is not street-level or navigational data. Map coordinates and student markers use WGS84 longitude/latitude through Leaflet's standard projection.

The map fits the complete country at initialization and resize, supports zoom/pan and an explicit reset, and follows TimeKeeper's themes. On a wide study-map page the study dock floats over the bottom of the map, and the country is fitted into the area it leaves visible. On narrow screens and in the exam-page embed, the dock sits below the map, so controls never cover the geography on mobile. Avatars closer than about 38 px on screen merge into a stack that zooms in when clicked, or lists its students when they share an approximate location. City labels appear only after zooming in past the country view. The existing live-session backend and approximate-location behavior are unchanged. The map requires no external tile server, API key or new runtime configuration.

## State borders

`india-states.geojson` draws the borders between states and union territories, plus one label point per state. It comes from DataMeet's [States/Admin2](https://github.com/datameet/maps/tree/b3fbbde595310b397a55d718e0958ce249a4fa1f/States) shapefile at the same pinned revision as the outline. Its Ladakh and Jammu & Kashmir boundaries were [updated to Survey of India's map](https://github.com/datameet/maps/commit/cd877f894a) in 2021. DataMeet's [states page](http://projects.datameet.org/maps/states/) licenses the dataset under [CC BY 2.5 India](https://creativecommons.org/licenses/by/2.5/in/), and the on-map attribution credits DataMeet with that licence.

Pinned source revision: `b3fbbde595310b397a55d718e0958ce249a4fa1f`.
Original `Admin2.shp` SHA-256: `b61ebc11a7487ce1c340d55fc9d0c1a2b63af1f73191fef691c11693c726130d`.
Original `Admin2.dbf` SHA-256: `4ec2f9b83263c85781bc9abf0d281d441b5e02377be124bda6b5d87bd9dc4ccd`.

Built with `node scripts/build-india-states.mjs <path/to/Admin2> public/exam-countdown/maps/india-states.geojson` (no dependencies):

- **Borders:** only segments shared by two states, matched on exact vertices, chained into lines and simplified with Douglas–Peucker at 0.006° (about 600 m), at precision 0.0001°. The coast and the national boundary are not repeated; they stay those of the DataMeet outline above.
- **Label points:** the pole of inaccessibility of each state's largest polygon, with its area in km² from an equirectangular approximation.

The map names states of at least 3,000 km². Larger states are named at the country view when the map is big enough; smaller ones once zoomed in. Andaman & Nicobar, Lakshadweep, Delhi and Chandigarh keep their place labels instead. Uttar Pradesh, Assam, Bihar and Kerala are named a little away from their capitals so the two labels do not overlap, and a state name that would still touch a city label is hidden at that zoom.

## World layer

`world-india-view.geojson` draws the other countries around India so the map can open on India and zoom out to the whole world. It comes from Natural Earth's [Admin 0 – Countries, India point of view](https://github.com/nvkelso/natural-earth-vector/blob/ca96624a56bd078437bca8184e78163e5039ad19/geojson/ne_10m_admin_0_countries_ind.geojson) (public domain). In this edition the shapes of neighbouring countries follow India's official boundary, so they meet the DataMeet outline above, which is drawn on top. India and Antarctica are removed from the layer.

Pinned source revision: `ca96624a56bd078437bca8184e78163e5039ad19`.
Original file SHA-256: `3e67a5a6ddeff3247ca8400cd2514fd4a5ac6e5432823b25d610a7028597d45f`.

Built with mapshaper 0.7.82:

```sh
mapshaper ne_10m_admin_0_countries_ind.geojson \
  -filter 'ADM0_A3 != "IND" && ADM0_A3 != "ATA"' \
  -filter-fields NAME \
  -simplify dp 2% keep-shapes -clean \
  -o format=geojson precision=0.01 world-india-view.geojson
```

The 2% display simplification keeps borders legible at country zoom; it is not navigational data. Real study sessions anywhere in the world are shown; illustrative sessions are placed in Indian cities (see `lib/timekeeper/demo-sessions.ts`).
