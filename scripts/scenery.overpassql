[out:json][timeout:120];
(
  way["highway"~"motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|unclassified|residential|service"](24.385,54.585,24.495,54.715);
  node["aeroway"~"parking_position|holding_position|gate"](24.40,54.60,24.48,54.70);
  way["aeroway"~"parking_position|stopway|blast_pad|taxilane"](24.40,54.60,24.48,54.70);
  way["amenity"="parking"](24.385,54.585,24.495,54.715);
  way["landuse"~"grass|meadow|recreation_ground|forest|orchard|farmland|village_green"](24.385,54.585,24.495,54.715);
  way["leisure"~"park|garden|pitch|golf_course"](24.385,54.585,24.495,54.715);
  way["natural"~"water|wood|scrub|grassland|wetland|sand|beach"](24.385,54.585,24.495,54.715);
  relation["natural"="water"](24.385,54.585,24.495,54.715);
  way["waterway"](24.385,54.585,24.495,54.715);
  way["building"](24.385,54.585,24.495,54.715);
);
out geom;
